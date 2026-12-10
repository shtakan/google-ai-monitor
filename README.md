[English](README.md) | [Русский](README.ru.md)

# Google-AI-Monitor

**Google-AI-Monitor** is a desktop app built with Tauri 2.12.7 (Rust + WebView2)
for **Google Search AI Mode** (`google.com/search?udm=50`), with the
**AI Context Monitor** extension built in: the badge shows context usage, the
model and the limit, and settings open right on the page. Pake 3.x was the
previous shell and remains the behavior reference.

- **Extension repository:** [shtakan/ai-context-monitor](https://github.com/shtakan/ai-context-monitor)
- **Stack:** Tauri 2.12.7 (Rust, WebView2); Node.js builds the injected bundle and updater UI
- **Platform:** Windows (MSI installer, WebView2 Runtime)
- **Current version:** 1.2.12 - see [CHANGELOG.md](CHANGELOG.md)
- **Bundled extension:** 2.4.7 - AI Context Monitor, see [manifest.json](ai-context-monitor/manifest.json)

## Installation

1. Download the latest `Google-AI-Monitor_*.msi` and `SHA256SUMS.txt` from the
   [Releases page](https://github.com/shtakan/google-ai-monitor/releases).
2. Verify the MSI (optional but recommended):
   `Get-FileHash .\Google-AI-Monitor_*.msi -Algorithm SHA256` — the hash must match
   `SHA256SUMS.txt`.
3. Open the installed **Google-AI-Monitor**.
4. Sign in to Google if needed and open AI Mode:
   `https://www.google.com/search?udm=50`.
5. Ask a question. The context badge appears in the bottom-right corner.

> **Free-mode note.** The installer is not Authenticode-signed. Windows will show
> **"Unknown publisher"** / SmartScreen: choose **More info → Run anyway**. This is
> a known limitation of the free build, not a sign that the update is invalid.
> Updates are still minisign-signed and the signature is verified before install.

## Updates

> **One-time migration.** Auto-update starts with 1.2.6. If you are on 1.2.5
> (the Pake build), install `Google-AI-Monitor_1.2.6_x64_en-US.msi` manually once.
> The WebView2 profile, sign-in and settings are preserved. After that, updates
> are offered in-app.

- The app checks GitHub Releases over HTTPS 20 seconds after start (non-blocking)
  and offers an update window with release notes, **Download and install** and
  **Later**. Nothing is installed without explicit consent.
- Manual check: **⚙ Extension settings → ⟳ Application updates**, the
  `Ctrl+Alt+U` hotkey, or the check button in the update window.
- The MSI is installed in passive mode. Windows asks for UAC confirmation; if you
  cancel, the old version stays and you can relaunch it.
- If the network, signature, UAC or installer fails, use the
  **Download manually from GitHub Releases** link and verify SHA-256. The update
  window also shows the expected SHA-256.
- Release notes and channels: `docs/UPDATER.md`. Beta channel is opt-in via
  `%APPDATA%\Google-AI-Monitor\updater\channel` (`beta`), stable is the default.

## Extension settings

1. Click the round badge in the bottom-right corner.
2. In the panel that opens, click **⚙ Extension settings**.
3. The settings page appears (like the extension popup in Chrome):
   - statistics for the current conversation (site, model, tokens, limit, fill level, source);
   - model: "Auto-detect" or a forced selection;
   - context limit: "Auto" or a percentage of the auto threshold;
   - the "Show indicator" toggle;
   - other extension options.

To close: the **✕** button, the **Esc** key, or a click on the dimmed background.

Changes apply immediately, with no restart.

## Hotkeys

- **Ctrl+Alt+,** — open/close settings. Works even when the indicator is hidden.
- **Ctrl+Alt+H** — show/hide the indicator on the page.
- **Ctrl+Alt+U** — open the application update window (manual check).

## What is saved

Settings are stored in the WebView2 profile (`localStorage`) and survive an app restart.
The API key (BYOK) is stored in `sessionStorage` and is cleared when the app closes — this
is closer to the behavior of `chrome.storage.session` in Chrome.

## Build

Requirements: Node.js 20+, Rust stable, WebView2 Runtime.

```powershell
cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app

# 1. Injected extension bundle
node .\build-pake-bundle.js
node --check .\ai-context-monitor\pake-bundle.google.js
node .\scripts\check-version-sync.mjs

# 2. App + MSI (Tauri 2 shell)
npm run tauri:build
```

The result is `src-tauri\target\release\bundle\msi\Google-AI-Monitor_<version>_x64_en-US.msi`.
For updater artifacts set `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` before the build (never commit the key).
The Pake build command is kept only in `PROJECT_HANDOFF.md` as historical
reference; the Pake CLI is no longer required.

Pake wraps every `--inject` JS file in `window.addEventListener('DOMContentLoaded', ...)`,
so the bundle cannot run at `document_start` like the Chrome extension does. Google requests
the thread history (`GET /async/folwr`) before `DOMContentLoaded`; without it the badge counts
only the DOM text and shows a lower percentage. The bundle compensates for this: it reads the
already-requested `/async/folwr` URL from Resource Timing and replays it through the patched
`fetch`, which restores the full network history. The bundle is also gated to the top frame,
like the Chrome extension's `allFrames: false`.

Before testing a new build, **uninstall the previous app version**: a running process keeps
the old bundle, and Windows may reuse the old window/icon.

## Updating the extension from `ai-context-monitor-clean`

`ai-context-monitor/` is not a place for manual edits: it is a copy of the built `dist`
from the source repository. The full update cycle:

1. Build the extension in the source repo:

   ```powershell
   cd C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean
   node build.mjs
   ```

2. Copy **everything** from `dist` into `ai-context-monitor` (overwriting):

   ```powershell
   $src = 'C:\Users\oleg\Desktop\Prompts\ai-context-monitor-clean\dist'
   $dst = 'C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app\ai-context-monitor'
   Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
   ```

3. Go to the app folder and check versions:

   ```powershell
   cd C:\Users\oleg\Desktop\~AI~\google-ai-desktop-app
   (Get-Content .\ai-context-monitor\manifest.json -Raw | ConvertFrom-Json).version
   Select-String -Path .\ai-context-monitor\polyfill.js -Pattern "version: '"
   node .\scripts\check-version-sync.mjs
   ```

   The version in `manifest.json` must match the source `package.json`, and the version in
   `chrome.runtime.getManifest()` inside `polyfill.js` must match `manifest.json`.
   `polyfill.js` is not part of `dist`, so copying does not update it — edit it manually.
   If the extension version changes, update the versions in `README.md`, `README.ru.md`
   and `ai-context-monitor/docs/index.html`; `check-version-sync.mjs` verifies them.

4. Check the Google module list. `build-pake-bundle.js` must keep this order:

   ```text
   utils/debug.js
   utils/google-search-folwr-parser.js
   utils/intercept-common.js
   core/google-search-intercept.js
   ```

   If `dist` contains a new `core/google-*.js`, add it to `MAIN_WORLD_FILES` before
   `core/google-search-intercept.js`. The builder fails when any `core/google-*.js`
   is missing from the list.

5. Build and check the bundle:

   ```powershell
   node .\build-pake-bundle.js
   node --check .\ai-context-monitor\pake-bundle.google.js
   ```

6. Rebuild the MSI (see "Build"), uninstall the old version, install the new MSI and
   launch it again.

Quick check after launch (CDP/DevTools): `chrome.runtime.getManifest().version` matches
`manifest.json`, the console shows `[ai-cm-google-search]`, and the badge counts tokens.

## Icon

The app icon is `icons/img.png`. Replace it with your own square PNG, preferably 1024×1024
with a transparent background. Pake converts PNG to `.ico` automatically. The previous icons
are kept in `icons/archive/`.

## Limitations

- The MSI is not Authenticode-signed: Windows shows "Unknown publisher" /
  SmartScreen. This is the accepted free-mode limitation; minisign verification
  still protects the update payload.
- Google AI Mode is not available in every country/account; WebView2 may show consent,
  captcha or a `/sorry/` page. This is a Google limitation, not an extension bug.
- Export and diagnostics use `chrome.tabs.sendMessage`; in Pake they work through
  `polyfill.js` and the `chrome.runtime.onMessage` handler in `content.js`.
- The settings page is a `srcdoc` iframe with an inline version of `options.html` +
  `options.css` + `options.js` + `polyfill.js`. Google serves a CSP with `strict-dynamic`
  and a nonce, so the iframe's inline scripts receive the parent page's nonce; without it
  the browser blocks `options.js` and the panel shows empty statistics. External links
  open in the default browser.
- Google Search is a SPA: after switching AI threads, the badge may update with a delay
  of one interception cycle.
- Export saves the file to the system Downloads folder; WebView2 also shows the standard
  Edge downloads window. This is Pake/WebView2 behavior, not an extension bug.
- The app does not bypass Google restrictions or automate requests: it opens a normal web
  page in the embedded WebView2.

## Files

- `build-pake-bundle.js` — builds the Google bundle, inlines settings and the panel button.
- `ai-context-monitor/pake-bundle.google.js` — generated injectable bundle.
- `ai-context-monitor/polyfill.js` — `chrome.*` shim for WebView2.
- `ai-context-monitor/options/options.html`, `options.css` — settings page.
- `ai-context-monitor/options.js` — settings logic.
- `icons/img.png` — source app icon.
- `src-tauri/` — the Rust/Tauri shell: main window, WebView2 downloads, popups, single instance, updater.
- `updater-ui/` — the local, capability-scoped update window.
- `docs/UPDATER.md` — update contract, keys, canary, rollback, kill-switch.
- `docs/decisions/free-mode-updater.md` — architecture decision and Pake parity checklist.
- `scripts/check-version-sync.mjs` — version consistency check.
- `PROJECT_HANDOFF.md` — architecture and project status.

## Debugging

Add `--debug` to the Pake command and launch the exe with CDP:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222 --remote-allow-origins=*'
```

Check in the page console:

```js
chrome.runtime.getManifest().version
typeof window.parseGoogleFolwrOpen
window.__aiCmGoogleSearchInterceptInstalled
```
