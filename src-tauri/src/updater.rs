//! Free-mode updater: Tauri updater + minisign + HTTPS + GitHub Releases.
//!
//! The remote page never talks to these commands. The updater UI is a local
//! Tauri window covered by `capabilities/updater.json`; the main webview has
//! no capability and no access to the updater IPC.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};

const BETA_ENDPOINT: &str =
    "https://github.com/shtakan/google-ai-monitor/releases/download/updater-beta/latest.json";
const RELEASES_URL: &str = "https://github.com/shtakan/google-ai-monitor/releases/latest";
const CHECK_DELAY_SECS: u64 = 20;
const CHECK_TIMEOUT_SECS: u64 = 30;
const SNOOZE_SECS: u64 = 24 * 60 * 60;
const LOG_LIMIT_BYTES: u64 = 64 * 1024;
const PENDING_INSTALL_FILE: &str = "install-pending.json";
const INSTALL_SPACE_MULTIPLIER: u64 = 3;
const INSTALL_SPACE_RESERVE_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub phase: String,
    pub current_version: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub sha256: Option<String>,
    pub progress: u64,
    pub total: Option<u64>,
    pub error: Option<String>,
    pub manual_url: String,
    pub channel: String,
    pub rollout: Option<u64>,
    pub checked_at: Option<u64>,
}

#[derive(Default)]
pub struct UpdaterState {
    status: Mutex<UpdateStatus>,
    pending: Mutex<Option<serde_json::Value>>,
    bytes: Mutex<Option<Vec<u8>>>,
    checking: AtomicBool,
}

#[derive(Debug, Serialize, Deserialize)]
struct Snooze {
    version: String,
    until: u64,
}

#[derive(Debug, Serialize, Deserialize)]
struct PendingInstall {
    version: String,
    started_at: u64,
    /// Причина неудачной установки, если её удалось зафиксировать до выхода.
    #[serde(default)]
    error: Option<String>,
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_secs())
        .unwrap_or(0)
}

fn current_version(app: &AppHandle) -> String {
    app.package_info().version.to_string()
}

fn manual_url_for_status() -> String {
    RELEASES_URL.to_string()
}

fn version_parts(value: &str) -> Vec<u64> {
    value
        .split('.')
        .map(|part| part.trim().parse::<u64>().unwrap_or(0))
        .collect()
}

fn version_at_least(current: &str, target: &str) -> bool {
    let mut current = version_parts(current);
    let mut target = version_parts(target);
    let len = current.len().max(target.len());
    current.resize(len, 0);
    target.resize(len, 0);
    current >= target
}

fn pending_install_path(app: &AppHandle) -> Option<PathBuf> {
    updater_dir(app)
        .ok()
        .map(|directory| directory.join(PENDING_INSTALL_FILE))
}

fn write_pending_install(app: &AppHandle, version: &str) {
    let Some(path) = pending_install_path(app) else {
        return;
    };
    let payload = PendingInstall {
        version: version.to_string(),
        started_at: now_epoch(),
        error: None,
    };
    if let Ok(text) = serde_json::to_string(&payload) {
        let _ = fs::write(path, text);
    }
}

/// Дописывает причину в уже созданный marker: следующий старт покажет её
/// вместо общего «установка отменена или прервана».
fn set_pending_install_error(app: &AppHandle, message: &str) {
    let Some(path) = pending_install_path(app) else {
        return;
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return;
    };
    let Ok(mut payload) = serde_json::from_str::<PendingInstall>(&raw) else {
        return;
    };
    payload.error = Some(message.to_string());
    if let Ok(text) = serde_json::to_string(&payload) {
        let _ = fs::write(path, text);
    }
}

fn take_pending_install(app: &AppHandle) -> Option<PendingInstall> {
    let path = pending_install_path(app)?;
    let raw = fs::read_to_string(&path).ok()?;
    let _ = fs::remove_file(&path);
    serde_json::from_str(&raw).ok()
}

/// The updater exits before msiexec reports anything, so a failed or cancelled
/// install is invisible to the user. The marker written before install lets the
/// next start detect that the version did not change and surface the failure.
fn report_pending_install(app: &AppHandle) -> bool {
    let Some(pending) = take_pending_install(app) else {
        return false;
    };
    let current = current_version(app);
    if version_at_least(&current, &pending.version) {
        return false;
    }
    let message = pending.error.clone().unwrap_or_else(|| {
        format!(
            "Обновление {} не установлено: установка была отменена или прервана. Приложение осталось на версии {}.",
            pending.version, current
        )
    });
    set_status(app, |status| {
        status.phase = "install_failed".into();
        status.current_version = current.clone();
        status.version = Some(pending.version.clone());
        status.error = Some(message.clone());
        status.manual_url = manual_url_for_status();
    });
    log(
        app,
        &format!(
            "install did not complete: target {} current {} started_at {}",
            pending.version, current, pending.started_at
        ),
    );
    request_open_window(app);
    true
}

pub fn initialize(app: &AppHandle) {
    if report_pending_install(app) {
        return;
    }
    let app_handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(CHECK_DELAY_SECS));
        tauri::async_runtime::spawn(async move {
            if let Err(error) = check_now(app_handle.clone(), false).await {
                log(&app_handle, &format!("startup check failed: {error}"));
            }
        });
    });
}

/// Entry point used by the reserved in-page updater route.
pub fn manual_check(app: &AppHandle) {
    request_open_window(app);
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = check_now(app_handle.clone(), true).await {
            log(&app_handle, &format!("manual check failed: {error}"));
        }
    });
}

async fn check_now(app: AppHandle, manual: bool) -> Result<(), String> {
    if app
        .state::<UpdaterState>()
        .checking
        .swap(true, Ordering::AcqRel)
    {
        return Ok(());
    }
    let result = check_inner(&app, manual).await;
    app.state::<UpdaterState>()
        .checking
        .store(false, Ordering::Release);
    result
}

async fn check_inner(app: &AppHandle, manual: bool) -> Result<(), String> {
    let channel = read_channel(app);
    set_status(app, |status| {
        status.phase = "checking".into();
        status.error = None;
        status.progress = 0;
        status.total = None;
        status.version = None;
        status.notes = None;
        status.sha256 = None;
        status.rollout = None;
        status.channel = channel.clone();
        status.checked_at = Some(now_epoch());
    });

    let endpoint = endpoint_for_channel(&channel);
    let mut builder = app
        .updater_builder()
        .timeout(Duration::from_secs(CHECK_TIMEOUT_SECS));
    if std::env::var("AI_CM_UPDATER_NO_PROXY").ok().as_deref() == Some("1") {
        builder = builder.no_proxy();
    }
    if let Some(endpoint) = endpoint {
        builder = builder
            .endpoints(vec![endpoint])
            .map_err(|error| error.to_string())?;
    }
    let updater = match builder.build() {
        Ok(updater) => updater,
        Err(error) => {
            let message = format!("Не удалось инициализировать updater: {error}");
            return Err(set_error(app, message));
        }
    };

    let update = match updater.check().await {
        Ok(update) => update,
        Err(error) => {
            let message = format!("Не удалось проверить обновления: {error}");
            set_error(app, message.clone());
            log(app, &format!("check error: {error}"));
            return Err(message);
        }
    };

    let Some(update) = update else {
        set_status(app, |status| {
            status.phase = "uptodate".into();
            status.version = None;
            status.notes = None;
            status.sha256 = None;
            status.manual_url = manual_url_for_status();
        });
        return Ok(());
    };

    let raw = update.raw_json.clone();
    let version = update.version.clone();
    let notes = update.body.clone();
    let rollout = raw_rollout(&raw);
    let disabled = raw
        .get("disabled")
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    let sha256 = raw_sha256(&raw);
    let cohort = cohort_for(app);

    if disabled || rollout == Some(0) {
        set_status(app, |status| {
            status.phase = "disabled".into();
            status.version = Some(version.clone());
            status.notes = notes.clone();
            status.sha256 = sha256.clone();
            status.rollout = rollout;
            status.manual_url = manual_url_for_status();
        });
        log(app, "update disabled by release manifest (kill-switch)");
        return Ok(());
    }

    if let Some(percent) = rollout {
        if !rollout_allows(cohort, percent) {
            set_status(app, |status| {
                status.phase = "paused".into();
                status.version = Some(version.clone());
                status.notes = notes.clone();
                status.sha256 = sha256.clone();
                status.rollout = rollout;
                status.manual_url = manual_url_for_status();
            });
            log(
                app,
                &format!("rollout {percent}% paused this install (cohort {cohort})"),
            );
            return Ok(());
        }
    }

    if !manual && is_snoozed(app, &version) {
        set_status(app, |status| {
            status.phase = "snoozed".into();
            status.version = Some(version.clone());
            status.notes = notes.clone();
            status.sha256 = sha256.clone();
            status.rollout = rollout;
            status.manual_url = manual_url_for_status();
        });
        return Ok(());
    }

    {
        let state = app.state::<UpdaterState>();
        *state.pending.lock().map_err(|_| "state lock")? = Some(raw);
        *state.bytes.lock().map_err(|_| "state lock")? = None;
    }
    set_status(app, |status| {
        status.phase = "available".into();
        status.version = Some(version.clone());
        status.notes = notes.clone();
        status.sha256 = sha256.clone();
        status.rollout = rollout;
        status.manual_url = manual_url_for_status();
        status.progress = 0;
        status.total = None;
        status.error = None;
    });
    log(app, &format!("update available: {version}"));
    request_open_window(app);
    Ok(())
}

fn endpoint_for_channel(channel: &str) -> Option<tauri::Url> {
    if let Ok(value) = std::env::var("AI_CM_UPDATER_ENDPOINT") {
        return tauri::Url::parse(&value).ok();
    }
    if channel == "beta" {
        return tauri::Url::parse(BETA_ENDPOINT).ok();
    }
    // Stable uses the endpoint baked into tauri.conf.json.
    None
}

fn read_channel(app: &AppHandle) -> String {
    if let Ok(value) = std::env::var("AI_CM_UPDATER_CHANNEL") {
        if value == "beta" {
            return value;
        }
    }
    let path = updater_dir(app).map(|dir| dir.join("channel"));
    if let Ok(path) = path {
        if let Ok(value) = fs::read_to_string(path) {
            if value.trim() == "beta" {
                return "beta".to_string();
            }
        }
    }
    "stable".to_string()
}

fn raw_rollout(raw: &serde_json::Value) -> Option<u64> {
    raw.get("rollout").and_then(|value| value.as_u64())
}

fn raw_sha256(raw: &serde_json::Value) -> Option<String> {
    raw.pointer("/platforms/windows-x86_64/sha256")
        .and_then(|value| value.as_str())
        .or_else(|| raw.get("sha256").and_then(|value| value.as_str()))
        .map(|value| value.to_ascii_lowercase())
}

fn cohort_for(app: &AppHandle) -> u32 {
    let Ok(directory) = updater_dir(app) else {
        return 0;
    };
    let path = directory.join("install-id");
    let value = fs::read_to_string(&path)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| value.len() >= 8)
        .unwrap_or_else(|| {
            let generated = uuid::Uuid::new_v4().simple().to_string();
            let _ = fs::create_dir_all(&directory);
            let _ = fs::write(&path, &generated);
            generated
        });
    cohort_from_install_id(&value)
}

fn cohort_from_install_id(value: &str) -> u32 {
    let compact: String = value.trim().chars().filter(|c| *c != '-').collect();
    if compact.len() < 8 || !compact.chars().all(|c| c.is_ascii_hexdigit()) {
        return 0;
    }
    u32::from_str_radix(&compact[..8], 16).unwrap_or(0) % 100
}

fn rollout_allows(cohort: u32, percent: u64) -> bool {
    percent >= 100 || (cohort as u64) < percent
}

fn snooze_path(app: &AppHandle) -> Option<PathBuf> {
    updater_dir(app).ok().map(|dir| dir.join("snooze.json"))
}

fn is_snoozed(app: &AppHandle, version: &str) -> bool {
    let Some(path) = snooze_path(app) else {
        return false;
    };
    let Ok(text) = fs::read_to_string(path) else {
        return false;
    };
    let Ok(snooze) = serde_json::from_str::<Snooze>(&text) else {
        return false;
    };
    snooze.version == version && snooze.until > now_epoch()
}

fn write_snooze(app: &AppHandle, version: &str) {
    let Some(path) = snooze_path(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let snooze = Snooze {
        version: version.to_string(),
        until: now_epoch() + SNOOZE_SECS,
    };
    if let Ok(text) = serde_json::to_string(&snooze) {
        let _ = fs::write(path, text);
    }
}

fn set_status<F: FnOnce(&mut UpdateStatus)>(app: &AppHandle, change: F) {
    let state = app.state::<UpdaterState>();
    let Ok(mut status) = state.status.lock() else {
        return;
    };
    change(&mut status);
}

fn set_error(app: &AppHandle, message: impl Into<String>) -> String {
    let message = message.into();
    set_status(app, |status| {
        status.phase = "error".into();
        status.error = Some(message.clone());
    });
    log(app, &format!("error: {message}"));
    message
}

fn status_snapshot(app: &AppHandle) -> UpdateStatus {
    let state = app.state::<UpdaterState>();
    let mut status = state
        .status
        .lock()
        .map(|status| status.clone())
        .unwrap_or_default();
    if status.current_version.is_empty() {
        status.current_version = current_version(app);
    }
    if status.manual_url.is_empty() {
        status.manual_url = manual_url_for_status();
    }
    if status.channel.is_empty() {
        status.channel = read_channel(app);
    }
    status
}

pub(crate) fn updater_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = crate::profile_dir(app)
        .map_err(|error| error.to_string())?
        .join("updater");
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    Ok(directory)
}

fn log(app: &AppHandle, message: &str) {
    let Ok(directory) = updater_dir(app) else {
        return;
    };
    let path = directory.join("updater.log");
    if let Ok(metadata) = fs::metadata(&path) {
        if metadata.len() > LOG_LIMIT_BYTES {
            let _ = fs::rename(&path, directory.join("updater.log.1"));
        }
    }
    let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) else {
        return;
    };
    let _ = writeln!(file, "{} {message}", now_epoch());
}

/// WebView2 windows must be created on the main thread. Callers can be on the
/// navigation handler, an async updater task, or an IPC command thread, so the
/// request is posted and never blocks the caller.
fn request_open_window(app: &AppHandle) {
    let app_for_window = app.clone();
    if let Err(error) = app
        .clone()
        .run_on_main_thread(move || open_window_main(&app_for_window))
    {
        eprintln!("[updater] could not post window request: {error}");
    }
}

fn open_window_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("updater") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let Ok(profile) = crate::profile_dir(app) else {
        log(
            app,
            "could not resolve WebView2 profile for the updater window",
        );
        return;
    };
    let built = WebviewWindowBuilder::new(app, "updater", WebviewUrl::App("index.html".into()))
        .title("Обновление — Google-AI-Monitor")
        .inner_size(540.0, 660.0)
        .min_inner_size(440.0, 520.0)
        .resizable(true)
        .data_directory(profile)
        .user_agent(crate::USER_AGENT)
        .additional_browser_args(crate::PAKE_BROWSER_ARGS)
        .center()
        .build();
    match built {
        Ok(window) => {
            let close_window = window.clone();
            let close_app = app.clone();
            let _ = window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let status = status_snapshot(&close_app);
                    if let Some(version) = status.version.as_deref() {
                        write_snooze(&close_app, version);
                    }
                    let _ = close_window.hide();
                }
            });
            let _ = window.show();
            let _ = window.set_focus();
            log(app, "updater window opened");
        }
        Err(error) => log(app, &format!("updater window failed: {error}")),
    }
}

#[tauri::command]
pub fn updater_state(app: AppHandle) -> UpdateStatus {
    status_snapshot(&app)
}

#[tauri::command]
pub async fn updater_check(app: AppHandle) -> Result<UpdateStatus, String> {
    request_open_window(&app);
    check_now(app.clone(), true).await?;
    Ok(status_snapshot(&app))
}

#[tauri::command]
pub async fn updater_download(app: AppHandle) -> Result<UpdateStatus, String> {
    let raw = {
        let state = app.state::<UpdaterState>();
        let pending = state.pending.lock().map_err(|_| "state lock")?;
        pending
            .clone()
            .ok_or_else(|| "Нет доступного обновления".to_string())?
    };
    set_status(&app, |status| {
        status.phase = "downloading".into();
        status.progress = 0;
        status.total = None;
        status.error = None;
    });

    let mut builder = app.updater_builder().timeout(Duration::from_secs(300));
    if std::env::var("AI_CM_UPDATER_NO_PROXY").ok().as_deref() == Some("1") {
        builder = builder.no_proxy();
    }
    let updater = match builder.build() {
        Ok(updater) => updater,
        Err(error) => {
            let message = format!("Не удалось инициализировать updater: {error}");
            return Err(set_error(&app, message));
        }
    };
    let update = match updater.restore_update(raw) {
        Ok(Some(update)) => update,
        Ok(None) => return Err(set_error(&app, "Обновление больше недоступно")),
        Err(error) => {
            let message = format!("Не удалось восстановить обновление: {error}");
            return Err(set_error(&app, message));
        }
    };

    let app_for_progress = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                let state = app_for_progress.state::<UpdaterState>();
                if let Ok(mut status) = state.status.lock() {
                    status.progress = status.progress.saturating_add(chunk as u64);
                    if total.is_some() {
                        status.total = total;
                    }
                };
            },
            || {},
        )
        .await
        .map_err(|error| {
            let message = friendly_download_error(&error.to_string());
            set_error(&app, message.clone());
            log(&app, &format!("download error: {error}"));
            message
        })?;

    let expected = status_snapshot(&app).sha256;
    if let Some(expected) = expected {
        let actual = hex_sha256(&bytes);
        if actual != expected {
            let message = "SHA-256 загруженного файла не совпал. Установка отменена.";
            set_error(&app, message);
            log(&app, "SHA-256 mismatch; install refused");
            return Err(message.into());
        }
    }

    {
        let state = app.state::<UpdaterState>();
        *state.bytes.lock().map_err(|_| "state lock")? = Some(bytes);
    }
    set_status(&app, |status| {
        status.phase = "ready".into();
        status.error = None;
    });
    log(&app, "update downloaded and signature verified");
    Ok(status_snapshot(&app))
}

#[tauri::command]
pub fn updater_install(app: AppHandle) -> Result<(), String> {
    let raw = {
        let state = app.state::<UpdaterState>();
        let pending = state.pending.lock().map_err(|_| "state lock")?;
        pending
            .clone()
            .ok_or_else(|| "Нет доступного обновления".to_string())?
    };
    let bytes = {
        let state = app.state::<UpdaterState>();
        let downloaded = state.bytes.lock().map_err(|_| "state lock")?;
        downloaded
            .clone()
            .ok_or_else(|| "Обновление ещё не загружено".to_string())?
    };
    if let Err(message) = ensure_install_space(&app, bytes.len() as u64) {
        return Err(set_error(&app, message));
    }
    set_status(&app, |status| status.phase = "installing".into());
    let updater = match app.updater_builder().build() {
        Ok(updater) => updater,
        Err(error) => {
            let message = format!("Не удалось инициализировать updater: {error}");
            return Err(set_error(&app, message));
        }
    };
    let update: Update = match updater.restore_update(raw) {
        Ok(Some(update)) => update,
        Ok(None) => return Err(set_error(&app, "Обновление больше недоступно")),
        Err(error) => {
            let message = format!("Не удалось восстановить обновление: {error}");
            return Err(set_error(&app, message));
        }
    };
    if let Some(target) = status_snapshot(&app).version {
        write_pending_install(&app, &target);
        log(&app, &format!("installing {target} ..."));
    }
    match update.restart_after_install(true).install(&bytes) {
        Ok(()) => {
            app.restart();
        }
        Err(error) => {
            let message = friendly_install_error(&error.to_string());
            set_pending_install_error(&app, &message);
            set_error(&app, message.clone());
            log(&app, &format!("install error: {error}"));
            Err(message)
        }
    }
}

#[tauri::command]
pub fn updater_restart(app: AppHandle) {
    app.restart();
}

#[tauri::command]
pub fn updater_later(app: AppHandle) {
    let status = status_snapshot(&app);
    if let Some(version) = status.version.as_deref() {
        write_snooze(&app, version);
    }
    if let Some(window) = app.get_webview_window("updater") {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn updater_close(app: AppHandle) {
    if let Some(window) = app.get_webview_window("updater") {
        let _ = window.hide();
    }
}

#[tauri::command]
pub fn updater_open_manual(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url(manual_url_for_status(), None::<&str>)
        .map_err(|error| error.to_string())
}

fn friendly_download_error(raw: &str) -> String {
    if raw.contains("timeout") || raw.contains("timed out") {
        "Не удалось скачать обновление: истекло время ожидания. Проверьте сеть и прокси.".into()
    } else if raw.contains("certificate") || raw.contains("tls") {
        "Не удалось скачать обновление: ошибка TLS/HTTPS. Проверьте системное время и прокси."
            .into()
    } else if raw.contains("signature")
        || raw.contains("verify")
        || raw.contains("minisign")
        || raw.contains("encoding")
    {
        "Подпись обновления недействительна. Установка отменена.".into()
    } else {
        format!("Не удалось скачать обновление: {raw}")
    }
}

fn friendly_install_error(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if raw.contains("112")
        || lower.contains("disk full")
        || lower.contains("disk_full")
        || lower.contains("not enough space")
        || lower.contains("недостаточно места")
    {
        "Недостаточно свободного места на диске. Освободите место и повторите установку; MSI можно скачать вручную.".into()
    } else if raw.contains("1602") || raw.contains("1223") || raw.contains("cancelled") {
        "Установка отменена (UAC или мастер установки). Обновление можно скачать вручную.".into()
    } else if raw.contains("1603") {
        "Установщик завершился с ошибкой 1603. Скачайте MSI вручную и установите его.".into()
    } else {
        format!("Не удалось установить обновление: {raw}")
    }
}

fn install_target_path() -> Option<PathBuf> {
    for key in ["ProgramFiles", "ProgramW6432", "SystemRoot"] {
        if let Some(value) = std::env::var_os(key) {
            let path = PathBuf::from(value);
            if path.is_dir() {
                return Some(path);
            }
        }
    }
    None
}

#[cfg(windows)]
fn available_space(path: &std::path::Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut free: u64 = 0;
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(free)
}

#[cfg(not(windows))]
fn available_space(_path: &std::path::Path) -> Option<u64> {
    None
}

fn required_install_space(msi_bytes: u64) -> u64 {
    msi_bytes
        .saturating_mul(INSTALL_SPACE_MULTIPLIER)
        .saturating_add(INSTALL_SPACE_RESERVE_BYTES)
}

fn megabytes(bytes: u64) -> u64 {
    bytes.saturating_add(1024 * 1024 - 1) / (1024 * 1024)
}

/// Preflight: не запускаем MSI, если на диске установки заведомо не хватит
/// места. Это единственный случай, когда откат установки был молчаливым:
/// msiexec возвращал управление уже после rollback, и marker не содержал причины.
fn ensure_install_space(app: &AppHandle, msi_bytes: u64) -> Result<(), String> {
    let Some(target) = install_target_path() else {
        return Ok(());
    };
    let available = match available_space(&target) {
        Some(value) => value,
        None => {
            log(
                app,
                &format!(
                    "install preflight skipped: available_space({}) unavailable",
                    target.display()
                ),
            );
            return Ok(());
        }
    };
    let required = required_install_space(msi_bytes);
    if available >= required {
        return Ok(());
    }
    let message = format!(
        "Недостаточно свободного места для установки обновления: нужно примерно {} МБ, свободно {} МБ. Освободите место и повторите; MSI можно скачать вручную.",
        megabytes(required),
        megabytes(available)
    );
    log(
        app,
        &format!(
            "install blocked by disk space: free={available} required={required} target={}",
            target.display()
        ),
    );
    Err(message)
}

fn hex_sha256(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cohort_is_stable_and_bounded() {
        assert_eq!(cohort_from_install_id("00000000deadbeef"), 0);
        assert_eq!(cohort_from_install_id("ffffffff00000000"), 95);
        assert_eq!(cohort_from_install_id("not-a-uuid"), 0);
    }

    #[test]
    fn rollout_math() {
        assert!(rollout_allows(0, 5));
        assert!(rollout_allows(4, 5));
        assert!(!rollout_allows(5, 5));
        assert!(rollout_allows(99, 100));
        assert!(!rollout_allows(0, 0));
    }

    #[test]
    fn sha256_is_lowercase_hex() {
        assert_eq!(
            hex_sha256(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn friendly_errors_cover_signature_and_uac() {
        assert!(friendly_download_error("Invalid encoding in minisign data").contains("Подпись"));
        assert!(friendly_download_error("signature verification failed").contains("Подпись"));
        assert!(friendly_install_error("msiexec failed with 1602").contains("UAC"));
        assert!(friendly_install_error("cancelled by user").contains("UAC"));
    }

    #[test]
    fn friendly_errors_cover_disk_full() {
        assert!(friendly_install_error("msiexec failed with 112").contains("места"));
        assert!(friendly_install_error("ERROR_DISK_FULL").contains("места"));
        assert!(friendly_install_error("There is not enough space on the disk").contains("места"));
    }

    #[test]
    fn pending_install_accepts_legacy_payload_and_keeps_reason() {
        let legacy: PendingInstall =
            serde_json::from_str(r#"{"version":"1.3.12","started_at":1}"#).unwrap();
        assert!(legacy.error.is_none());

        let failed: PendingInstall = serde_json::from_str(
            r#"{"version":"1.3.12","started_at":1,"error":"Недостаточно места"}"#,
        )
        .unwrap();
        assert_eq!(failed.error.as_deref(), Some("Недостаточно места"));
    }

    #[test]
    fn install_space_requirement_has_reserve() {
        assert_eq!(required_install_space(0), INSTALL_SPACE_RESERVE_BYTES);
        assert_eq!(
            required_install_space(10 * 1024 * 1024),
            30 * 1024 * 1024 + INSTALL_SPACE_RESERVE_BYTES
        );
        assert_eq!(megabytes(0), 0);
        assert_eq!(megabytes(1), 1);
        assert_eq!(megabytes(1024 * 1024), 1);
        assert_eq!(megabytes(1024 * 1024 + 1), 2);
    }
}
