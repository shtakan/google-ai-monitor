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
| 13 | UAC cancel | интерактивный UAC | MANUAL: updater запускает `msiexec` и закрывает процесс; при отмене UAC остаётся текущая версия, приложение открывается вручную |
| 14 | Windows 10 x64 | текущая машина (Windows 10 Pro 19045) | PASS: 1.2.6 → 1.2.7 → 1.2.8 |
| 15 | Published MSI properties (1.2.6) | `WindowsInstaller.Installer` query по GitHub-ассету | PASS: `ProductName=Google-AI-Monitor`, `ProductVersion=1.2.6`, `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`, publisher `shtakan` |
| 16 | Published MSI integrity | download + SHA-256 + `SHA256SUMS.txt` | PASS: 2 822 144 B, `19c7f29c…b45a2`, строка sums совпала |
| 17 | Published minisign signature | production pubkey из `tauri.conf.json` | PASS: key id `1368c10a…`, signed `version:1.2.6`, file + trusted comment OK |
| 18 | `latest.json` chain | `releases/latest/download/latest.json` vs assets | PASS: 1.2.6, stable, rollout 5; `signature` = `.sig`, `sha256`/`size` совпали |
| 19 | Owner install 1.2.6 | поверх Pake 1.2.5 | PASS: AI Mode, вход, настройки, бейдж 14.8 %, `Ctrl+Alt+U` → «последняя версия» |
| 20 | Production E2E 1.2.6 → 1.2.7 | startup check / `Ctrl+Alt+U`, rollout 100 | PASS: `available` → `update downloaded and signature verified` → passive MSI → UAC → автозапуск 1.2.7 |
| 21 | Profile preservation after E2E | AI Mode/вход/настройки/бейдж | PASS: профиль `%APPDATA%\Google-AI-Monitor` не пересоздавался |
| 22 | Zombie main window | закрыть главное окно, затем запустить exe | FAIL в 1.2.7 (скрытое updater-окно держит процесс); PASS в 1.2.8: закрытие завершает процесс, повторный запуск открывает окно (коммит `8196871`) |
| 23 | Production E2E 1.2.7 → 1.2.8 | startup check, rollout 100 | PASS: `available` → `update downloaded and signature verified` → passive MSI → UAC → автозапуск 1.2.8 |
| 24 | Windows 11 x64 | нет машины | TODO |
| 25 | Release 1.2.9 + bundled 2.4.6 | `check:version`, MSI/minisign/SHA, canary | PASS: 1.2.9, extension 2.4.6, rollout 5 → 25 → 100; E2E не повторялся (только bundled extension) |

## Production release verification (2026-12-06)

- Published: `v1.2.6`, `v1.2.7`, `v1.2.8`; assets MSI + `.sig` +
  `latest.json` + `SHA256SUMS.txt`.
- 1.2.8: MSI SHA-256
  `128db709a2dcdb7c4737a579fca8b1f5e0118d95c7835d7f7dcbfe5016c289df`
  (2 822 144 B); minisign проверен production-ключом из `tauri.conf.json`
  (`ED`, BLAKE2b-512; trusted comment `version:1.2.8`); MSI properties:
  `ProductVersion=1.2.8`, `UpgradeCode={1C20C118-…}`, `ALLUSERS=1`.
- 1.2.9: MSI SHA-256
  `9acdb88d0cda0ee45ff5b198de0f1264be97b53e1cb1133f52d26f8cb69f8ef1`
  (2 822 144 B); bundled extension 2.4.6; minisign `version:1.2.9`;
  rollout 5 → 25 → 100; E2E не повторялся.
- Canary 1.2.8: 5 % → 25 % → 100 %. `install-id` cohort 95: на 5 % и 25 %
  обновление было `paused`, на 100 % установилось. Repository variable
  `UPDATER_ROLLOUT` остаётся 5 для следующего релиза.
- E2E 1.2.7 → 1.2.8: стартовая проверка → «Доступно обновление» → download
  (`update downloaded and signature verified`) → «Перезапустить и
  установить» → passive MSI → UAC → автозапуск 1.2.8. AI Mode, вход,
  настройки и бейдж сохранились.
- Zombie-фикс проверен: закрытие главного окна завершает процесс,
  повторный запуск открывает окно. Google PASS.
- UAC на машине владельца не появился (Windows 10 Pro 19045, non-elevated
  shell; вероятно, политика UAC/auto-elevate). UAC-cancel остаётся ручной
  проверкой на чистой VM/другом профиле.
- После замены `latest.json` asset `releases/latest/download` отдавал
  старый манифест ~3 минуты (CDN); tag-specific URL обновлялся сразу.

## Следующий шаг

1. Закрыть ручную матрицу: UAC-cancel на чистой non-elevated VM, Windows 11
   x64, диск полон, обрыв загрузки, AV/SmartScreen. Windows 10 x64 — PASS
   на текущей машине.
2. Следующий релиз: canary 5 % → 25 → 100 (переменная уже 5).
3. AMO/Chrome Web Store 2.4.6 — отправить; desktop 1.2.9 уже везёт 2.4.6.
