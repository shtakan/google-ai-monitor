'use strict';

const internals = window.__TAURI_INTERNALS__;
const invoke = (cmd, args) => internals.invoke(cmd, args);

const el = (id) => document.getElementById(id);
const ui = {
  versionLine: el('version-line'),
  spinner: el('spinner'),
  headline: el('headline'),
  detail: el('detail'),
  notesWrap: el('notes-wrap'),
  notes: el('notes'),
  progressWrap: el('progress-wrap'),
  bar: el('bar'),
  progressText: el('progress-text'),
  error: el('error'),
  hashWrap: el('hash-wrap'),
  hash: el('hash'),
  primary: el('primary'),
  secondary: el('secondary'),
  later: el('later'),
  manual: el('manual'),
  close: el('close'),
  channel: el('channel-line'),
};

let lastPhase = '';
let primaryAction = null;
let secondaryAction = null;
let pollTimer = null;

function isDiskFull(status) {
  return /места|disk full|not enough space/i.test(String(status.error || ''));
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let index = 0;
  let number = value;
  while (number >= 1024 && index < units.length - 1) {
    number /= 1024;
    index += 1;
  }
  return `${number.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function setActions({ primary, secondary, later }) {
  primaryAction = primary ? primary.run : null;
  secondaryAction = secondary ? secondary.run : null;
  for (const [button, spec] of [
    [ui.primary, primary],
    [ui.secondary, secondary],
  ]) {
    if (spec) {
      button.hidden = false;
      button.textContent = spec.label;
    } else {
      button.hidden = true;
    }
  }
  ui.later.hidden = !later;
  if (later) ui.later.textContent = later.label || 'Позже';
}

function showProgress(progress, total) {
  ui.progressWrap.hidden = false;
  const percent = total && total > 0 ? Math.min(100, Math.round((progress / total) * 100)) : null;
  ui.bar.style.width = `${percent === null ? 5 : percent}%`;
  ui.progressText.textContent = percent === null
    ? `Загружено ${formatBytes(progress)}`
    : `${percent}% · ${formatBytes(progress)} из ${formatBytes(total)}`;
}

function hideExtras() {
  ui.notesWrap.hidden = true;
  ui.progressWrap.hidden = true;
  ui.error.hidden = true;
  ui.hashWrap.hidden = true;
  ui.spinner.hidden = true;
}

function render(status) {
  const phase = status.phase || 'idle';
  const current = status.currentVersion || '—';
  const available = status.version || '';
  ui.versionLine.textContent = available
    ? `Установлена ${current} · доступна ${available}`
    : `Установлена ${current}`;
  ui.channel.textContent = `Канал обновлений: ${status.channel || 'stable'}`;
  if (status.sha256) {
    ui.hashWrap.hidden = false;
    ui.hash.textContent = status.sha256;
  }

  if (phase !== lastPhase) {
    hideExtras();
    lastPhase = phase;
  }

  ui.error.hidden = !status.error;
  if (status.error) ui.error.textContent = status.error;

  switch (phase) {
    case 'checking':
      ui.spinner.hidden = false;
      ui.headline.textContent = 'Проверяем обновления…';
      ui.detail.textContent = 'Запрос к GitHub Releases по HTTPS.';
      setActions({ later: null });
      break;
    case 'available':
      ui.headline.textContent = 'Доступно обновление';
      ui.detail.textContent = 'Установка начнётся только после вашего согласия.';
      ui.notesWrap.hidden = !status.notes;
      ui.notes.textContent = status.notes || '';
      setActions({
        primary: { label: 'Скачать и установить', run: () => runDownload() },
        later: { label: 'Позже' },
      });
      break;
    case 'downloading':
      ui.headline.textContent = 'Загружаем обновление…';
      ui.detail.textContent = 'Подпись minisign проверяется до установки.';
      ui.spinner.hidden = false;
      showProgress(status.progress || 0, status.total || 0);
      setActions({ later: { label: 'Скрыть' } });
      break;
    case 'ready':
      ui.headline.textContent = 'Обновление загружено и проверено';
      ui.detail.textContent = 'Приложение закроется, установщик Windows запросит подтверждение UAC, затем приложение запустится снова.';
      ui.notesWrap.hidden = !status.notes;
      ui.notes.textContent = status.notes || '';
      showProgress(status.progress || status.total || 1, status.total || status.progress || 1);
      setActions({
        primary: { label: 'Перезапустить и установить', run: () => runInstall() },
        later: { label: 'Позже' },
      });
      break;
    case 'installing':
      ui.headline.textContent = 'Устанавливаем…';
      ui.detail.textContent = 'Подтвердите запрос UAC. Если отменить — приложение останется на текущей версии.';
      ui.spinner.hidden = false;
      setActions({});
      break;
    case 'uptodate':
      ui.headline.textContent = 'У вас последняя версия';
      ui.detail.textContent = 'Новых обновлений на выбранном канале нет.';
      setActions({
        primary: { label: 'Проверить снова', run: () => runCheck() },
      });
      break;
    case 'paused': {
      const wave = typeof status.rollout === 'number' ? ` (${status.rollout}%)` : '';
      ui.headline.textContent = 'Обновление пока недоступно';
      ui.detail.textContent = `Поэтапный выпуск: эта установка не входит в текущую волну${wave}. Проверьте позже — волна расширится — или установите вручную с GitHub Release.`;
      setActions({
        primary: { label: 'Проверить снова', run: () => runCheck() },
      });
      break;
    }
    case 'disabled':
      ui.headline.textContent = 'Обновления временно отключены';
      ui.detail.textContent = 'Издатель приостановил рассылку. Ручная установка доступна на GitHub Releases.';
      setActions({
        primary: { label: 'Проверить снова', run: () => runCheck() },
      });
      break;
    case 'snoozed':
      ui.headline.textContent = 'Обновление отложено';
      ui.detail.textContent = 'Напоминание появится позже. Можно проверить вручную сейчас.';
      setActions({
        primary: { label: 'Проверить снова', run: () => runCheck() },
      });
      break;
    case 'install_failed':
      ui.headline.textContent = 'Обновление не установлено';
      ui.detail.textContent = isDiskFull(status)
        ? 'На диске установки недостаточно свободного места. Освободите место и повторите установку.'
        : 'Установка была отменена или прервана. Приложение осталось на текущей версии.';
      setActions({
        primary: { label: 'Проверить снова', run: () => runCheck() },
        secondary: { label: 'Скачать вручную', run: () => runManual() },
      });
      break;
    case 'error':
      ui.headline.textContent = 'Не удалось обновить';
      ui.detail.textContent = isDiskFull(status)
        ? 'Освободите место на диске установки и повторите проверку; MSI можно скачать вручную.'
        : 'Можно повторить проверку или скачать MSI вручную и проверить SHA-256.';
      setActions({
        primary: { label: 'Повторить проверку', run: () => runCheck() },
        secondary: { label: 'Скачать вручную', run: () => runManual() },
      });
      break;
    default:
      ui.headline.textContent = 'Проверка обновлений';
      ui.detail.textContent = 'Нажмите «Проверить обновления», чтобы запросить GitHub Releases.';
      setActions({
        primary: { label: 'Проверить обновления', run: () => runCheck() },
      });
      break;
  }
}

async function refresh() {
  try {
    const status = await invoke('updater_state');
    render(status);
  } catch (error) {
    ui.error.hidden = false;
    ui.error.textContent = `Не удалось прочитать состояние обновления: ${error}`;
  }
}

async function runCheck() {
  setActions({});
  ui.spinner.hidden = false;
  ui.headline.textContent = 'Проверяем обновления…';
  try {
    render(await invoke('updater_check'));
  } catch (error) {
    await refresh();
    ui.error.hidden = false;
    ui.error.textContent = `Ошибка проверки: ${error}`;
  }
}

async function runDownload() {
  try {
    render(await invoke('updater_download'));
  } catch (error) {
    await refresh();
    ui.error.hidden = false;
    ui.error.textContent = String(error);
  }
}

async function runInstall() {
  try {
    await invoke('updater_install');
  } catch (error) {
    await refresh();
    ui.error.hidden = false;
    ui.error.textContent = String(error);
  }
}

async function runManual() {
  try {
    await invoke('updater_open_manual');
  } catch (error) {
    ui.error.hidden = false;
    ui.error.textContent = `Не удалось открыть ссылку: ${error}`;
  }
}

ui.primary.addEventListener('click', () => primaryAction && primaryAction());
ui.secondary.addEventListener('click', () => secondaryAction && secondaryAction());
ui.later.addEventListener('click', async () => {
  await invoke('updater_later');
});
ui.manual.addEventListener('click', runManual);
ui.close.addEventListener('click', async () => {
  await invoke('updater_close');
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') invoke('updater_close');
});

refresh();
pollTimer = setInterval(refresh, 700);
window.addEventListener('beforeunload', () => clearInterval(pollTimer));
