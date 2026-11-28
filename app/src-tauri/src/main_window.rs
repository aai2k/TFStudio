//! How the app's windows first appear: in the colour of the theme, and the main window not
//! before the page has drawn.
//!
//! A window made visible shows an empty frame while its page loads, white or black by the
//! platform's choice, which is ugly with a dark theme. The main window is therefore made hidden
//! and shown when the page reports that it has drawn ([`host_window_ready`]), or after
//! [`REVEAL_FALLBACK`] if it never does, so the app can never stay hidden: a page that fails to
//! load still gets its window. Every window, the torn-off tools and the drag preview included,
//! paints the theme's background in the part the page does not cover, which is the edge a resize
//! exposes.

use crate::host::portable::Places;
use crate::host::window_style::{parse_hex_color, read_window_background};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::window::Color;
use tauri::{AppHandle, Manager, State, Url, WebviewWindow};

/// How long the main window stays hidden at most.
pub const REVEAL_FALLBACK: Duration = Duration::from_secs(5);

/// App commands that start local programs require the main app page.
pub(crate) fn is_main_app_page(window: &WebviewWindow) -> bool {
    if window.label() != crate::float_windows::MAIN_LABEL {
        return false;
    }
    let development_url = if tauri::is_dev() {
        window.config().build.dev_url.as_ref()
    } else {
        None
    };
    window
        .url()
        .is_ok_and(|url| is_app_origin(&url, development_url))
}

fn is_app_origin(url: &Url, development_url: Option<&Url>) -> bool {
    let packaged = matches!(
        (url.scheme(), url.host_str(), url.port()),
        ("tauri", Some("localhost"), None) | ("http" | "https", Some("tauri.localhost"), None)
    );
    packaged || development_url.is_some_and(|dev| url.origin() == dev.origin())
}

/// The background of the theme now in use, opaque, as the settings last said it.
pub fn background(app: &AppHandle) -> Color {
    let [r, g, b] = read_window_background(&app.state::<Places>().settings_path());
    Color(r, g, b, 255)
}

/// Whether the main window has been shown.
#[derive(Default)]
pub struct Reveal {
    shown: AtomicBool,
}

impl Reveal {
    /// True the first time it is asked and false after, whoever asks: the page and the timer both
    /// do, and the window is shown once.
    fn first(&self) -> bool {
        !self.shown.swap(true, Ordering::SeqCst)
    }

    /// Shows the main window, if it has not been shown yet.
    pub fn show(&self, app: &AppHandle) {
        if !self.first() {
            return;
        }
        if let Some(window) = app.get_webview_window(crate::float_windows::MAIN_LABEL) {
            // Center using the final window size, including its native resize frame.
            let _ = window.center();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

/// Shows the main window after [`REVEAL_FALLBACK`] if nothing has by then.
pub fn reveal_after_fallback(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_FALLBACK);
        app.state::<Reveal>().show(&app);
    });
}

/// The page has drawn its first frame: the main window is shown.
#[tauri::command]
pub fn host_window_ready(app: AppHandle, reveal: State<'_, Reveal>) {
    reveal.show(&app);
}

/// The theme changed: every window, the web view behind its page included, takes `color`
/// (`#rrggbb`), so a window opened or resized later paints the new theme and not the old one.
/// Anything else is ignored.
#[tauri::command]
pub fn host_set_window_background(app: AppHandle, color: String) {
    let Some([r, g, b]) = parse_hex_color(&color) else {
        return;
    };
    for window in app.webview_windows().values() {
        let _ = window.set_background_color(Some(Color(r, g, b, 255)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_is_shown_once_whoever_asks_first() {
        let reveal = Reveal::default();
        assert!(reveal.first(), "the first to ask shows it");
        assert!(!reveal.first(), "the second finds it shown");
        assert!(!reveal.first());
    }

    #[test]
    fn packaged_and_development_origins_are_exact() {
        let dev = Url::parse("http://localhost:1420").unwrap();
        let allowed = |url, dev| is_app_origin(&Url::parse(url).unwrap(), dev);
        assert!(allowed("tauri://localhost/index.html", None));
        assert!(allowed("http://tauri.localhost/index.html", None));
        assert!(allowed("http://localhost:1420/index.html", Some(&dev)));
        assert!(!allowed("http://localhost:1420/index.html", None));
        assert!(!allowed("http://localhost:1421/index.html", Some(&dev)));
        assert!(!allowed("http://tauri.localhost:8443/", Some(&dev)));
        assert!(!allowed("http://tauri.localhost.example.org/", Some(&dev)));
    }
}
