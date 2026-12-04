//! Native WebView2 downloads, matching the Pake shell:
//! send the file to the user's Downloads folder, keep WebView2's own download
//! UI visible, and never overwrite an existing file.

use std::path::{Path, PathBuf};

use tauri::{Manager, WebviewWindow};
use webview2_com::{
    take_pwstr, DownloadStartingEventHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2_4,
};
use windows_core::{Interface, HSTRING, PWSTR};

pub fn install(window: &WebviewWindow) {
    let owner = window.clone();
    let attached = window.with_webview(move |webview| {
        let result = unsafe {
            (|| -> windows_core::Result<()> {
                let core = webview.controller().CoreWebView2()?;
                let downloads = core.cast::<ICoreWebView2_4>()?;
                let target_window = owner.clone();
                let mut token = 0;
                downloads.add_DownloadStarting(
                    &DownloadStartingEventHandler::create(Box::new(move |_, args| {
                        let Some(args) = args else { return Ok(()) };
                        // Fail closed: never fall back to WebView2's default
                        // location or to overwriting an existing file.
                        args.SetCancel(true)?;
                        let destination = (|| -> Result<PathBuf, String> {
                            let mut path = PWSTR::null();
                            args.ResultFilePath(&mut path).map_err(|e| e.to_string())?;
                            let suggested = PathBuf::from(take_pwstr(path));
                            let filename = suggested
                                .file_name()
                                .and_then(|name| name.to_str())
                                .filter(|name| !name.trim().is_empty())
                                .unwrap_or("download");
                            let directory = target_window
                                .app_handle()
                                .path()
                                .download_dir()
                                .map_err(|e| e.to_string())?;
                            Ok(unique_path(&directory.join(sanitize_filename(filename))))
                        })();
                        match destination {
                            Ok(path) => {
                                args.SetResultFilePath(&HSTRING::from(path.as_os_str()))?;
                                // Keep the browser UI; the download is visible
                                // in the same way as in a normal browser.
                                args.SetHandled(false)?;
                                args.SetCancel(false)?;
                            }
                            Err(error) => {
                                args.SetCancel(true)?;
                                eprintln!("[download] could not resolve destination: {error}");
                            }
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
                Ok(())
            })()
        };
        if let Err(error) = result {
            eprintln!("[download] WebView2 download handler failed: {error}");
        }
    });
    if let Err(error) = attached {
        eprintln!("[download] could not attach to WebView2: {error}");
    }
}

fn sanitize_filename(name: &str) -> String {
    let mut cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if (c as u32) < 0x20 => '_',
            c => c,
        })
        .collect();
    cleaned = cleaned.trim_matches(['.', ' ']).to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        cleaned = "download".to_string();
    }
    cleaned
}

fn unique_path(path: &Path) -> PathBuf {
    if !path.exists() {
        return path.to_path_buf();
    }
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("download");
    let extension = path.extension().and_then(|value| value.to_str());
    for index in 1..10_000 {
        let candidate = match extension {
            Some(extension) if !extension.is_empty() => {
                parent.join(format!("{stem} ({index}).{extension}"))
            }
            _ => parent.join(format!("{stem} ({index})")),
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    path.to_path_buf()
}

#[cfg(test)]
mod tests {
    use super::sanitize_filename;

    #[test]
    fn strips_path_and_reserved_characters() {
        assert_eq!(sanitize_filename("a:b?c*.txt"), "a_b_c_.txt");
        assert_eq!(sanitize_filename(".."), "download");
        assert_eq!(sanitize_filename("  report.md  "), "report.md");
    }
}
