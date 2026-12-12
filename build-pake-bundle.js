// build-pake-bundle.js
// Собирает Google Search AI (udm=50) бандл для Pake/Electron-инъекции
// в правильном порядке.
// Порядок приходит из ai-context-monitor/pake-main-world.json — его генерирует
// tools/sync-desktop-apps.mjs из core/platforms/registry.json (тот же порядок,
// что у chrome.scripting.registerContentScripts, runAt document_start, world MAIN).
//
// Использование:
//   node build-pake-bundle.js
//   node build-pake-bundle.js --out pake-bundle.google.js
//
// Почему это важно: в 2.2.0 core/google-search/intercept.js несёт встроенные
// helper-функции (intercept-common больше не отдельный файл) и использует
// только window.parseGoogleFolwrOpen / window.GoogleFolwrUtils из
// utils/google-search-folwr-parser.js. Если порядок нарушить, перехватчик
// стартует без парсера.

'use strict';

const fs = require('fs');
const path = require('path');

const extDir = path.join(__dirname, 'ai-context-monitor');
const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
const outFile = outArg !== -1 && args[outArg + 1]
  ? path.resolve(args[outArg + 1])
  : path.join(extDir, 'pake-bundle.google.js');

// Порядок MAIN-world файлов генерируется из core/platforms/registry.json
// (tools/sync-desktop-apps.mjs) и лежит рядом с бандлом.
const MAIN_WORLD_MANIFEST = path.join(extDir, 'pake-main-world.json');
if (!fs.existsSync(MAIN_WORLD_MANIFEST)) {
  throw new Error(
    'Не найден ai-context-monitor/pake-main-world.json. Запустите ' +
    '`node tools/sync-desktop-apps.mjs` в репозитории ai-context-monitor и ' +
    'закоммитьте сгенерированный файл.'
  );
}
let mainWorld;
try {
  mainWorld = JSON.parse(fs.readFileSync(MAIN_WORLD_MANIFEST, 'utf8'));
} catch (e) {
  throw new Error('Не удалось прочитать ai-context-monitor/pake-main-world.json: ' + e.message);
}
if (!mainWorld || mainWorld.platform !== 'google-search') {
  throw new Error('pake-main-world.json: ожидается platform "google-search", получено "' +
    (mainWorld && mainWorld.platform) + '"');
}
if (!Array.isArray(mainWorld.scripts) || mainWorld.scripts.length === 0) {
  throw new Error('pake-main-world.json: scripts[] пуст');
}
const MAIN_WORLD_FILES = mainWorld.scripts;

// Guard: каждый файл из сгенерированного списка обязан существовать — иначе
// registry и поставка разъехались, и модуль молча выпадет из бандла.
const missingFiles = MAIN_WORLD_FILES.filter((rel) => !fs.existsSync(path.join(extDir, rel)));
if (missingFiles.length) {
  throw new Error('В pake-main-world.json указаны отсутствующие файлы: ' + missingFiles.join(', '));
}

const UI_FILES = ['content.js'];

function read(rel) {
  const abs = path.join(extDir, rel);
  if (!fs.existsSync(abs)) throw new Error('Не найден файл: ' + abs);
  return fs.readFileSync(abs, 'utf8');
}

function section(rel, code) {
  return '\n\n/* ===== ' + rel + ' ===== */\n\n' + code.replace(/\s+$/, '') + '\n';
}

// Инлайн <script> в HTML: последовательность "</script" внутри строки оборвала бы
// тег. Экранируем слэш — для JS-строки значение не меняется ("<\/script" === "</script>").
function inlineForHtml(code) {
  return code.split('</script').join('<\\/script');
}

// 1. Полифил chrome.* для page-world (storage/localStorage, runtime messages, tabs/action).
let bundle = '/* AI Context Monitor — Google Search AI bundle (generated) */\n';
bundle += '/* Chrome MV3 MAIN-world interceptors + UI, order from background.js */\n';

// Pake инжектит custom.js во ВСЕ фреймы (accounts.google.com, ogs.google.com и т.п.).
// Chrome-расширение регистрирует перехватчик и content.js только в главном фрейме
// (allFrames: false). Без гейта в каждом iframe появляется второй виджет, второй
// polyfill и пачка ошибок Trusted Types на DOMParser — они видны в консоли и
// мешают диагностике. Главный фрейм — единственный, где живёт диалог AI Mode.
bundle += '\n/* ===== top-frame gate ===== */\n';
bundle += 'var __aiCmPakeTopFrame = true;\n';
bundle += 'try { __aiCmPakeTopFrame = (window.top === window.self); } catch (eTop) { __aiCmPakeTopFrame = false; }\n';
bundle += 'if (__aiCmPakeTopFrame) {\n';
bundle += section('polyfill.js', read('polyfill.js'));

// 2. Relay: кэширует последний снимок и умеет повторно отдать его UI.
//    Нужен, если первый ai-cm-full-history пришёл до инициализации content.js.
bundle += section('pake-relay.js', `
(function () {
  var lastSnapshot = null;
  try {
    window.addEventListener('ai-cm-full-history', function (ev) {
      try { lastSnapshot = (ev && ev.detail) ? ev.detail : null; } catch (e) { }
    });
  } catch (e) { }
  window.__aiCmPackReplay = function () {
    if (!lastSnapshot) return false;
    try {
      window.dispatchEvent(new CustomEvent('ai-cm-full-history', { detail: lastSnapshot }));
      return true;
    } catch (e) { return false; }
  };
  window.__aiCmPackHasSnapshot = function () { return !!lastSnapshot; };
  window.__aiCmPackSnapshotMeta = function () {
    if (!lastSnapshot) return null;
    return {
      count: lastSnapshot.count || 0,
      threadId: lastSnapshot.threadId || '',
      historyComplete: lastSnapshot.historyComplete === true
    };
  };
})();
`);

// 3. MAIN-world перехватчики в строгом порядке зависимостей.
for (const rel of MAIN_WORLD_FILES) {
  bundle += section(rel, read(rel));
}

// 3b. Восстановление стартового /async/folwr, пропущенного из-за обёртки Pake.
//     custom.js, собранный `pake --inject`, оборачивается в DOMContentLoaded
//     (pake-cli combineFiles). Google успевает запросить историю раньше, и
//     перехватчик её не видит → бейдж считает неполный DOM (заниженный %).
//     URL уже прошедшего запроса доступен через Resource Timing — повторяем его
//     сразу после установки перехватчика.
bundle += section('pake-folwr-recovery', `
(function () {
  if (window.__aiCmPackFolwrRecoveryInstalled) return;
  window.__aiCmPackFolwrRecoveryInstalled = true;

  var startedAt = Date.now();
  var MAX_WAIT_MS = 15000;
  var RETRY_DELAY_MS = 700;
  var LINE = '[AI CM][pack]';

  // Cеть уже дала ПОЛНУЮ базу — восстанавливать нечего. Неполный DOM-добор
  // (historyComplete:false) восстановление не отменяет: именно он и занижает %.
  function hasSnapshot() {
    try {
      if (typeof window.__aiCmPackSnapshotMeta !== 'function') return false;
      var meta = window.__aiCmPackSnapshotMeta();
      return !!(meta && meta.historyComplete === true && meta.count > 0);
    } catch (e) { return false; }
  }

  function findInitialFolwrUrl() {
    try {
      var list = performance.getEntriesByType('resource') || [];
      for (var i = 0; i < list.length; i++) {
        var name = (list[i] && list[i].name) || '';
        if (name.indexOf('/async/folwr') !== -1) return name;
      }
    } catch (e) { }
    return '';
  }

  var scheduled = '';
  var timer = setInterval(function () {
    if (Date.now() - startedAt > MAX_WAIT_MS) { clearInterval(timer); return; }
    if (hasSnapshot()) { clearInterval(timer); return; }
    var url = findInitialFolwrUrl();
    if (!url || url === scheduled) return;
    scheduled = url;
    clearInterval(timer);
    setTimeout(function () {
      if (hasSnapshot()) return;
      try {
        console.log(LINE + ' стартовая история folwr не перехвачена до DOMContentLoaded — повторная загрузка');
        var p = fetch(url, { credentials: 'include' });
        if (p && typeof p.catch === 'function') p.catch(function () { });
      } catch (e) { }
    }, RETRY_DELAY_MS);
  }, 400);
})();
`);

// 3c. Страховка от «бейдж не появился»: content.js ставит MutationObserver
//     только после tryInit(); при медленной отрисовке Google ходы могут
//     появиться позже лестницы 2/4/6с. Пока виджета нет, повторно отдаём
//     последний снимок — это снова запускает tryInit/processAndSend.
bundle += section('pake-ui-keepalive', `
(function () {
  if (window.__aiCmPackUiKeepaliveInstalled) return;
  window.__aiCmPackUiKeepaliveInstalled = true;
  var startedAt = Date.now();
  var MAX_WAIT_MS = 30000;
  var attempts = 0;
  function widgetPresent() {
    try {
      return !!(document.getElementById('ai-context-widget') || document.getElementById('ai-widget-panel'));
    } catch (e) { return true; }
  }
  var timer = setInterval(function () {
    attempts++;
    if (attempts > 15 || Date.now() - startedAt > MAX_WAIT_MS || widgetPresent()) {
      clearInterval(timer);
      return;
    }
    try { if (typeof window.__aiCmPackReplay === 'function') window.__aiCmPackReplay(); } catch (e) { }
  }, 2000);
})();
`);

// 4. UI (content.js) после DOMReady + повторная отдача кэшированного снимка.
let ui = UI_FILES.map((rel) => read(rel)).join('\n\n');

bundle += `
/* ===== UI bootstrap (content.js) ===== */
(function () {
  function replay() {
    try { if (typeof window.__aiCmPackReplay === 'function') window.__aiCmPackReplay(); } catch (e) { }
  }
  function initUI() {
    try {
${ui}
    } catch (e) {
      console.error('[AI CM][pack] UI init error:', e);
    }
    replay();
    setTimeout(replay, 500);
    setTimeout(replay, 1500);
    setTimeout(replay, 3000);
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initUI();
  } else {
    document.addEventListener('DOMContentLoaded', initUI);
  }
  window.addEventListener('load', replay);
})();
`;

// 5. Встроенная страница настроек (аналог клика по иконке расширения в Chrome).
//    options.html + options.css + options.js инлайнятся в srcdoc-iframe: в WebView2
//    inline-скрипты в srcdoc работают (проверено), а chrome.* даёт polyfill.
let optionsHtml = read('options/options.html');
optionsHtml = optionsHtml.replace(
  '<link rel="stylesheet" href="options.css">',
  function () { return '<style>\n' + read('options/options.css') + '\n</style>'; }
);
optionsHtml = optionsHtml.replace(
  '<script src="../options.js"></script>',
  function () {
    // ВАЖНО: replace-функция, а не строка — иначе "$&" внутри options.js
    // подставит сюда найденный тег и сломает инлайн-скрипт.
    return '<script>\n' + inlineForHtml(read('polyfill.js')) + '\n</script>\n<script>\n' + inlineForHtml(read('options.js')) + '\n</script>';
  }
);
optionsHtml = optionsHtml.replace(
  '<head>',
  '<head>\n<script>window.__AI_CM_OPTIONS_FRAME__=true;</script>'
);

bundle += section('pake-settings', `
(function () {
  var OPTIONS_HTML = ${JSON.stringify(optionsHtml)};
  var UPDATER_ROUTE = 'https://updates.ai-context-monitor.invalid/open';
  var overlay = null;

  function closeOptions() {
    try { document.removeEventListener('keydown', onKeyDown); } catch (e) {}
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function onKeyDown(ev) {
    if (ev && ev.key === 'Escape') closeOptions();
  }

  // Google отдаёт страницу с CSP 'strict-dynamic' + nonce: inline-скрипты без
  // nonce в srcdoc-iframe блокируются, и options.js не запускается (пустая
  // статистика, экспорт disabled). Берём nonce текущей страницы и проставляем
  // его всем inline-скриптам страницы настроек.
  function getCspNonce() {
    try {
      var list = document.querySelectorAll('script[nonce]');
      for (var i = 0; i < list.length; i++) {
        var n = list[i].nonce || list[i].getAttribute('nonce');
        if (n) return String(n);
      }
    } catch (e) {}
    return '';
  }

  function applyCspNonce(html, nonce) {
    if (!nonce) return html;
    var attr = String(nonce).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return html.split('<script>').join('<script nonce="' + attr + '">');
  }

  function openOptions() {
    if (overlay) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', openOptions); return; }

    overlay = document.createElement('div');
    overlay.id = 'ai-cm-options-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(17,24,39,.55);display:flex;align-items:center;justify-content:center;padding:24px;';

    var frame = document.createElement('iframe');
    frame.setAttribute('title', 'AI Context Monitor — настройки');
    frame.style.cssText = 'width:420px;max-width:96vw;height:min(780px,92vh);border:0;border-radius:14px;background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.35);';
    frame.addEventListener('load', function () { bindFrame(frame); });
    frame.srcdoc = applyCspNonce(OPTIONS_HTML, getCspNonce());

    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть настройки');
    close.textContent = '✕';
    close.style.cssText = 'position:absolute;top:14px;right:14px;width:36px;height:36px;border-radius:50%;border:0;background:#fff;color:#111827;font-size:18px;line-height:1;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.2);';
    close.addEventListener('click', closeOptions);

    overlay.addEventListener('click', function (ev) { if (ev.target === overlay) closeOptions(); });
    overlay.appendChild(frame);
    overlay.appendChild(close);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKeyDown);
  }

  window.__aiCmOpenOptions = openOptions;
  window.__aiCmCloseOptions = closeOptions;

  function isSettingsShortcut(ev) {
    return !!(ev && ev.ctrlKey && ev.altKey && !ev.shiftKey &&
      (ev.code === 'Comma' || ev.key === ','));
  }

  function isWidgetShortcut(ev) {
    return !!(ev && ev.ctrlKey && ev.altKey && !ev.shiftKey &&
      (ev.code === 'KeyH' || ev.key === 'h' || ev.key === 'H' || ev.key === 'р' || ev.key === 'Р'));
  }

  function isUpdateShortcut(ev) {
    return !!(ev && ev.ctrlKey && ev.altKey && !ev.shiftKey &&
      (ev.code === 'KeyU' || ev.key === 'u' || ev.key === 'U' || ev.key === 'у' || ev.key === 'У'));
  }

  function openAppUpdates() {
    try { window.top.location.href = UPDATER_ROUTE; } catch (e) {
      try { window.location.href = UPDATER_ROUTE; } catch (e2) {}
    }
  }

  function toggleWidget() {
    try {
      chrome.storage.sync.get(['showWidget'], function (res) {
        // Скрыт -> показать, видим -> скрыть.
        var next = !!(res && res.showWidget === false);
        chrome.storage.sync.set({ showWidget: next });
      });
    } catch (e) {}
  }

  function bindFrame(frame) {
    try {
      var doc = frame.contentDocument;
      if (!doc) return;

      // Подсказка на случай, если индикатор скрыли и не знают, как вернуть.
      var cb = doc.getElementById('show-widget');
      var row = cb && cb.closest ? cb.closest('.checkbox-row') : null;
      if (row && !doc.getElementById('ai-cm-pake-hint')) {
        var hint = doc.createElement('div');
        hint.id = 'ai-cm-pake-hint';
        hint.className = 'hint';
        hint.style.marginTop = '6px';
        hint.textContent = 'Если индикатор скрыт: Ctrl+Alt+H — показать, Ctrl+Alt+, — настройки, Ctrl+Alt+U — обновления.';
        row.insertAdjacentElement('afterend', hint);
      }

      // Esc и горячие клавиши внутри iframe не всплывают в родительское окно.
      if (!frame.__aiCmKeysBound) {
        frame.__aiCmKeysBound = true;
        doc.addEventListener('keydown', function (ev) {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            closeOptions();
          } else if (isSettingsShortcut(ev)) {
            ev.preventDefault();
            closeOptions();
          } else if (isWidgetShortcut(ev)) {
            ev.preventDefault();
            toggleWidget();
          } else if (isUpdateShortcut(ev)) {
            ev.preventDefault();
            openAppUpdates();
          }
        }, true);
      }
    } catch (e) {}
  }

  document.addEventListener('keydown', function (ev) {
    if (isSettingsShortcut(ev)) {
      ev.preventDefault();
      if (overlay) closeOptions(); else openOptions();
    } else if (isWidgetShortcut(ev)) {
      ev.preventDefault();
      toggleWidget();
    } else if (isUpdateShortcut(ev)) {
      ev.preventDefault();
      openAppUpdates();
    }
  }, true);

  function addSettingsButton() {
    var panel = document.getElementById('ai-widget-panel');
    if (!panel) return;
    if (!panel.querySelector('.ai-cm-settings-btn')) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-cm-btn ai-cm-settings-btn';
      btn.textContent = '⚙ Настройки расширения';
      btn.style.cssText = 'margin-top:8px;width:100%;';
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        openOptions();
      });
      panel.appendChild(btn);
    }
    if (!panel.querySelector('.ai-cm-updates-btn')) {
      var updates = document.createElement('button');
      updates.type = 'button';
      updates.className = 'ai-cm-btn ai-cm-updates-btn';
      updates.textContent = '⟳ Обновления приложения';
      updates.style.cssText = 'margin-top:6px;width:100%;';
      updates.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        openAppUpdates();
      });
      panel.appendChild(updates);
    }
  }

  function start() { setInterval(addSettingsButton, 1000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
`);

// Закрываем top-frame gate, открытый перед polyfill.js.
bundle += '\n} /* __aiCmPakeTopFrame */\n';

fs.writeFileSync(outFile, bundle, 'utf8');

// 5. Статическая проверка порядка: зависимости Google Search AI должны быть
//    объявлены до core/google-search-intercept.js, UI — после перехватчика.
const positions = {};
for (const rel of MAIN_WORLD_FILES) {
  positions[rel] = bundle.indexOf('/* ===== ' + rel + ' ===== */');
}
positions.ParserExport = bundle.indexOf('window.parseGoogleFolwrOpen');
positions.Intercept = bundle.indexOf('window.__aiCmGoogleSearchInterceptInstalled');
positions.Ui = bundle.indexOf('/* ===== UI bootstrap');
positions.Settings = bundle.indexOf('/* ===== pake-settings ===== */');
positions.UpdaterRoute = bundle.indexOf('updates.ai-context-monitor.invalid/open');
positions.Recovery = bundle.indexOf('/* ===== pake-folwr-recovery ===== */');
positions.Keepalive = bundle.indexOf('/* ===== pake-ui-keepalive ===== */');
positions.TopGate = bundle.indexOf('var __aiCmPakeTopFrame = true;');

const errors = [];
for (const rel of MAIN_WORLD_FILES) {
  if (positions[rel] === -1) errors.push('не найдена секция ' + rel);
}
if (positions.ParserExport === -1) errors.push('не найден экспорт парсера parseGoogleFolwrOpen');
if (positions.Intercept === -1) errors.push('intercept не установлен');
if (positions.ParserExport > positions.Intercept) errors.push('parseGoogleFolwrOpen объявлен ПОСЛЕ intercept');
if (positions.Ui === -1 || positions.Ui < positions.Intercept) errors.push('UI должен идти после intercept');
if (positions.Settings === -1 || positions.Settings < positions.Ui) errors.push('настройки должны идти после UI');
if (positions.UpdaterRoute === -1) errors.push('не найдена кнопка/маршрут обновлений приложения');
if (positions.TopGate === -1 || positions.TopGate > positions.ParserExport) errors.push('top-frame gate должен стоять до перехватчика');
if (positions.Recovery === -1 || positions.Recovery < positions.Intercept) errors.push('folwr-recovery должен идти после intercept');
if (positions.Keepalive === -1 || positions.Keepalive < positions.Recovery) errors.push('ui-keepalive должен идти после folwr-recovery');
if (bundle.indexOf('pake-think-collapse') !== -1) errors.push('DeepSeek-блок pake-think-collapse не должен попадать в Google-бандл');

const order = MAIN_WORLD_FILES.map((rel) => positions[rel]);
for (let i = 1; i < order.length; i++) {
  if (order[i] !== -1 && order[i - 1] !== -1 && order[i] < order[i - 1]) {
    errors.push('нарушен порядок: ' + MAIN_WORLD_FILES[i] + ' идёт после ' + MAIN_WORLD_FILES[i - 1]);
  }
}

const bytes = Buffer.byteLength(bundle, 'utf8');
console.log('Собрано: ' + outFile);
console.log('Размер: ' + (bytes / 1024 / 1024).toFixed(2) + ' МБ');
console.log('Порядок: ' + MAIN_WORLD_FILES.map((rel) => rel + '=' + positions[rel]).join(' ') +
  ' Intercept=' + positions.Intercept + ' Ui=' + positions.Ui);
if (errors.length) {
  console.error('ОШИБКА ПОРЯДКА:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log('OK: Google Search AI модули объявлены до core/google-search/intercept.js');
