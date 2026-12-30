//! The preview that follows the cursor while a docked tool is being dragged.
//!
//! It has to be a window of its own. Drawn as an element in the main window, the preview is
//! confined to that window's viewport and is cut off at the frame edge, which is exactly where it
//! matters: the user is aiming at the desktop or at a second monitor, and the thing they are
//! aiming with disappears at the border they are trying to cross.
//!
//! One window serves every drag. It is built when the app starts ([`prepare`]) and hidden between
//! drags, because building a window takes long enough to be seen at the start of a gesture, and
//! because a web view made while a tool is being torn off stops the app (see [`prepare`]). It
//! never takes focus and never takes the mouse, so the drag stays with the window that started it.

use crate::host::window_style::parse_hex_color;
use serde_json::Value;
use std::sync::Mutex;
use tauri::window::Color;
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::SET_WINDOW_POS_FLAGS;

#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(windows)]
mod thumbnail;

/// The label of the preview window.
pub const GHOST_LABEL: &str = "ghost";
/// Where the cursor holds the preview, from its top-left corner: the offset a torn-off window
/// opens at, so the window lands where the preview was and does not jump on drop.
const HELD_X: f64 = 38.0;
const HELD_Y: f64 = 12.0;
/// The preview's size limits, in logical pixels: those of the drag preview in the page.
const MIN_W: f64 = 200.0;
const MAX_W: f64 = 340.0;
const MIN_H: f64 = 130.0;
const MAX_H: f64 = 250.0;
/// The height of the strip with the tool's name, border included, in CSS pixels.
const STRIP_HEIGHT: f64 = 25.0;
/// The preview's bounds in logical desktop pixels and whether it covers docking controls.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Placement {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    over_pane: bool,
}

/// The shared preview belongs to the most recent drag.
#[derive(Default)]
pub struct DragGhost(Mutex<DragState>);

#[derive(Default)]
struct DragState {
    placement: Option<Placement>,
    generation: u64,
    #[cfg(windows)]
    thumbnail: Option<thumbnail::Thumbnail>,
}

/// A colour from the renderer's theme, which is written into a stylesheet: anything that is not
/// a plain hex colour is dropped for `fallback` and never written into the document.
fn safe_color<'a>(value: Option<&'a str>, fallback: &'a str) -> &'a str {
    let Some(text) = value.map(str::trim) else {
        return fallback;
    };
    let digits = text.strip_prefix('#').unwrap_or("");
    let hex = digits.chars().all(|c| c.is_ascii_hexdigit());
    if hex && matches!(digits.len(), 3 | 6 | 8) {
        text
    } else {
        fallback
    }
}

fn escape_html(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            other => out.push(other),
        }
    }
    out
}

/// `Math.round(Number(value))` clamped to `min..=max`, or `fallback` where the value is no number.
fn clamp_size(value: Option<&Value>, min: f64, max: f64, fallback: f64) -> f64 {
    let number = match value {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    };
    match number.filter(|n| n.is_finite()) {
        Some(n) => (n + 0.5).floor().clamp(min, max),
        None => fallback,
    }
}

fn text<'a>(opts: &'a Value, name: &str) -> Option<&'a str> {
    opts.get(name).and_then(Value::as_str)
}

fn document_for(opts: &Value) -> String {
    let panel = safe_color(text(opts, "panel"), "#252526");
    let bg = safe_color(text(opts, "bg"), "#1e1e1e");
    let border = safe_color(text(opts, "border"), "#3a3a3a");
    let accent = safe_color(text(opts, "accent"), "#0a84ff");
    let ink = safe_color(text(opts, "text"), "#cccccc");
    let dim = safe_color(text(opts, "textDim"), "#9a9a9a");
    let title = escape_html(text(opts, "title").unwrap_or(""));
    format!(
        "<!doctype html><meta charset=\"utf-8\"><style>\n\
html,body{{margin:0;height:100%;overflow:hidden;cursor:default;\n  \
font-family:system-ui,-apple-system,\"Segoe UI\",sans-serif;-webkit-user-select:none}}\n\
body{{box-sizing:border-box;background:{panel};border:1px solid {accent};\n  \
display:flex;flex-direction:column}}\n\
.strip{{display:flex;align-items:center;height:24px;padding:0 8px;background:{bg};\n  \
border-bottom:1px solid {border};color:{ink};font-size:11px}}\n\
.name{{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}\n\
.buttons{{color:{dim};font-size:10px;letter-spacing:2px}}\n\
</style><div class=\"strip\"><span class=\"name\">{title}</span>\n\
<span class=\"buttons\">&#8211; &#9633; &#215;</span></div>"
    )
}

impl DragGhost {
    /// Where the preview goes for a cursor at (`x`, `y`) with a preview of `width` by `height`.
    fn placement(x: f64, y: f64, width: f64, height: f64, over_pane: bool) -> Placement {
        Placement {
            x: x - HELD_X,
            y: y - HELD_Y,
            width,
            height,
            over_pane,
        }
    }

    // A quick Escape can reach the host before show. Retain the cancelled ID so
    // delayed commands cannot bring it back or affect the next drag.
    fn request(&self, drag: u64, placement: Option<Placement>) -> bool {
        let mut state = self.0.lock().expect("preview place");
        if drag < state.generation || (drag == state.generation && placement.is_some()) {
            return false;
        }
        state.generation = drag;
        state.placement = placement;
        #[cfg(windows)]
        {
            state.thumbnail = None;
        }
        true
    }
}

impl DragState {
    fn current(&self, drag: u64) -> Option<Placement> {
        self.placement.filter(|_| self.generation == drag)
    }
}

fn place(window: &WebviewWindow, rect: Placement) {
    #[cfg(not(target_os = "linux"))]
    let _ = window.set_size(LogicalSize::new(rect.width, rect.height));
    let _ = window.set_position(LogicalPosition::new(rect.x, rect.y));
}

#[cfg(windows)]
fn visibility_flags(visible: bool) -> SET_WINDOW_POS_FLAGS {
    use windows::Win32::UI::WindowsAndMessaging::{
        SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
    };

    let action = if visible {
        SWP_SHOWWINDOW
    } else {
        SWP_HIDEWINDOW
    };
    action | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER
}

// Match the detached tool in styles.css and keep the preview opaque on the desktop.
fn preview_opacity(over_pane: bool) -> f64 {
    if over_pane { 0.4 } else { 1.0 }
}

#[cfg(windows)]
fn set_opacity(hwnd: windows::Win32::Foundation::HWND, over_pane: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{LWA_ALPHA, SetLayeredWindowAttributes};

    let alpha = (preview_opacity(over_pane) * 255.0) as u8;
    // SAFETY: the preview owns the handle for the duration of this UI-thread call.
    let _ = unsafe { SetLayeredWindowAttributes(hwnd, Default::default(), alpha, LWA_ALPHA) };
}

// Tao's focused(false) only applies at creation. Its later SW_SHOW activates the preview
// and the source cancels the drag on blur. Use the same native path to hide it again.
#[cfg(windows)]
fn set_visibility(window: &WebviewWindow, placement: Option<Placement>) {
    use windows::Win32::UI::WindowsAndMessaging::SetWindowPos;

    let Ok(hwnd) = window.hwnd() else { return };
    if let Some(rect) = placement {
        set_opacity(hwnd, rect.over_pane);
    }
    let flags = visibility_flags(placement.is_some());
    // SAFETY: the preview owns this handle on the current thread.
    let _ = unsafe { SetWindowPos(hwnd, None, 0, 0, 0, 0, flags) };
}

// Fading only the page leaves WKWebView's window background over the targets.
#[cfg(target_os = "macos")]
pub(crate) fn set_preview_opacity(window: &WebviewWindow, over_pane: bool) {
    let _ = window.with_webview(move |view| {
        // SAFETY: Tauri lends the NSWindow on the AppKit thread during this callback.
        if let Some(native) = unsafe { view.ns_window().cast::<objc2_app_kit::NSWindow>().as_ref() }
        {
            native.setAlphaValue(preview_opacity(over_pane));
        }
    });
}

// X11 uses a native preview only when dragging a tab. Wayland draws it in the page.
#[cfg(target_os = "linux")]
fn set_preview_opacity(window: &WebviewWindow, over_pane: bool) {
    use gtk::prelude::WidgetExt;

    let windows = window.state::<crate::float_windows::FloatWindows>();
    if !windows.transparent_tools {
        return;
    }
    let ghost = window.clone();
    let _ = window.run_on_main_thread(move || {
        if let Ok(widget) = ghost.gtk_window() {
            widget.set_opacity(preview_opacity(over_pane));
        }
    });
}

#[cfg(not(windows))]
fn set_visibility(window: &WebviewWindow, placement: Option<Placement>) {
    if let Some(rect) = placement {
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        set_preview_opacity(window, rect.over_pane);
        let _ = window.show();
    } else {
        let _ = window.hide();
    }
}

/// The hidden preview window.
fn build(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(
        app,
        GHOST_LABEL,
        WebviewUrl::External("about:blank".parse().expect("a url")),
    )
    .decorations(false)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .skip_taskbar(true)
    .shadow(false)
    // The drag belongs to the window it started in. A focusable preview would take the mouse
    // capture with it and end the gesture.
    .focusable(false)
    .focused(false)
    .always_on_top(true)
    .visible(false)
    .background_color(crate::main_window::background(app))
    .build()?;
    make_click_through(&window)?;
    #[cfg(target_os = "macos")]
    macos::prepare(&window)?;
    // Wry queues scripts until the first navigation. Tauri skips about:blank.
    #[cfg(target_os = "linux")]
    window.with_webview(|webview| {
        use webkit2gtk::WebViewExt;
        webview.inner().load_html("<!doctype html>", None);
    })?;
    #[cfg(windows)]
    {
        let app = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::ScaleFactorChanged { scale_factor, .. } = event {
                let ghost = app.state::<DragGhost>();
                let state = ghost.0.lock().expect("preview place");
                if let Some(rect) = state.placement
                    && let Some(thumbnail) = &state.thumbnail
                {
                    thumbnail.rescale(rect, *scale_factor);
                }
            }
        });
    }
    Ok(window)
}

#[cfg(target_os = "linux")]
fn make_click_through(window: &WebviewWindow) -> tauri::Result<()> {
    use gtk::prelude::WidgetExt;

    // GTK keeps the input shape until it creates the native window. Tao's cursor-ignore
    // request assumes the native window already exists, which is not true while hidden.
    let ghost = window.clone();
    window.run_on_main_thread(move || {
        if let Ok(widget) = ghost.gtk_window() {
            widget.input_shape_combine_region(Some(&gtk::cairo::Region::create()));
        }
    })
}

#[cfg(not(target_os = "linux"))]
fn make_click_through(window: &WebviewWindow) -> tauri::Result<()> {
    window.set_ignore_cursor_events(true)
}

/// Makes the preview's window now, hidden, so that no drag has to.
///
/// The runtime makes a web view on the main thread with its table of web contexts locked, and the
/// thread pumps messages while the web view waits for its page. A `window.open` that arrives in
/// that time is answered on the same thread by making a second web view, which waits for the lock
/// the first one holds, and the app stops answering. The drop of the first tear-off of a session
/// did that when the first drag was still building its preview.
pub fn prepare(app: &AppHandle) {
    if app.get_webview_window(GHOST_LABEL).is_none() {
        let _ = build(app);
    }
}

// Keep presentation, movement and dismissal together on the UI thread. Only the
// window prepared at startup is safe to use during a tear-off (see prepare).
fn with_preview(app: AppHandle, action: impl FnOnce(&WebviewWindow, &DragGhost) + Send + 'static) {
    if let Some(window) = app.get_webview_window(GHOST_LABEL) {
        let _ = app.run_on_main_thread(move || action(&window, &window.state::<DragGhost>()));
    }
}

fn preview_size(opts: &Value) -> (f64, f64) {
    let width = clamp_size(opts.get("width"), MIN_W, MAX_W, 240.0);
    let height = clamp_size(opts.get("height"), MIN_H, MAX_H, 170.0);
    (width, height)
}

#[tauri::command]
pub fn host_drag_ghost_show(app: AppHandle, drag: u64, opts: Value) {
    let (width, height) = preview_size(&opts);
    let x = clamp_size(opts.get("x"), -1e6, 1e6, 0.0);
    let y = clamp_size(opts.get("y"), -1e6, 1e6, 0.0);
    let rect = DragGhost::placement(x, y, width, height, false);
    let page = serde_json::to_string(&document_for(&opts)).expect("preview HTML");
    let script = format!("document.open();document.write({page});document.close();");
    let [r, g, b] =
        parse_hex_color(safe_color(text(&opts, "panel"), "#252526")).unwrap_or([0x25, 0x25, 0x26]);
    with_preview(app, move |window, ghost| {
        if !ghost.request(drag, Some(rect)) || window.eval(script).is_err() {
            return;
        }
        #[cfg(target_os = "linux")]
        let _ = crate::float_windows::size_fixed_window(window, LogicalSize::new(width, height));
        place(window, rect);
        let _ = window.set_background_color(Some(Color(r, g, b, 255)));
        #[cfg(target_os = "macos")]
        macos::start(window, drag, opts.get("pane"), rect);
        #[cfg(target_os = "linux")]
        linux::start(window, drag, &opts);
        #[cfg(windows)]
        let thumbnail = opts
            .get("pane")
            .and_then(|pane| thumbnail::Thumbnail::new(window, pane, rect));
        #[cfg(windows)]
        {
            let mut state = ghost.0.lock().expect("preview place");
            if state.current(drag).is_none() {
                return;
            }
            state.thumbnail = thumbnail;
        }
        let current = ghost.0.lock().expect("preview place").current(drag);
        if current.is_some() {
            set_visibility(window, current);
        }
    });
}

/// State the whole rectangle on each move so a change of display scale
/// cannot compound rounding errors.
#[tauri::command]
pub fn host_drag_ghost_move(app: AppHandle, drag: u64, x: f64, y: f64, over_pane: bool) {
    with_preview(app, move |window, ghost| {
        let mut held = ghost.0.lock().expect("preview place");
        let Some(rect) = held.current(drag) else {
            return;
        };
        let x = clamp_size(Some(&Value::from(x)), -1e6, 1e6, rect.x + HELD_X);
        let y = clamp_size(Some(&Value::from(y)), -1e6, 1e6, rect.y + HELD_Y);
        let moved = DragGhost::placement(x, y, rect.width, rect.height, over_pane);
        held.placement = Some(moved);
        drop(held);
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        if rect.over_pane != over_pane {
            set_preview_opacity(window, over_pane);
        }
        #[cfg(windows)]
        if rect.over_pane != over_pane
            && let Ok(hwnd) = window.hwnd()
        {
            set_opacity(hwnd, over_pane);
        }
        place(window, moved);
    });
}

#[tauri::command]
pub fn host_drag_ghost_hide(app: AppHandle, drag: u64) {
    with_preview(app, move |window, ghost| {
        if ghost.request(drag, None) {
            set_visibility(window, None);
            #[cfg(target_os = "macos")]
            macos::clear(window);
            #[cfg(target_os = "linux")]
            let _ = window.eval("document.body?.replaceChildren()");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cancelled_drags_cannot_reopen_or_replace_the_preview() {
        let ghost = DragGhost::default();
        let rect = DragGhost::placement(100.0, 200.0, 240.0, 170.0, false);
        assert!(ghost.request(1, None));
        assert!(!ghost.request(1, Some(rect)));
        assert!(ghost.request(2, Some(rect)));
        assert!(ghost.request(2, None));
        assert_eq!(ghost.0.lock().unwrap().current(2), None);
        assert!(ghost.request(3, Some(rect)));
        assert!(!ghost.request(2, None));
        assert!(!ghost.request(2, Some(rect)));
        let state = ghost.0.lock().unwrap();
        assert_eq!(state.current(2), None);
        assert_eq!(state.current(3), Some(rect));
    }

    #[cfg(windows)]
    #[test]
    fn preview_visibility_keeps_the_drag_source_active() {
        use windows::Win32::UI::WindowsAndMessaging::{
            SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_SHOWWINDOW,
        };

        for visible in [true, false] {
            let flags = visibility_flags(visible);
            assert!(flags.contains(SWP_NOACTIVATE));
            assert_eq!(flags.contains(SWP_SHOWWINDOW), visible);
            assert_eq!(flags.contains(SWP_HIDEWINDOW), !visible);
        }
    }

    #[test]
    fn only_a_plain_hex_colour_reaches_the_stylesheet() {
        assert_eq!(safe_color(Some("#0a84ff"), "#000"), "#0a84ff");
        assert_eq!(safe_color(Some(" #fff "), "#000"), "#fff");
        assert_eq!(safe_color(Some("#11223344"), "#000"), "#11223344");
        assert_eq!(safe_color(Some("red"), "#000"), "#000");
        assert_eq!(safe_color(Some("#12345"), "#000"), "#000");
        assert_eq!(safe_color(Some("#fff;}body{display:none"), "#000"), "#000");
        assert_eq!(safe_color(None, "#000"), "#000");
    }

    #[test]
    fn a_name_cannot_write_markup() {
        let html = document_for(&json!({ "title": "<b>\"Optical\" & 'Evaluation'</b>" }));
        assert!(html.contains("&lt;b&gt;&quot;Optical&quot; &amp; &#39;Evaluation&#39;&lt;/b&gt;"));
        assert!(!html.contains("<b>"));
        assert!(!html.contains("<img"));
    }

    #[test]
    fn sizes_are_rounded_and_held_inside_their_limits() {
        let size = |value: Value| clamp_size(Some(&value), MIN_W, MAX_W, 240.0);
        assert_eq!(size(json!(300.4)), 300.0);
        assert_eq!(size(json!(10)), MIN_W);
        assert_eq!(size(json!(9999)), MAX_W);
        assert_eq!(size(json!("260")), 260.0);
        assert_eq!(size(json!("wide")), 240.0);
        assert_eq!(clamp_size(None, MIN_W, MAX_W, 240.0), 240.0);
    }

    #[test]
    fn the_preview_is_held_where_a_torn_off_window_opens() {
        let rect = DragGhost::placement(500.0, 300.0, 240.0, 170.0, false);
        assert_eq!((rect.x, rect.y), (500.0 - HELD_X, 300.0 - HELD_Y));
    }
}
