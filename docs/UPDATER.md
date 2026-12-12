# Updater contract — Google-AI-Monitor

Действует с версии 1.2.5 (shell переведён на Tauri updater).
Связанное решение: `docs/decisions/free-mode-updater.md`.

## 1. Версии и каналы

- Версия приложения — SemVer `MAJOR.MINOR.PATCH` (beta: `-beta.N`).
  Источник истины — `package.json`; `src-tauri/tauri.conf.json`,
  `src-tauri/Cargo.toml`, `Cargo.lock`, README и `manifest.json` расширения
  проверяются `npm run check:version`.
- `stable` — обычный тег `vX.Y.Z`, endpoint
  `https://github.com/shtakan/google-ai-monitor/releases/latest/download/latest.json`.
- `beta` — prerelease-тег `vX.Y.Z-beta.N`; манифест также кладётся в
  rolling-release `updater-beta`, endpoint
  `https://github.com/shtakan/google-ai-monitor/releases/download/updater-beta/latest.json`.
  Примечание: `scripts/check-version-sync.mjs` принимает app-версию
  `X.Y.Z` и `X.Y.Z-beta.N`; версия расширения остаётся plain `X.Y.Z`.
  Beta-канал в релизном цикле 1.2.6 не упражнялся.
- Канал хранится в `%APPDATA%\Google-AI-Monitor\updater\channel` (`stable` по
  умолчанию, `beta` — опционально). `AI_CM_UPDATER_CHANNEL` — QA-переключатель.

## 2. `latest.json`

Tauri static-format. Пример:

```json
{
  "version": "1.3.0",
  "notes": "Что нового…",
  "pub_date": "2026-12-05T10:00:00Z",
  "channel": "stable",
  "rollout": 5,
  "platforms": {
    "windows-x86_64": {
      "signature": "<minisign signature>",
      "url": "https://github.com/shtakan/google-ai-monitor/releases/download/v1.3.0/Google-AI-Monitor_1.3.0_x64_en-US.msi",
      "sha256": "<64 lowercase hex>",
      "size": 4227072
    }
  }
}
```

- `signature` — minisign `.sig`, созданный Tauri CLI при сборке MSI.
- `sha256`/`size` — дополнительные поля; клиент показывает SHA-256 и
  проверяет его после загрузки.
- `rollout` — 0..100, процент установок, которым предлагается версия.
- `disabled: true` — kill-switch.
- Неизвестные поля игнорируются Tauri; клиент читает `rollout`, `disabled`
  и `sha256` из `raw_json`.

## 3. Безопасность free-mode

- Только HTTPS; `dangerousInsecureTransportProtocol` в production запрещён
  (проверяется `npm run check:updater:release`).
- minisign-подпись проверяется до установки; битая/подменённая подпись —
  отказ без запуска установщика.
- SHA-256 проверяется после загрузки; несовпадение — отказ.
- No-downgrade: `requireSignedVersion=true` привязывает подпись к версии;
  Tauri updater ставит только версию строго выше текущей; MSI MajorUpgrade
  также блокирует downgrade.
- `installMode=passive`: UAC и прогресс установщика видны. Updater запускает
  `msiexec` и завершает процесс до появления UAC; при отмене UAC остаётся
  текущая версия, автозапуск не происходит — приложение нужно запустить
  вручную.
- Профиль WebView2 (`%APPDATA%\Google-AI-Monitor`) вне каталога установки и
  переживает обновление.
- Authenticode не используется. Windows покажет «Неизвестный издатель» /
  SmartScreen; это документированное ограничение.

## 4. UX

- Проверка на старте — через 20 с, не блокирует запуск.
- Ручная проверка: настройки расширения → «⟳ Обновления приложения»,
  `Ctrl+Alt+U`, или кнопка в окне обновления.
- Окно: release notes, «Скачать и установить» / «Позже», прогресс, ошибка,
  «Перезапустить и установить», ручная ссылка и SHA-256.
- «Позже» — 24 часа для той же версии.
- При ошибке сети/UAC/подписи остаётся ручная установка MSI с GitHub Release
  и SHA-256.

## 5. Ключи и секреты (владелец)

1. Сгенерировать ключ:
   `npx tauri signer generate -w <path>\google-ai-monitor.key`.
2. Записать публичный ключ (содержимое `.pub`) в
   `src-tauri/tauri.conf.json` → `plugins.updater.pubkey`.
3. Добавить в GitHub → Settings → Secrets:
   - `TAURI_SIGNING_PRIVATE_KEY` — содержимое приватного ключа (base64);
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — пароль ключа.
4. Хранить приватный ключ и пароль офлайн; не коммитить.
5. Проверить: `npm run check:updater:release`.

Без шагов 2–3 release-workflow падает на гейте, а production-обновления не
проверяются. QA использует отдельный тестовый ключ (overlay-конфиг, не для
релиза).

## 6. Rollout / canary

- `rollout` вычисляется по стабильному install-id
  (`%APPDATA%\Google-AI-Monitor\updater\install-id`); id случайный, не
  машинный идентификатор.
- Когорта = первые 8 hex install-id mod 100. При `rollout=5` обновление
  видят ~5 % установок; когорта не меняется между запусками.
- Стартовый процент задаёт переменная репозитория `UPDATER_ROLLOUT`;
  по умолчанию 5 % (пуш тега). Шаги: 5 % → 25 % → 100 %.
- Промоушен без пересборки: workflow `Rollout` (`workflow_dispatch`: `tag`,
  `rollout`, `disabled`) скачивает текущий `latest.json` и `SHA256SUMS.txt`,
  меняет только `rollout`/`disabled`/`pub_date` и перезаливает манифест.
  MSI, `.sig` и `SHA256SUMS.txt` не меняются — все волны ставят один и тот же
  бинарник.
- Пересборка через workflow `Release` (`workflow_dispatch`) нужна только для
  нового MSI; для смены процента её использовать не нужно.
- После замены `releases/latest/download/latest.json` может отдавать старый
  манифест ~3 минуты (CDN); URL конкретного тега обновляется сразу.
- Мониторинг: GitHub Release downloads, issues, логи
  `%APPDATA%\Google-AI-Monitor\updater\updater.log` (только версии/ошибки,
  без URL с параметрами и без пользовательских данных).

## 7. Откат и kill-switch

- Не перезаливать старую версию как «обновление»: no-downgrade её отклонит.
- Откат кода — новый patch-релиз с прежним поведением.
- Быстрый стоп: `rollout=0` или `disabled=true` в `latest.json`.
- Аварийный ручной путь: снять MSI с GitHub Release / установить вручную;
  SHA-256 в `SHA256SUMS.txt`.

## 8. Retention

- Теги и GitHub Releases не удаляются автоматически.
- Политика: хранить последние 10 stable-релизов и все beta; более старые
  ассеты можно удалить вручную после проверки.
- `latest.json` всегда указывает на актуальный стабильный релиз.

## 9. Ограничения free-mode (приняты)

- Нет Authenticode → «Неизвестный издатель»/SmartScreen.
- Нет платного хостинга/подписи; доступность зависит от GitHub Releases.
- Нет серверной телеметрии; canary оценивается по загрузкам/обращениям.
- Заявка в SignPath Foundation/OSSign может быть подана позже; при одобрении
  Authenticode добавляется в CI без смены архитектуры.

### QA с тестовым ключом

`src-tauri/tauri-qa.example.json` — шаблон QA-overlay (gitignored копия
`src-tauri/tauri.qa.conf.json`): QA productName/identifier/upgradeCode,
локальный HTTP endpoint и `dangerousInsecureTransportProtocol`. Вставьте
публичную часть тестового ключа и собирайте:

```powershell
npx tauri build --bundles msi --config src-tauri/tauri.qa.conf.json
```

Приватный тестовый ключ хранится вне репозитория. Этот overlay никогда не
используется release-workflow.

## 10. Формат установщика

Текущий target — **MSI** (как и прежняя поставка Pake): это сохраняет
`UpgradeCode`, per-machine `ALLUSERS=1` и существующий путь обновления.
NSIS не выбран, чтобы не смешивать два типа установщика в одном канале;
его можно добавить отдельным решением, но MSI остаётся основным.
