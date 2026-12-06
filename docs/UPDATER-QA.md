# Updater QA matrix — Google-AI-Monitor

Дата: 2026-12-04. Архитектура и updater-код те же, что в пилоте
DeepSeek-Monitor; ниже — что проверено отдельно для Google и что унаследовано.
Production-проверка опубликованной 1.2.6 — 2026-12-06 (см. ниже).

| # | Сценарий | Как проверено | Результат |
|---|---|---|---|
| 1 | Rust shell compile | `cargo check` (Windows x64) | PASS |
| 2 | Tool tests | `npm test` (manifest/contract) | PASS 5/5 |
| 3 | Version sync | `npm run check:version` | PASS (13 points, app 1.2.5 / ext 2.4.5) |
| 4 | Updater config gate | `npm run check:updater` | PASS: MSI, passive, HTTPS, `UpgradeCode={1C20C118-…}` |
| 5 | Google bundle | `node build-pake-bundle.js`, `node --check` | PASS, 0.63 МБ |
| 6 | Top-frame gate / nonce | статическая проверка builder | PASS (не менялось) |
| 7 | folwr recovery | статическая проверка builder | PASS (секция после intercept) |
| 8 | Update check/download/minisign | QA endpoint + test key; 1.2.5 → 1.2.6 | PASS: `available` → `ready`, minisign verified |
| 9 | Tampered signature / SHA mismatch | унаследовано от пилота | PASS by design; повторить live |
| 10 | Downgrade / rollout / kill-switch | унаследовано от пилота | PASS by design; повторить live |
| 11 | Remote ACL | CDP на `www.google.com` | PASS: `Command updater_state not allowed by ACL` |
| 12 | Downloads / profile | blob download + copied profile | PASS: файл в Downloads (18 B); профиль/логин живые |
| 13 | UAC cancel | интерактивный UAC | MANUAL: updater запускает `msiexec` и закрывает процесс; при отмене UAC остаётся 1.2.6, приложение открывается вручную |
| 14 | Windows 10/11 x64 | текущая машина — Windows 11 x64 | Win11 PASS (владелец, 1.2.6); Win10 TODO |
| 15 | Published MSI properties (1.2.6) | `WindowsInstaller.Installer` query по GitHub-ассету | PASS: `ProductName=Google-AI-Monitor`, `ProductVersion=1.2.6`, `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`, publisher `shtakan` |
| 16 | Published MSI integrity | download + SHA-256 + `SHA256SUMS.txt` | PASS: 2 822 144 B, `19c7f29c…b45a2`, строка sums совпала |
| 17 | Published minisign signature | production pubkey из `tauri.conf.json` | PASS: key id `1368c10a…`, signed `version:1.2.6`, file + trusted comment OK |
| 18 | `latest.json` chain | `releases/latest/download/latest.json` vs assets | PASS: 1.2.6, stable, rollout 5; `signature` = `.sig`, `sha256`/`size` совпали |
| 19 | Owner install 1.2.6 | поверх Pake 1.2.5 | PASS: AI Mode, вход, настройки, бейдж 14.8 %, `Ctrl+Alt+U` → «последняя версия» |

## Production release verification (2026-12-06)

- Published: `v1.2.6`; assets MSI + `.sig` + `latest.json` + `SHA256SUMS.txt`;
  `releases/latest/download/latest.json` отдаёт 1.2.6.
- MSI SHA-256 `19c7f29cb997e6c90ba9811342a78829aef57bc313feef9abb3c5b5c298b45a2`
  (2 822 144 B); minisign проверен production-ключом из `tauri.conf.json`
  (`ED`, BLAKE2b-512; trusted comment `version:1.2.6`); MSI properties:
  `ProductVersion=1.2.6`, `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`.
- На машине владельца установлена 1.2.6; `%APPDATA%\Google-AI-Monitor\updater`
  содержит только `updater.log` — `install-id` ещё не создан (обновление
  ни разу не было доступно). Первая проверка после 1.2.7 создаст install-id
  и вычислит cohort; для гарантированного теста нужен rollout 100.
- UAC при ручной установке 1.2.6 на машине владельца не появился (вероятно,
  elevated shell или политика UAC); UAC-cancel остаётся ручной проверкой.
- UAC-cancel: updater запускает `msiexec` и завершает процесс до появления
  UAC. При отмене UAC остаётся 1.2.6, автозапуск не происходит — приложение
  нужно открыть вручную.

## Следующий шаг (production E2E)

1. Выпустить 1.2.7 через release-flow; для гарантированного теста — rollout 100.
2. На 1.2.6: `Ctrl+Alt+U` → «Доступно обновление 1.2.7» → «Скачать и установить»
   → «Перезапустить и установить» → UAC → passive MSI → приложение 1.2.7.
3. Проверить Google AI Mode, вход, настройки, бейдж; затем вернуть rollout 5.
4. Закрыть ручную матрицу: UAC-cancel на non-elevated машине, Windows 10 x64,
   диск полон, обрыв загрузки, AV/SmartScreen.
