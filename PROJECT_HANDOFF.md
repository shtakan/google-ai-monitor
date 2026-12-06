# PROJECT_HANDOFF — Google-AI-Monitor

Базовая версия документа для продолжения работы в будущих сессиях.
Дата фиксации: 2026-12-06 · Версия: 1.2.7 · **Статус: Tauri 2 shell + free-mode updater; расширение 2.4.5 встроено**.

## 1. Что это

Десктопное приложение для **Google Search AI Mode** (`https://www.google.com/search?udm=50`),
собранное сборщиком **Pake**. Внутрь страницы инжектится расширение
**AI Context Monitor** ([shtakan/ai-context-monitor](https://github.com/shtakan/ai-context-monitor),
Chrome MV3): бейдж показывает загрузку контекста, модель, токены и лимит окна, а настройки
расширения открываются поверх страницы вместо попапа Chrome.

## 2. Стек

| Слой | Технология |
|---|---|
| Оболочка приложения | Tauri 2.12.7 — **Rust + WebView2** (Windows), собственный минимальный shell |
| Рантайм страницы | WebView2 / Chromium, `www.google.com/search?udm=50` |
| Расширение внутри страницы | JS (Chrome MV3 `dist`), один инжектируемый бандл |
| Сборка бандла | Node.js, `build-pake-bundle.js` (без внешних зависимостей) |
| Установщик | MSI (Tauri bundler), иконка `icons/img.png` |
| Обновления | `tauri-plugin-updater`, minisign, HTTPS GitHub Releases, passive MSI |

Pake 3.x был прежней оболочкой и остаётся референсом поведения. `node_modules/`
нужен для ESLint/CLI; для сборки бандла сам по себе не требуется.

## 3. Архитектура репозитория

```text
google-ai-desktop-app/
├─ build-pake-bundle.js              # Google-сборщик бандла + инлайн настроек
├─ ai-context-monitor/               # КОПИЯ dist оригинального расширения
│  ├─ manifest.json                  # версия 2.4.5 — источник истины по версии
│  ├─ core/google-search-intercept.js
│  ├─ utils/google-search-folwr-parser.js
│  ├─ utils/intercept-common.js
│  ├─ polyfill.js                    # шим chrome.* для WebView2
│  ├─ pake-bundle.google.js          # СГЕНЕРИРОВАННЫЙ бандл — не править руками
│  └─ options/, content.js, options.js, …
├─ src-tauri/                        # Rust/Tauri 2 shell
│  ├─ src/lib.rs                     # главное окно, popups, reserved updater route
│  ├─ src/download.rs                # WebView2 downloads → Downloads
│  ├─ src/updater.rs                 # check/download/install, rollout, snooze, logs
│  ├─ tauri.conf.json                # identifier, MSI, upgradeCode, updater endpoint
│  └─ capabilities/updater.json      # capability только для локального updater-окна
├─ updater-ui/                       # локальное окно обновлений (HTML/CSS/JS)
├─ tools/                            # latest.json, release gate, tests
├─ docs/UPDATER.md                   # контракт обновлений, ключи, canary, rollback
├─ docs/decisions/free-mode-updater.md
├─ icons/img.png                     # исходная иконка приложения
├─ README.md, README.ru.md, CHANGELOG.md, LICENSE, PROJECT_HANDOFF.md
└─ scripts/check-version-sync.mjs    # проверка версий
```

### `ai-context-monitor/` — копия `dist`

Каталог **не является источником кода**. Это результат `node build.mjs` из репозитория
`ai-context-monitor-clean` (`dist`), скопированный целиком. Ручные правки здесь теряются
при следующем обновлении из источника — исключение составляют `polyfill.js` и
`pake-bundle.google.js` (генерируются/поддерживаются в этом репозитории).

### `polyfill.js` — шим `chrome.*`

Эмулирует браузерные API расширения поверх WebView2 и `localStorage`:

- `chrome.runtime` — `getManifest()`, `getURL()`, `id`, `onMessage`/`sendMessage`;
- `chrome.storage.local` / `.sync` / `.session` — обёртка над `localStorage`
  (session очищается при закрытии приложения);
- `chrome.tabs` / `chrome.action` — заглушки + внутренняя шина сообщений;
- мост настроек: страница настроек открывается как `srcdoc`-iframe.

Google отдаёт CSP со `strict-dynamic` и nonce, поэтому inline-скрипты страницы настроек
без nonce блокируются. `build-pake-bundle.js` при открытии панели берёт nonce текущей
страницы и проставляет его всем `<script>` в `srcdoc`; иначе `options.js` не запускается
и панель показывает пустую статистику. `polyfill.js` идемпотентен: бандл Pake
инжектится в каждый фрейм, а страница настроек содержит ещё одну inline-копию, и вторая
инициализация не должна создавать второй набор storage-listeners. Изменения
`chrome.storage` из родительской страницы пробрасываются в открытую панель через
`postMessage`, чтобы статистика и кнопки экспорта обновлялись без перезагрузки.

Файла `polyfill.js` нет в `dist` расширения-источника, поэтому при обновлении версии
копирование его не обновляет — версию в `chrome.runtime.getManifest()` правят вручную.

### `build-pake-bundle.js` — Google-сборщик

Склеивает модули расширения в один инжектируемый файл в строгом порядке зависимостей:

```text
utils/debug.js
utils/google-search-folwr-parser.js
utils/intercept-common.js
core/google-search-intercept.js
```

Затем добавляет UI (`content.js`) и встроенную страницу настроек. DeepSeek-модули и
DeepSeek-сворачивание рассуждений в Google-бандл не входят.

### Почему бандл не стартует на `document_start`

`pake --inject` склеивает файлы через `combineFiles` в pake-cli и оборачивает каждый JS в
`window.addEventListener('DOMContentLoaded', ...)`. Поэтому бандл исполняется не на
`document_start`, а примерно на 550 мс — уже после стартового `GET /async/folwr` (~430 мс).
Без сетевой истории бейдж считает только DOM и занижает процент (например, 5.0% / 6462
токена вместо 8.4% / 10733).

Компенсация в `build-pake-bundle.js`:

- `pake-folwr-recovery` — находит URL уже выполненного `/async/folwr` в
  `performance.getEntriesByType('resource')` и повторяет его через пропатченный `fetch`
  сразу после установки перехватчика. Восстановление прекращается, когда пришёл полный
  снимок (`historyComplete === true`, `count > 0`).
- `pake-ui-keepalive` — пока виджет не появился, повторно отдаёт последний снимок через
  `__aiCmPackReplay`, чтобы `tryInit`/`processAndSend` сработали при медленной отрисовке.
- top-frame gate — весь бандл работает только в главном фрейме
  (`window.top === window.self`), как `allFrames: false` у Chrome-расширения. Это убирает
  второй виджет и ошибки Trusted Types в `accounts.google.com`/`ogs.google.com`.

Сборщик падает, если:

- в `core/` есть `google-*.js`, не включённый в `MAIN_WORLD_FILES`;
- парсер или `utils/intercept-common.js` объявлены после перехватчика;
- UI или настройки идут раньше перехватчика;
- top-frame gate, folwr-recovery или ui-keepalive стоят не на своих местах;
- в бандл попал `pake-think-collapse`.

## 4. Сборка

```powershell
cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app

# 1. бандл расширения
node .\build-pake-bundle.js
node --check .\ai-context-monitor\pake-bundle.google.js

# 2. версии и приложение + MSI
node .\scripts\check-version-sync.mjs
npm run tauri:build
```

Результат — `src-tauri\target\release\bundle\msi\Google-AI-Monitor_<version>_x64_en-US.msi`.
Для updater-артефактов задать `TAURI_SIGNING_PRIVATE_KEY` и
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (секреты, не коммитить). Перед проверкой новой
сборки **закрыть старую версию приложения**: работающий процесс держит прежний бандл.

Историческая Pake-команда (не используется новым shell):

```powershell
pake "https://www.google.com/search?udm=50" `
  --name "Google-AI-Monitor" `
  --identifier com.shtakan.googleaimonitor `
  --app-version 1.2.0 `
  --icon .\icons\img.png `
  --inject .\ai-context-monitor\pake-bundle.google.js
```

Обновление расширения из источника: собрать `dist` в `ai-context-monitor-clean`,
скопировать всё содержимое `dist` в `ai-context-monitor/` с заменой, синхронизировать
версию в `polyfill.js`, проверить `MAIN_WORLD_FILES`, пересобрать бандл. Подробный цикл —
в `README.ru.md`, раздел «Обновление расширения из `ai-context-monitor-clean`».

## 5. Статус

**Updater 2026-12-04.** Shell переведён на Tauri 2.12.7. Free-mode updater
использует тот же код, что проверен на пилоте DeepSeek: check → download →
minisign verify → SHA-256 → passive MSI; rollout/kill-switch/no-downgrade;
updater-окно изолировано capability. Production UpgradeCode
`{1C20C118-69EF-5D6B-B87E-72ECDC2A4AAA}` сохранён, `ALLUSERS=1` и publisher
`shtakan` проверяются `tools/check-updater-config.mjs`. Полная установка/UAC и
Windows 10/11 — ручная матрица. Без production pubkey и GitHub secrets релиз
блокируется.

**Упаковка 1.2.7.**

- Встроенное расширение: **2.4.5**.
- Google-бандл: `ai-context-monitor/pake-bundle.google.js` (~0.62 МБ), `node --check` — OK.
- `npm run check:version` — 10 проверок; `npm run check:bundle` — OK.
- `npm run lint` — 0 ошибок (3 предупреждения в upstream-файлах расширения).
- MSI: `Google-AI-Monitor.msi` (собирается Pake с `--app-version 1.2.3`).

Обновление 1.2.3 (2026-12-02): расширение 2.4.2 → 2.4.3 (TypeScript-миграция MAIN,
Stages 21–24; Claude paste-queue фикс). MSI пересобран.

Обновление 1.1.0 (2026-11-24): расширение 2.0.38 → 2.2.0; в 2.2.0
`utils/intercept-common.js` встроен в `core/google-search-intercept.js`,
поэтому `MAIN_WORLD_FILES` и проверки порядка обновлены. MSI пересобран.

Паритет бейджа (2026-11-05): на треде из 12 ходов упакованное приложение показывало
5.0% / 6462 токена (`netBaseMsgs=0`), а браузер — 8.4% / 10733 (`netBaseMsgs=24`).
Причина — обёртка Pake `DOMContentLoaded` (см. раздел 3). Повторный `/async/folwr`,
запрошенный после установки перехватчика, даёт `count=24`, `textLen=34753`,
`historyComplete=true` и бейдж `10733 / 128000 = 8.4%`. Живой тест восстановления в
установленном приложении подтвердил автоматический переход к 8.4%.

Проверено статически:

- порядок Google-модулей;
- отсутствие DeepSeek-блока `pake-think-collapse`;
- наличие экспортов `window.parseGoogleFolwrOpen`, `window.GoogleFolwrUtils`;
- синтаксис итогового бандла.

Проверено живьём (WebView2 + CDP):

- запуск приложения и доступность AI Mode (`udm=50`), ответ на запрос;
- бейдж показывает `0.0%` и считает токены (например, 56);
- `chrome.runtime.getManifest().version` = `2.2.0`, `parseGoogleFolwrOpen` = function,
  `__aiCmGoogleSearchInterceptInstalled` = true;
- панель настроек: статистика (Google Search AI / Gemini (Search AI) / токены / лимит),
  hint «Готово к экспорту», кнопки экспорта активны;
- экспорт TXT и MD сохраняет файлы в системную папку загрузок (проверено содержимое);
- `Ctrl+Alt+,` открывает/закрывает настройки, в том числе при скрытом индикаторе;
- `Ctrl+Alt+H` показывает/скрывает индикатор;
- `showWidget=false` сохраняется после перезапуска приложения;
- изменения истории из страницы обновляют открытую панель без перезагрузки.

Известное поведение:

- При экспорте WebView2 показывает стандартное окно загрузок Edge; файл при этом
  сохраняется в Downloads. Это поведение Pake (`download.rs`, `SetHandled(false)`),
  а не ошибка расширения.
- Для настроек нужен nonce родительской страницы. Если Google изменит CSP/разметку,
  панель настроек может перестать загружаться — тогда нужен fallback на инжектированный
  бандл (выполнять `options.js` после DOMReady внутри iframe).

## 6. Правила для будущих сессий

1. Не править `ai-context-monitor/` вручную, кроме `polyfill.js` и сгенерированного бандла.
2. Не трогать `pake-bundle.google.js` напрямую — генерировать `build-pake-bundle.js`.
3. Держать версии `manifest.json`, `polyfill.js`, `README*`, `docs/index.html`,
   `package.json`, `src-tauri/tauri.conf.json` и `src-tauri/Cargo.toml` согласованными;
   проверять `npm run check:version`.
4. После изменения бандла — `node --check`, пересборка MSI и переустановка приложения.
5. Не смешивать Google- и DeepSeek-сборки: у них разные `--name`, `--identifier`,
   `--icon`, URL, upgradeCode и MSI.
6. Updater: production pubkey — только в `src-tauri/tauri.conf.json`; приватный ключ и
   пароль — только в GitHub Secrets / офлайн. Не коммитить `*.key`, `*.sig`, `latest.json`.
7. Контракт обновлений — `docs/UPDATER.md`; архитектурное решение —
   `docs/decisions/free-mode-updater.md`. Менять UpgradeCode нельзя.
8. Файлы: UTF-8, LF. В git не попадают `node_modules/`, `*.msi`, `*.exe`, `dist/`, `.env`,
   `*.log`, `src-tauri/target/`, `src-tauri/gen/`.
