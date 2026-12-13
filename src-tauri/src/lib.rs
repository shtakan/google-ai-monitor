mod download;
mod updater;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::webview::{NewWindowFeatures, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub(crate) const PROFILE_DIR: &str = "Google-AI-Monitor";
const APP_NAME: &str = "Google-AI-Monitor";
const HOME_URL: &str = "https://www.google.com/search?udm=50";
const UPDATER_ROUTE_HOST: &str = "updates.ai-context-monitor.invalid";
pub(crate) const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
    (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36";
pub(crate) const PAKE_BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
    --disable-blink-features=AutomationControlled";
const EXTENSION_BUNDLE: &str = include_str!("../../ai-context-monitor/pake-bundle.google.js");

static POPUP_COUNTER: AtomicU32 = AtomicU32::new(0);

pub(crate) fn profile_dir(app: &AppHandle) -> std::io::Result<PathBuf> {
    if let Ok(value) = std::env::var("AI_CM_PROFILE_DIR") {
        let path = PathBuf::from(value);
        std::fs::create_dir_all(&path)?;
        return Ok(path);
    }
    let path = app
        .path()
        .config_dir()
        .map_err(|error| std::io::Error::other(error.to_string()))?
        .join(PROFILE_DIR);
    std::fs::create_dir_all(&path)?;
    Ok(path)
}

fn is_updater_route(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(UPDATER_ROUTE_HOST) && url.path() == "/open"
}

fn nav_allowed(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http" | "about")
}

fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("pake") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    if let Ok(window) = create_main_window(app, true) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn create_main_window(app: &AppHandle, visible: bool) -> tauri::Result<WebviewWindow> {
    let profile = profile_dir(app)?;
    let app_for_nav = app.clone();
    let app_for_popup = app.clone();
    let window = WebviewWindowBuilder::new(
        app,
        "pake",
        WebviewUrl::External(HOME_URL.parse().expect("home URL must parse")),
    )
    .title(APP_NAME)
    .inner_size(1280.0, 820.0)
    .min_inner_size(900.0, 600.0)
    .center()
    .visible(visible)
    .data_directory(profile)
    .user_agent(USER_AGENT)
    .additional_browser_args(PAKE_BROWSER_ARGS)
    .initialization_script(EXTENSION_BUNDLE)
    // Keep WebView2's HTML5 drag-and-drop path instead of Tauri's OS-level
    // handler; without this, file drops never reach the page on Windows.
    .disable_drag_drop_handler()
    .on_navigation(move |url| {
        if is_updater_route(url) {
            let app = app_for_nav.clone();
            std::thread::spawn(move || updater::manual_check(&app));
            return false;
        }
        nav_allowed(url)
    })
    .on_new_window(move |url, features| open_popup(&app_for_popup, url, features))
    .build()?;

    let app_for_close = app.clone();
    let _ = window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            app_for_close.exit(0);
        }
    });

    download::install(&window);

    let fallback = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(3000));
        let _ = fallback.show();
    });

    Ok(window)
}

fn open_popup(
    app: &AppHandle,
    target: Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    let label = format!(
        "popup-{}",
        POPUP_COUNTER.fetch_add(1, Ordering::Relaxed) + 1
    );
    let Ok(profile) = profile_dir(app) else {
        return NewWindowResponse::Deny;
    };
    let title = target.host_str().unwrap_or("Google-AI-Monitor");
    let build = WebviewWindowBuilder::new(
        app,
        &label,
        // WebView2 loads the popup's address itself; loading it here as well
        // would drop window.opener and break sign-in popups.
        WebviewUrl::External("about:blank".parse().expect("about:blank must parse")),
    )
    .title(title)
    .window_features(features)
    .focused(true)
    .data_directory(profile)
    .user_agent(USER_AGENT)
    .additional_browser_args(PAKE_BROWSER_ARGS)
    .on_navigation(nav_allowed)
    .on_document_title_changed(|window, title| {
        if !title.trim().is_empty() {
            let _ = window.set_title(&title);
        }
    })
    .build();

    match build {
        Ok(window) => {
            download::install(&window);
            let _ = window.set_focus();
            NewWindowResponse::Create { window }
        }
        Err(error) => {
            eprintln!("[popup] could not open window: {error}");
            NewWindowResponse::Deny
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_revealed = Arc::new(AtomicBool::new(false));

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main(app);
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        & !tauri_plugin_window_state::StateFlags::VISIBLE,
                )
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(updater::UpdaterState::default())
        .invoke_handler(tauri::generate_handler![
            updater::updater_state,
            updater::updater_check,
            updater::updater_download,
            updater::updater_install,
            updater::updater_restart,
            updater::updater_later,
            updater::updater_close,
            updater::updater_open_manual,
        ])
        .setup(|app| {
            let window = create_main_window(app.handle(), false)?;
            let _ = window;
            updater::initialize(app.handle());
            Ok(())
        })
        .on_page_load(move |webview, payload| {
            if webview.label() != "pake" || !matches!(payload.event(), PageLoadEvent::Finished) {
                return;
            }
            if startup_revealed.swap(true, Ordering::AcqRel) {
                return;
            }
            if let Some(window) = webview.app_handle().get_webview_window("pake") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Google-AI-Monitor")
        .run(|_app, _event| {});
}
