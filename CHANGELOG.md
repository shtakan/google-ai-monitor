# Changelog

Все заметные изменения проекта. Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
версионирование — [Semantic Versioning](https://semver.org/lang/ru/).

## [1.0.0] - 2026-11-03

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
- Иконка `icons/google-ai.png`.

### Исправлено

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
