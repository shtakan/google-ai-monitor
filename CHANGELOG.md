# Changelog

Все заметные изменения проекта. Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
версионирование — [Semantic Versioning](https://semver.org/lang/ru/).

## [1.2.15] - 2026-12-15

### Изменено

- Исправлен drag-and-drop файлов и изображений в чат: добавлен
  `.disable_drag_drop_handler()` в цепочке `WebviewWindowBuilder`, чтобы Tauri
  не перехватывал HTML5 drop.
- Встроенное расширение обновлено до **2.5.2**: полнота истории и badge на
  Gemini, инициализация ChatGPT/Claude, lifecycle виджета Gemini. Разрешения
  не менялись.

## [1.2.14] - 2026-12-13

### Изменено

- Встроенное расширение обновлено до **2.5.1**: quota-aware
  storage, обязательный конверт fullHistory, lifecycle виджета,
  индекс архивов, общие retry/stream-хелперы. Новых пользовательских
  возможностей нет.
- `pake-main-world.json` генерируется из registry расширения;
  PDF-хелпер в DeepSeek-бандле проверяется по символу.

Разрешения манифеста и desktop shell не менялись.

## [1.2.13] - 2026-12-12

### Изменено

- Встроенное расширение обновлено до **2.5.0**: TXT-роли
  `USER:`/`ASSISTANT:` на всех 8 платформах, каталог моделей P1–P3
  (144 → 121), live-фиксы AI Studio, DeepSeek, Qwen, Gemini, Claude и
  Perplexity, clean-core Phase 6.
- `build-pake-bundle.js` переведён на раскладку `core/<platform>/`;
  порядок MAIN-world модулей соответствует `core/platforms/registry.json`.
- Синхронизация расширения удаляет stale-файлы прошлых раскладок.

Разрешения манифеста и desktop shell не менялись.

## [1.2.12] - 2026-12-10

### Изменено

- Встроенное расширение обновлено до **2.4.7**: кэш scroll-контейнера Gemini,
  тихий старт Service Worker (диагностика только под `aiCmDebug`) и
  тестовый слой direct-import для адаптеров. Разрешения манифеста, ключи
  хранилища и проводные события не менялись; desktop shell без изменений.

## [1.2.11] - 2026-12-09

### Исправлено

- Окно «Обновление не установлено» больше не перезаписывается стартовой
  проверкой через 20 секунд: при обнаружении незавершённой установки
  автоматическая проверка в этом запуске пропускается, повтор — по кнопке
  «Проверить снова».

## [1.2.10] - 2026-12-09

### Исправлено

- Если установка обновления была отменена (UAC) или прервана (например,
  нехватка места), при следующем запуске показывается окно «Обновление не
  установлено» с повторной проверкой и ручной загрузкой. Раньше окно
  обновления просто исчезало, и пользователь не знал, что версия не
  изменилась.

## [1.2.9] - 2026-12-06

### Изменено

- Встроенное расширение обновлено до **2.4.6**: диагностическая метрика
  `applyMs` для Qwen (payload → history emit, только под `aiCmDebug`),
  восстановленная evidence P1 Qwen/Firefox и dev-зависимости. Runtime-
  поведение расширения и desktop shell не менялись.

## [1.2.8] - 2026-12-06

### Исправлено

- Закрытие главного окна теперь завершает приложение, даже если окно
  обновления уже создавалось. Ранее скрытое updater-окно удерживало
  процесс, и повторный запуск через single-instance не показывал окно.
- Если главное окно отсутствует, single-instance восстанавливает его
  (`focus_main` → `create_main_window(..., true)`).
- Release workflow: `workflow_dispatch` для существующего тега обновляет
  assets, а не пытается создать релиз заново (`$LASTEXITCODE` вместо
  проверки вывода `gh release view`).

## [1.2.7] - 2026-12-06

### Исправлено

- Release notes в `latest.json` больше не начинаются со строки даты из
  заголовка CHANGELOG: генератор пропускает `## [версия] - дата` и берёт
  только тело раздела.
- Документация updater: отмена UAC оставляет текущую версию и требует
  ручного запуска приложения; beta-канал требует отдельной поддержки
  prerelease в `check-version-sync`.

## [1.2.6] - 2026-12-06

### Миграция

- Первый релиз с auto-update. Пользователям Pake-сборки 1.2.5 нужно один раз
  установить MSI 1.2.6 вручную; профиль WebView2, вход и настройки сохраняются.
  Дальнейшие обновления приложение предлагает само.

### Добавлено

- Free-mode auto-update: проверка GitHub Releases по HTTPS, окно с release
  notes, согласие пользователя, прогресс, passive MSI, UAC, ручной fallback
  и SHA-256. Подпись minisign проверяется до установки; каналы stable/beta,
  rollout и kill-switch. Контракт — `docs/UPDATER.md`.
- Ручная проверка обновлений: кнопка «⟳ Обновления приложения» в настройках,
  `Ctrl+Alt+U` и кнопка в окне обновления.

### Изменено

- Оболочка приложения переведена с Pake CLI на собственный минимальный
  Tauri 2.12.7 shell (`src-tauri/`). Google-специфика (CSP nonce для
  srcdoc-настроек, top-frame gate, folwr-recovery, ui-keepalive) сохранена;
  профиль WebView2, downloads, popups, hotkeys, single instance и window state
  не менялись.
- Инъекция бандла теперь выполняется на `document_start`; folwr-recovery
  остаётся страховкой для медленных стартов.

### Безопасность

- Updater-окно — локальная страница с отдельной capability; удалённая страница
  не имеет доступа к updater-командам (ACL).
- Production-конфиг требует HTTPS и production minisign pubkey; релизный CI
  падает без ключа.

### Ограничения

- Нет Authenticode: Windows показывает «Неизвестный издатель»/SmartScreen.
  Это принятое ограничение free-mode, а не publisher trust.
- Полный UAC-сценарий (установка/отмена) проверяется вручную на Windows 10/11.

## [1.2.5] - 2026-12-04

Обновлён встроенный AI Context Monitor (**2.4.4 → 2.4.5**): внутренняя
централизация (Qwen-runtime вынесен в отдельный модуль, каталоги событий и
ключей storage), тесты и упаковка. Пользовательских изменений поведения нет.

### Изменено

- Встроенное расширение синхронизировано до 2.4.5; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.5`.

### Проверки

- `node scripts/check-version-sync.mjs` — OK.
- `node --check ai-context-monitor/pake-bundle.google.js` — OK.

## [1.2.4] - 2026-12-02

Обновлён встроенный AI Context Monitor (**2.4.3 → 2.4.4**): ускорение Qwen
(P1/P1b), исправление полноты истории Qwen (ложный `[LOW CONFIDENCE]` на
больших чатах) и узкий Claude paste-queue fallback.

### Изменено

- Встроенное расширение синхронизировано до 2.4.4; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.4`.

### Проверки

- `node scripts/check-version-sync.mjs` — OK.
- `node --check ai-context-monitor/pake-bundle.google.js` — OK.

## [1.2.3] - 2026-12-02

Обновлён встроенный AI Context Monitor (**2.4.2 → 2.4.3**): TypeScript-
миграция оставшихся MAIN-кандидатов (Stages 21–24) — AI Studio, Claude,
Qwen, Google Search AI; поведение не менялось. Дополнительно исправлен
Claude paste-queue fallback (`ptext` → `aptext`) с регресс-тестами; для
текущего формата Claude ветка дормантна (работает inline-путь).

### Изменено

- Встроенное расширение синхронизировано до 2.4.3; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.3`.

### Проверки

- `npm run check:version` — app 1.2.3 / ext 2.4.3.
- `npm run check:bundle`.
- `npm run lint`.

## [1.2.2] - 2026-12-01

Обновлён встроенный AI Context Monitor (**2.4.1 → 2.4.2**): завершение
TypeScript-миграции MAIN (Stages 12–20), вынос Qwen history parser в
`utils/qwen-history-parser.ts`, in-place TS для `qwen-files`/`gemini-files`.
Поведение не менялось — это типизация и type-stripped сборка.

### Изменено

- Встроенное расширение синхронизировано до 2.4.2; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.2`.

### Проверки

- `npm run check:version` — app 1.2.2 / ext 2.4.2.
- `npm run check:bundle`.
- `npm run lint`.

## [1.2.1] - 2026-11-30

Обновлён встроенный AI Context Monitor (**2.4.0 → 2.4.1**): метрика Qwen
(объём переписки, «В модель ушло», сжатие), BUG-28 Firefox SPA, состояние
загрузки полной истории. Для Google Search AI поведение метрики не меняется.

### Изменено

- Встроенное расширение синхронизировано до 2.4.1; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.1`.

### Проверки

- `node scripts/check-version-sync.mjs` — app 1.2.1 / ext 2.4.1.
- `node --check ai-context-monitor/pake-bundle.google.js`.

## [1.2.0] - 2026-11-27

Обновлён встроенный AI Context Monitor (**2.2.0 → 2.4.0**): Stage 0–9
(`content.ts` 3 005, `processAndSend` 397), нативный экспорт Qwen/ChatGPT,
безопасный манифест Qwen JSON `files[]`, PDF reload-fix, browser mediators.

### Изменено

- Встроенное расширение синхронизировано с 2.4.0; `polyfill.js` и
  `pake-bundle.google.js` пересобраны.
- MSI собран с `--app-version 1.2.0`.

### Проверено

- `npm run check:version` — app 1.2.0 / ext 2.4.0.
- `npm run check:bundle`.
- `npm run lint`.

## [1.1.0] - 2026-11-24

Обновление поставки встроенного расширения AI Context Monitor (**2.0.38 → 2.2.0**):
единая модель сообщений, LimitModel (окно/порог/лимит аккаунта), токенизатор v3,
фиксы ChatGPT/Gemini/Qwen/GSA, надёжный ручной экспорт; `gpt-6-mini` закрыт как
not-separable.

### Изменено

- Встроенное расширение: 2.0.38 → 2.2.0.
- `pake-bundle.google.js` пересобран из 2.2.0. В 2.2.0 `utils/intercept-common.js`
  встроен в `core/google-search-intercept.js`, поэтому список `MAIN_WORLD_FILES`
  обновлён, а проверки порядка подстроены под минифицированный intercept.
- MSI пересобран с `--app-version 1.1.0`.

### Проверено

- `npm run check:version` — 10 проверок, app 1.1.0 / ext 2.2.0.
- `npm run check:bundle` — синтаксис и порядок модулей OK.
- `npm run lint` — без новых ошибок.

## [1.0.0] - 2026-11-05

Первая упаковка Google Search AI Mode.

### Добавлено

- Pake-приложение **Google-AI-Monitor** для `https://www.google.com/search?udm=50`.
- Встроенное расширение **AI Context Monitor 2.0.38** с Google Search AI адаптером.
- Google-сборщик `build-pake-bundle.js` с порядком MAIN-world модулей:
  `utils/debug.js` → `utils/google-search-folwr-parser.js` →
  `utils/intercept-common.js` → `core/google-search-intercept.js`.
- Встроенная панель настроек и горячие клавиши `Ctrl+Alt+,` / `Ctrl+Alt+H`.
- Отдельные идентификаторы приложения: `Google-AI-Monitor`,
  `com.shtakan.googleaimonitor`.
- Иконка `icons/img.png` (прежние иконки — в `icons/archive/`).

### Исправлено

- Бейдж занижал контекст относительно браузера: Pake оборачивает `--inject` в
  `DOMContentLoaded`, поэтому перехватчик не видел стартовый `GET /async/folwr` и считал
  только DOM (5.0% / 6462 токена вместо 8.4% / 10733). Добавлен `pake-folwr-recovery`:
  URL уже выполненного запроса берётся из Resource Timing и повторяется через
  пропатченный `fetch`. Восстановление останавливается на полном снимке
  (`historyComplete === true`, `count > 0`).
- Бейдж мог не появиться при медленной отрисовке Google: добавлен `pake-ui-keepalive`,
  который до появления виджета повторно отдаёт последний снимок.
- Бандл теперь работает только в главном фрейме (`window.top === window.self`), как
  `allFrames: false` у Chrome-расширения: убраны второй виджет и ошибки Trusted Types
  в `accounts.google.com`/`ogs.google.com`.
- Панель настроек: inline-скрипты в `srcdoc`-iframe блокировались CSP Google
  (`strict-dynamic` + nonce). Теперь им проставляется nonce родительской страницы —
  статистика заполняется, кнопки экспорта активны.
- `polyfill.js`: защита от повторной инициализации в iframe (бандл Pake и inline-копия)
  и проброс изменений `chrome.storage` из страницы в открытую панель настроек.

### Проверено

- `node build-pake-bundle.js` — бандл собран, `node --check` без ошибок.
- `scripts/check-version-sync.mjs` — версии приложения и расширения согласованы.
- Живой запуск: Google AI Mode отвечает, бейдж считает токены, панель настроек
  показывает статистику, экспорт TXT/MD сохраняет файлы, работают `Ctrl+Alt+,`
  и `Ctrl+Alt+H`, `showWidget=false` переживает перезапуск.
