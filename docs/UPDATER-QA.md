# Updater QA matrix — Google-AI-Monitor

Дата: 2026-12-04. Архитектура и updater-код те же, что в пилоте
DeepSeek-Monitor; ниже — что проверено отдельно для Google и что унаследовано.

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
| 13 | UAC cancel | интерактивный UAC | MANUAL |
| 14 | Windows 10/11 x64 | текущая машина — Windows 11 x64 | Win11 TODO live; Win10 TODO |

## Что осталось до production

1. Production minisign key + `pubkey` + GitHub secrets.
2. `npm run check:updater:release`.
3. Live-прогон check/download на тестовом endpoint и полный UAC-сценарий.
4. Проверить downloads/popups/логин на `google.com/search?udm=50` (CSP nonce,
   folwr recovery) после перехода на `document_start`.
5. Выпустить 1.3.0 (или следующий patch) через release-flow; canary 5 %.
