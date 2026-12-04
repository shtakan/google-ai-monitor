# ADR — free-mode auto-update for desktop apps

Дата: 2026-12-04. Статус: принято; DeepSeek-Monitor — пилот, Google-AI-Monitor
переведён на ту же архитектуру.
Область: Google-AI-Monitor 1.2.5.

## Контекст

Приложение собрано Pake CLI 3.21.0 (Tauri 2.12.7). Pake-шаблон не содержит
`tauri-plugin-updater`, а CLI не имеет updater-опции. Обновление сейчас ручное:
пользователь скачивает MSI с GitHub Releases и ставит его поверх.

Владелец принял решение: бесплатный free-mode auto-update без платных сервисов,
без покупного Authenticode и без Microsoft Store. Допустимое ограничение —
предупреждение Windows «Неизвестный издатель» / SmartScreen; оно должно быть
честно описано, а не замаскировано self-signed сертификатом.

## Рассмотренные варианты

1. **Pinned fork Pake + updater-плагин.** GPL-3.0-or-later с output exception;
   форк и встраивание updater в pake-cli/шаблон связывают обновления с чужим
   app lifecycle.
2. **Companion updater/launcher.** Лишний процесс/UAC, не атомарен, усложняет
   single-instance/профиль. Оставлен как fallback.
3. **Собственный минимальный Tauri 2 shell (выбран).** Официальные
   `tauri-plugin-updater` + `tauri-plugin-single-instance` +
   `tauri-plugin-window-state`; Pake — референс поведения. Инжектируемый
   бандл расширения не переписывается.

Fallback выбирается только при измеримой критичной разнице в
downloads/popups/WebView2. На пилоте DeepSeek такой разницы не найдено:
download-обработчик WebView2 перенесён, popups создаются через `on_new_window`,
профиль указывает на тот же `%APPDATA%\Google-AI-Monitor`, а direct
`document_start`-инъекция даже убирает необходимость в Pake-обёртке
`DOMContentLoaded` (recovery остаётся страховкой).

## Parity checklist

| Поведение | Pake 3.21 | Новый shell | Статус |
|---|---|---|---|
| WebView2 profile / login | `%APPDATA%\Google-AI-Monitor` | тот же путь через `data_directory` | проверено кодом |
| Downloads | WebView2 UI, Downloads, без overwrite | тот же `DownloadStarting`-обработчик | проверено на пилоте |
| Popups | `on_new_window` → окно | `on_new_window` → окно, `window.opener` сохраняется | проверено на пилоте |
| Hotkeys `Ctrl+Alt+,` / `Ctrl+Alt+H` | JS в бандле | тот же бандл, добавлен `Ctrl+Alt+U` | проверено сборкой |
| Single instance | `tauri-plugin-single-instance` | тот же плагин, фокус главного окна | проверено на пилоте |
| Window state | `tauri-plugin-window-state` | тот же плагин, label `pake` | проверено кодом |
| Browser args / UA | Pake defaults | те же аргументы и Chrome UA | проверено кодом |
| Google folwr recovery | нужна из-за `DOMContentLoaded`-обёртки | `document_start`; recovery остаётся | проверено сборкой |
| Updater | нет | updater + minisign + passive MSI | проверено QA-конфигом |

## Решение

- Google-AI-Monitor переходит на собственный Tauri 2 shell в этом репозитории.
- `ai-context-monitor/pake-bundle.google.js` остаётся генерируемым артефактом
  `build-pake-bundle.js`; shell инжектит его на `document_start`.
- Продуктовое поведение вне обновлений не меняется: тот же профиль, hotkeys,
  downloads, popups, настройки.
- Google-специфика (CSP nonce для srcdoc-настроек, top-frame gate,
  folwr-recovery, ui-keepalive) сохраняется в бандле без изменений.

## Последствия

- Появляется Rust-код и CI-сборка MSI; Pake CLI больше не обязателен для
  сборки приложения.
- Один раз при переходе с Pake-сборки на новую MSI может потребоваться
  подтверждение UAC; профиль WebView2 и логины сохраняются.
- Windows покажет «Неизвестный издатель»/SmartScreen. Это принятое ограничение
  free-mode; minisign-проверка не заменяет Authenticode.
- Ключ minisign и GitHub secrets — обязательные внешние артефакты владельца.
  Без них production-релиз блокируется; QA идёт с тестовым ключом.
