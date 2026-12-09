[English](README.md) | [Русский](README.ru.md)

# Google-AI-Monitor

**Google-AI-Monitor** — десктопное приложение на Tauri 2.12.7 (Rust + WebView2)
для **Google Search AI Mode** (`google.com/search?udm=50`)
со встроенным расширением **AI Context Monitor**: бейдж показывает загрузку контекста,
модель и лимит, а настройки расширения открываются прямо на странице.
Pake 3.x был прежней оболочкой и остаётся референсом поведения.

- **Репозиторий расширения:** [shtakan/ai-context-monitor](https://github.com/shtakan/ai-context-monitor)
- **Стек:** Tauri 2.12.7 (Rust, WebView2); Node.js собирает бандл и updater-UI
- **Платформа:** Windows (MSI-установщик, WebView2 Runtime)
- **Текущая версия:** 1.2.11 - см. [CHANGELOG.md](CHANGELOG.md)
- **Bundled extension:** 2.4.6 — AI Context Monitor, см. [manifest.json](ai-context-monitor/manifest.json)

## Установка

1. Скачайте `Google-AI-Monitor_*.msi` и `SHA256SUMS.txt` со
   [страницы релизов](https://github.com/shtakan/google-ai-monitor/releases).
2. Проверьте MSI (желательно):
   `Get-FileHash .\Google-AI-Monitor_*.msi -Algorithm SHA256` — хеш должен совпасть
   с `SHA256SUMS.txt`.
3. Откройте установленный **Google-AI-Monitor**.
4. При необходимости войдите в Google и откройте AI Mode:
   `https://www.google.com/search?udm=50`.
5. Задайте вопрос. Бейдж контекста появится в правом нижнем углу.

> **Free-mode.** Установщик не подписан Authenticode. Windows покажет
> **«Неизвестный издатель»** / SmartScreen: выберите **Подробнее → Выполнить
> в любом случае**. Это известное ограничение бесплатной сборки, а не признак
> подмены. Обновления подписаны minisign, подпись проверяется до установки.

## Обновления

> **Разовая миграция.** Автообновление начинается с 1.2.6. Если установлена
> Pake-версия 1.2.5, один раз установите
> `Google-AI-Monitor_1.2.6_x64_en-US.msi` вручную. Профиль WebView2, вход и
> настройки сохраняются. Дальше обновления предлагаются внутри приложения.

- Через 20 секунд после старта приложение неблокирующе проверяет GitHub Releases
  по HTTPS и показывает окно с release notes, кнопками **«Скачать и установить»**
  и **«Позже»**. Без явного согласия ничего не устанавливается.
- Ручная проверка: **⚙ Настройки расширения → ⟳ Обновления приложения**,
  `Ctrl+Alt+U` или кнопка в окне обновления.
- MSI ставится в passive-режиме. Windows запросит UAC; при отмене остаётся
  старая версия, приложение можно запустить снова.
- При ошибке сети/подписи/UAC используйте ссылку **«Скачать вручную с GitHub
  Releases»** и проверьте SHA-256. Ожидаемый SHA-256 показан в окне обновления.
- Контракт, каналы и откат: `docs/UPDATER.md`.

## Настройки расширения

1. Нажмите на круглый бейдж внизу справа.
2. В открывшейся панели нажмите **⚙ Настройки расширения**.
3. Появится страница настроек (как попап расширения в Chrome):
   - статистика по текущему разговору (сайт, модель, токены, лимит, заполнение, источник);
   - модель: «Автоопределение» или принудительный выбор;
   - лимит контекста: «Авто» или % от авто-порога;
   - переключатель «Показывать индикатор»;
   - прочие параметры расширения.

Закрыть: кнопка **✕**, клавиша **Esc** или клик по затемнённому фону.

Изменения применяются сразу, без перезапуска.

## Горячие клавиши

- **Ctrl+Alt+,** — открыть/закрыть настройки. Работает, даже если индикатор скрыт.
- **Ctrl+Alt+H** — показать/скрыть индикатор на странице.
- **Ctrl+Alt+U** — открыть окно обновлений приложения (ручная проверка).

## Что сохраняется

Настройки хранятся в профиле WebView2 (`localStorage`) и переживают перезапуск приложения.
API-ключ (BYOK) хранится в `sessionStorage` и очищается при закрытии приложения — это
ближе к поведению `chrome.storage.session` в Chrome.

## Сборка

Требования: Node.js 20+, Rust stable, WebView2 Runtime.

```powershell
cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app

# 1. Инжектируемый бандл расширения
node .\build-pake-bundle.js
node --check .\ai-context-monitor\pake-bundle.google.js
node .\scripts\check-version-sync.mjs

# 2. Приложение + MSI (Tauri 2 shell)
npm run tauri:build
```

Результат — `src-tauri\target\release\bundle\msi\Google-AI-Monitor_<версия>_x64_en-US.msi`.
Для updater-артефактов задайте `TAURI_SIGNING_PRIVATE_KEY` и
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (ключ не коммитить). Pake CLI для сборки
больше не нужен; старая команда оставлена в `PROJECT_HANDOFF.md` как история.

Раньше Pake оборачивал каждый `--inject` JS в `window.addEventListener('DOMContentLoaded', ...)`,
поэтому бандл не мог стартовать на `document_start`, как Chrome-расширение. Google
запрашивает историю треда (`GET /async/folwr`) раньше `DOMContentLoaded`; без неё бейдж
считал только текст DOM и показывал заниженный процент. Новый shell инжектит бандл на
`document_start`, а `pake-folwr-recovery` остаётся страховкой: он берёт URL уже
выполненного `/async/folwr` из Resource Timing и повторяет запрос через пропатченный
`fetch`. Бандл по-прежнему работает только в главном фрейме, как `allFrames: false`.

Перед проверкой новой сборки **удалите старую версию приложения**: работающий процесс
держит прежний бандл, а Windows может показать старое окно/иконку.

## Обновление расширения из `ai-context-monitor-clean`

`ai-context-monitor/` — не место для ручных правок: это копия собранного `dist` из
репозитория-источника. Полный цикл:

1. Собрать расширение в источнике:

   ```powershell
   cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
   node build.mjs
   ```

2. Скопировать **всё** содержимое `dist` в `ai-context-monitor` (с заменой):

   ```powershell
   $src = 'C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean\dist'
   $dst = 'C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app\ai-context-monitor'
   Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
   ```

3. Перейти в папку приложения и проверить версии:

   ```powershell
   cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app
   (Get-Content .\ai-context-monitor\manifest.json -Raw | ConvertFrom-Json).version
   Select-String -Path .\ai-context-monitor\polyfill.js -Pattern "version: '"
   node .\scripts\check-version-sync.mjs
   ```

   Версия в `manifest.json` должна совпадать с `package.json` источника, а версия в
   `chrome.runtime.getManifest()` внутри `polyfill.js` — с `manifest.json`. Файла
   `polyfill.js` в `dist` нет, поэтому копирование его не обновляет: правьте вручную.
   Если версия расширения изменилась, обновите также версии в `README.md`,
   `README.ru.md` и `ai-context-monitor/docs/index.html` — это проверит
   `check-version-sync.mjs`.

4. Проверить список Google-модулей. В `build-pake-bundle.js` порядок должен быть:

   ```text
   utils/debug.js
   utils/google-search-folwr-parser.js
   utils/intercept-common.js
   core/google-search-intercept.js
   ```

   Если в `dist` появился новый `core/google-*.js`, добавьте его в
   `MAIN_WORLD_FILES` до `core/google-search-intercept.js`. Сборщик падает, если
   какой-либо `core/google-*.js` не включён в список.

5. Собрать и проверить бандл:

   ```powershell
   node .\build-pake-bundle.js
   node --check .\ai-context-monitor\pake-bundle.google.js
   ```

6. Пересобрать MSI (см. «Сборка»), удалить старую версию, установить новый MSI и
   запустить заново.

Быстрая проверка после запуска (CDP/DevTools): `chrome.runtime.getManifest().version`
совпадает с `manifest.json`, в консоли есть `[ai-cm-google-search]`, бейдж считает токены.

## Иконка

Иконка приложения — `icons/img.png`. Её можно заменить своей: квадратный PNG, лучше
1024×1024, прозрачный фон. Pake сам конвертирует PNG в `.ico`. Прежние иконки лежат в
`icons/archive/`.

## Ограничения

- Google AI Mode доступен не во всех странах/аккаунтах; в WebView2 Google может показать
  consent, captcha или страницу `/sorry/`. Это ограничение Google, а не расширения.
- Экспорт и диагностика используют `chrome.tabs.sendMessage`; в Pake они работают через
  `polyfill.js` и обработчик `chrome.runtime.onMessage` в `content.js`.
- Страница настроек — `srcdoc`-iframe с инлайн-версией `options.html` + `options.css` +
  `options.js` + `polyfill.js`. Google отдаёт CSP со `strict-dynamic` и nonce, поэтому
  inline-скриптам iframe проставляется nonce родительской страницы: без этого браузер
  блокирует `options.js`, и панель показывает пустую статистику. Внешние ссылки
  открываются в браузере по умолчанию.
- Google Search — SPA: после перехода между AI-тредами бейдж может обновиться с задержкой
  до одного цикла перехвата.
- Экспорт сохраняет файл в системную папку загрузок; WebView2 при этом показывает
  стандартное окно загрузок Edge. Это поведение Pake/WebView2, а не расширения.
- Приложение не обходит ограничения Google и не автоматизирует запросы: оно открывает
  обычную веб-страницу во встроенном WebView2.

## Файлы

- `build-pake-bundle.js` — сборка Google-бандла, инлайн страницы настроек и кнопки в панели.
- `ai-context-monitor/pake-bundle.google.js` — сгенерированный инжектируемый бандл.
- `ai-context-monitor/polyfill.js` — шим `chrome.*` для WebView2.
- `ai-context-monitor/options/options.html`, `options.css` — страница настроек.
- `ai-context-monitor/options.js` — логика настроек.
- `icons/img.png` — иконка приложения для `--icon`.
- `scripts/check-version-sync.mjs` — проверка согласованности версий.
- `PROJECT_HANDOFF.md` — архитектура и статус проекта.

## Отладка

Добавьте `--debug` к команде Pake и запустите exe с CDP:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222 --remote-allow-origins=*'
```

Проверка в консоли страницы:

```js
chrome.runtime.getManifest().version
typeof window.parseGoogleFolwrOpen
window.__aiCmGoogleSearchInterceptInstalled
```
