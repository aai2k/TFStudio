//! The tool windows torn out of the docking layout, and the preview that follows the cursor
//! while a tab is dragged.
//!
//! The renderer asks for a torn-off tool with `window.open`. The window it gets back is a real
//! top-level window the user can move to another monitor, but it shares the main window's web
//! process, so the React tree behind it is the one the docked tools use and no state needs to be
//! passed across (`PopoutWindow.js`). [`on_new_window`] answers the request with a frameless
//! Tauri window: the tool draws its own title strip with the window buttons on it.
//!
//! The windows are controlled from the main window's renderer through the commands below, each
//! naming a window by its label (`float-<n>`), which [`host_float_claim`] hands out in the order
//! the windows were opened.

use serde_json::json;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{
    AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent,
    Wry,
};

#[cfg(target_os = "linux")]
pub mod kwin;
pub mod measure;
#[cfg(target_os = "linux")]
pub mod refresh;

/// The label of the main window.
pub const MAIN_LABEL: &str = "main";
/// What every torn-off window's label starts with.
pub const FLOAT_PREFIX: &str = "float-";
/// The smallest a torn-off window may be made, in logical pixels.
const MIN_WIDTH: f64 = 320.0;
const MIN_HEIGHT: f64 = 240.0;

/// Whether GTK opened a native Wayland display. XWayland clients use the X11 backend even
/// when their session also exports Wayland environment variables.
#[cfg(target_os = "linux")]
pub fn native_window_drag() -> bool {
    use gtk::prelude::ObjectExt;
    gtk::gdk::Display::default()
        .is_some_and(|display| display.type_().name() == "GdkWaylandDisplay")
}

#[cfg(not(target_os = "linux"))]
pub fn native_window_drag() -> bool {
    false
}

// GTK ignores a resize alone on a non-resizable window. Set its requested
// size before showing the Measure panel or the X11 tab preview.
#[cfg(target_os = "linux")]
pub(crate) fn size_fixed_window(
    window: &tauri::WebviewWindow,
    size: tauri::LogicalSize<f64>,
) -> tauri::Result<()> {
    use gtk::prelude::{GtkWindowExt, WidgetExt};

    let gtk = window.gtk_window()?;
    let (width, height) = (size.width as i32, size.height as i32);
    gtk.set_default_size(width, height);
    gtk.set_size_request(width, height);
    gtk.resize(width, height);
    Ok(())
}

/// Configure the main window and torn-off tools, which both accept only
/// the blank tool pages checked by their new-window handlers.
pub fn configure_owner(window: &tauri::WebviewWindow) {
    crate::window_shortcuts::reserve_app_keys(window);
    report_window_state(window);
    #[cfg(target_os = "linux")]
    {
        use webkit2gtk::{SettingsExt, WebViewExt};

        // WebKit does not count a plot's context menu as a popup gesture.
        let _ = window.with_webview(|view| {
            if let Some(settings) = view.inner().settings() {
                settings.set_javascript_can_open_windows_automatically(true);
                refresh::follow_display(&settings);
            }
        });
    }
}

/// Unclaimed tear-offs and the plot window that owns each Measure panel.
#[derive(Default)]
pub struct FloatWindows {
    pub transparent_tools: bool,
    #[cfg(target_os = "linux")]
    drag: Mutex<Option<kwin::Drag>>,
    #[cfg(target_os = "linux")]
    suspended: Mutex<std::collections::HashSet<String>>,
    next: AtomicU32,
    unclaimed: Mutex<VecDeque<String>>,
    measure_owners: Mutex<HashMap<String, String>>,
}

impl FloatWindows {
    /// Read the display on the GTK thread. The window builder, theme updates and
    /// renderer must agree on whether a transparent page can reveal the workspace.
    pub fn for_display() -> Self {
        #[cfg(target_os = "linux")]
        let transparent_tools = native_window_drag()
            || gtk::gdk::Screen::default()
                .is_some_and(|screen| screen.is_composited() && screen.rgba_visual().is_some());
        #[cfg(not(target_os = "linux"))]
        let transparent_tools = cfg!(any(windows, target_os = "macos"));
        Self {
            transparent_tools,
            ..Self::default()
        }
    }

    // A Measure panel also starts with "float-" but keeps its native background.
    pub fn transparent_tool(&self, label: &str) -> bool {
        self.transparent_tools && is_detached_tool(label)
    }

    #[cfg(target_os = "linux")]
    fn visibility(&self, label: &str, state: gtk::gdk::VisibilityState) {
        let mut hidden = self.suspended.lock().unwrap();
        if state == gtk::gdk::VisibilityState::FullyObscured {
            hidden.insert(label.to_owned());
        } else {
            hidden.remove(label);
        }
    }

    #[cfg(target_os = "linux")]
    fn suspended(&self, label: &str) -> bool {
        self.suspended.lock().unwrap().contains(label)
    }

    /// A label for the next window, kept until the renderer claims it.
    fn reserve(&self) -> String {
        let label = format!(
            "{FLOAT_PREFIX}{}",
            self.next.fetch_add(1, Ordering::Relaxed)
        );
        self.unclaimed
            .lock()
            .expect("float list")
            .push_back(label.clone());
        label
    }

    /// The label of the oldest window nobody has claimed.
    fn claim(&self) -> Option<String> {
        self.unclaimed.lock().expect("float list").pop_front()
    }
}

/// Whether `label` names a torn-off window.
fn is_float(label: &str) -> bool {
    label.starts_with(FLOAT_PREFIX)
}

fn is_detached_tool(label: &str) -> bool {
    label
        .strip_prefix(FLOAT_PREFIX)
        .is_some_and(|id| id.parse::<u32>().is_ok())
}

/// Opens a torn-off window for a `window.open` of the main window, at the size and place the
/// features string asks for. Measure uses a fragment on a blank page to identify its window.
pub fn on_new_window(
    app: AppHandle,
) -> impl Fn(Url, NewWindowFeatures) -> NewWindowResponse<Wry> + Send + 'static {
    move |url, features| {
        if !matches!(url.as_str(), "about:blank" | "") {
            return measure::open(&app, MAIN_LABEL, &url, features);
        }
        let floats = app.state::<FloatWindows>();
        let label = floats.reserve();
        let wanted = features.position();
        let builder = WebviewWindowBuilder::new(
            &app,
            &label,
            WebviewUrl::External("about:blank".parse().expect("a url")),
        )
        .window_features(features)
        .visible(false)
        .decorations(false)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .on_new_window({
            let (app, owner) = (app.clone(), label.clone());
            move |url, features| measure::open(&app, &owner, &url, features)
        })
        .title("TFStudio")
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        });
        // The page reveals the workspace during a docking preview.
        let builder = if floats.transparent_tool(&label) {
            // WebView2 also needs a clear native background behind the transparent page.
            #[cfg(windows)]
            let builder = builder.background_color(tauri::window::Color(0, 0, 0, 0));
            builder.transparent(true)
        } else {
            builder.background_color(crate::main_window::background(&app))
        };
        match builder.build() {
            Ok(window) => {
                configure_owner(&window);
                if let Some(position) = wanted {
                    let _ = place_page_at(&window, position.x, position.y);
                }
                NewWindowResponse::Create { window }
            }
            Err(_) => {
                floats.claim();
                NewWindowResponse::Deny
            }
        }
    }
}

#[derive(serde::Serialize)]
pub struct NativeWindowState {
    maximized: bool,
    minimized: bool,
    #[cfg(target_os = "macos")]
    origin: Option<tauri::LogicalPosition<f64>>,
}

// WKWebView can report the screen origin in place of its window's origin.
#[cfg(target_os = "macos")]
fn page_origin(window: &tauri::WebviewWindow) -> Option<tauri::LogicalPosition<f64>> {
    Some(
        window
            .inner_position()
            .ok()?
            .to_logical(window.scale_factor().ok()?),
    )
}

/// A listener can attach after the first native state change.
#[tauri::command]
pub fn host_window_state(app: AppHandle, label: String) -> Option<NativeWindowState> {
    if label != MAIN_LABEL && !is_float(&label) {
        return None;
    }
    let window = app.get_webview_window(&label)?;
    let (maximized, minimized) = window_state(&window);
    Some(NativeWindowState {
        maximized,
        minimized,
        #[cfg(target_os = "macos")]
        origin: page_origin(&window),
    })
}

fn window_state(window: &tauri::WebviewWindow) -> (bool, bool) {
    let minimized = window.is_minimized().unwrap_or(false);
    #[cfg(target_os = "linux")]
    let minimized = minimized || window.state::<FloatWindows>().suspended(window.label());
    (window.is_maximized().unwrap_or(false), minimized)
}

/// Docked tools and popouts share a renderer, but each native window can be
/// minimized independently. Send state changes only, not every resize step.
fn report_window_state(window: &tauri::WebviewWindow) {
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let was_maximized = AtomicBool::new(false);
    let was_minimized = AtomicBool::new(false);
    let report = Arc::new(move || {
        let Some(window) = app.get_webview_window(&label) else {
            return;
        };
        let (maximized, minimized) = window_state(&window);
        let previous_max = was_maximized.swap(maximized, Ordering::Relaxed);
        let previous_min = was_minimized.swap(minimized, Ordering::Relaxed);
        if previous_max != maximized || previous_min != minimized {
            let _ = app.emit_to(
                MAIN_LABEL,
                "float-window",
                json!({ "label": label, "maximized": maximized, "minimized": minimized }),
            );
        }
    });
    #[cfg(target_os = "linux")]
    if native_window_drag() {
        observe_visibility(window, report.clone());
    }
    #[cfg(target_os = "macos")]
    let (host, name) = (window.app_handle().clone(), window.label().to_string());
    window.on_window_event(move |event| {
        #[cfg(target_os = "macos")]
        if matches!(
            event,
            WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. }
        ) && let Some(origin) = host
            .get_webview_window(&name)
            .as_ref()
            .and_then(page_origin)
        {
            let _ = host.emit_to(
                MAIN_LABEL,
                "float-window",
                json!({ "label": name, "origin": origin }),
            );
        }
        if matches!(event, WindowEvent::Resized(_) | WindowEvent::Focused(_)) {
            report();
        }
    });
}

// On Wayland, minimizing an unfocused window can leave GTK's ICONIFIED bit
// clear. GTK 3 reports compositor suspension through visibility events instead.
#[cfg(target_os = "linux")]
fn observe_visibility(window: &tauri::WebviewWindow, report: Arc<impl Fn() + 'static>) {
    use gtk::gdk::{EventMask, EventVisibility};
    use gtk::prelude::{WidgetExt, WidgetExtManual};

    let Ok(widget) = window.gtk_window() else {
        return;
    };
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    widget.add_events(EventMask::VISIBILITY_NOTIFY_MASK);
    widget.connect_event_after(move |_, event| {
        if let Some(change) = event.downcast_ref::<EventVisibility>() {
            app.state::<FloatWindows>()
                .visibility(&label, change.state());
            report();
        }
    });
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    widget.connect_destroy(move |_| {
        app.state::<FloatWindows>()
            .suspended
            .lock()
            .unwrap()
            .remove(&label);
    });
}

/// Closes every window but the main one when the main window goes, so none outlives the app.
pub fn close_with_main(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_LABEL || !matches!(event, WindowEvent::Destroyed) {
        return;
    }
    for (label, other) in window.app_handle().webview_windows() {
        if label != MAIN_LABEL {
            let _ = other.destroy();
        }
    }
}

/// The label of the torn-off window `window.open` has just made, so the renderer can control it.
#[tauri::command]
pub fn host_float_claim(floats: State<FloatWindows>) -> Option<String> {
    floats.claim()
}

// Measure sizes itself to the readout and has its own native limits.
fn tool_minimum(
    label: &str,
    requested: tauri::LogicalSize<u32>,
) -> Option<tauri::LogicalSize<f64>> {
    is_detached_tool(label).then(|| {
        tauri::LogicalSize::new(
            f64::from(requested.width).max(MIN_WIDTH),
            f64::from(requested.height).max(MIN_HEIGHT),
        )
    })
}

/// Shows, drags, minimizes, maximizes (or restores) or closes a torn-off window.
#[tauri::command]
pub fn host_float_control(
    app: AppHandle,
    label: String,
    action: String,
    size: Option<tauri::LogicalSize<u32>>,
    min_size: Option<tauri::LogicalSize<u32>>,
    position: Option<tauri::LogicalPosition<f64>>,
) -> Result<(), String> {
    if !is_float(&label) {
        return Err(format!("{label} is not a torn-off window."));
    }
    let Some(window) = app.get_webview_window(&label) else {
        return Ok(());
    };
    match action.as_str() {
        "show" => {
            if let Some(minimum) = min_size.and_then(|size| tool_minimum(&label, size)) {
                let _ = window.set_min_size(Some(minimum));
            }
            // WebKitGTK omits the window.open bounds. AppKit can reposition the
            // child after creation. Apply the requested desktop point before reveal.
            if cfg!(any(target_os = "linux", target_os = "macos")) && is_detached_tool(&label) {
                if cfg!(target_os = "linux")
                    && let Some(size) = size
                {
                    let _ = window.set_size(size);
                }
                if let Some(position) = position
                    && !native_window_drag()
                {
                    let _ = place_page_at(&window, position.x, position.y);
                }
            }
            window.show().and_then(|()| window.set_focus())
        }
        "hide" => window.hide(),
        #[cfg(target_os = "macos")]
        "fade" | "unfade" if is_detached_tool(&label) => {
            crate::drag_ghost::set_preview_opacity(&window, action == "fade");
            Ok(())
        }
        "drag" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => match window.is_maximized() {
            Ok(true) => window.unmaximize(),
            _ => window.maximize(),
        },
        "close" => window.close(),
        other => return Err(format!("There is no window action called {other}.")),
    }
    .map_err(|e| e.to_string())
}

/// WebKitGTK can send motion events relative to the previous X11 window
/// origin after a move. Use one desktop pointer reading for the move and
/// the docking targets so those events cannot move the window again.
#[cfg(target_os = "linux")]
#[tauri::command]
pub fn host_float_drag_at_pointer(
    app: AppHandle,
    label: String,
    grab: tauri::LogicalPosition<f64>,
) -> Option<tauri::LogicalPosition<f64>> {
    if !is_detached_tool(&label) || native_window_drag() {
        return None;
    }
    let window = app.get_webview_window(&label)?;
    let pointer = window
        .cursor_position()
        .ok()?
        .to_logical::<f64>(window.scale_factor().ok()?);
    place_page_at(&window, pointer.x - grab.x, pointer.y - grab.y).ok()?;
    Some(pointer)
}

/// Moves a torn-off window so that the top-left corner of its page is at (`x`, `y`) on the
/// desktop, in logical pixels, the unit the renderer reads `screenX` and `screenY` in. The size is
/// not touched: measuring it during a drag and setting it back made windows grow on displays that
/// are not at 100 % scale.
///
/// The window is placed by its outer corner, which sits a few pixels up and to the left of its
/// page where the system keeps an invisible resize border, so the difference is taken off.
#[tauri::command]
pub fn host_float_move(app: AppHandle, label: String, x: f64, y: f64) -> Result<(), String> {
    if !is_float(&label) {
        return Err(format!("{label} is not a torn-off window."));
    }
    let Some(window) = app.get_webview_window(&label) else {
        return Ok(());
    };
    place_page_at(&window, x, y).map_err(|e| e.to_string())
}

/// Places `window` so that the top-left corner of its page is at (`x`, `y`) on the desktop, in
/// logical pixels.
fn place_page_at(window: &tauri::WebviewWindow, x: f64, y: f64) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let (outer, inner) = (window.outer_position()?, window.inner_position()?);
    let (dx, dy) = (
        f64::from(inner.x - outer.x) / scale,
        f64::from(inner.y - outer.y) / scale,
    );
    window.set_position(tauri::LogicalPosition::new(x - dx, y - dy))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn wayland_visibility_changes_only_pause_the_fully_hidden_window() {
        use gtk::gdk::VisibilityState::{FullyObscured, Partial, Unobscured};

        let windows = FloatWindows::default();
        let plot = windows.reserve();
        windows.visibility(&plot, FullyObscured);
        assert!(windows.suspended(&plot));
        assert!(!windows.suspended(MAIN_LABEL));
        windows.visibility(MAIN_LABEL, FullyObscured);
        windows.visibility(&plot, Partial);
        assert!(!windows.suspended(&plot));
        assert!(windows.suspended(MAIN_LABEL));
        windows.visibility(MAIN_LABEL, Unobscured);
        assert!(!windows.suspended(MAIN_LABEL));
    }

    #[test]
    fn only_detached_tools_on_supported_displays_get_a_transparent_surface() {
        let mut windows = FloatWindows::default();
        let tool = windows.reserve();
        assert!(!windows.transparent_tool(&tool));
        windows.transparent_tools = true;
        assert!(windows.transparent_tool(&tool));
        assert!(!windows.transparent_tool("float-measure-3"));
        assert!(!windows.transparent_tool(MAIN_LABEL));
    }

    #[test]
    fn labels_are_handed_out_in_the_order_the_windows_were_opened() {
        let floats = FloatWindows::default();
        let (a, b) = (floats.reserve(), floats.reserve());
        assert_ne!(a, b);
        assert!(is_float(&a) && is_float(&b));
        assert_eq!(floats.claim(), Some(a));
        assert_eq!(floats.claim(), Some(b));
        assert_eq!(floats.claim(), None);
    }

    #[test]
    fn detached_tool_minimum_preserves_native_limits_and_skips_measure() {
        let requested = tauri::LogicalSize::new(420, 10);
        let minimum = tool_minimum("float-3", requested).unwrap();
        assert_eq!((minimum.width, minimum.height), (420.0, MIN_HEIGHT));
        let narrow = tool_minimum("float-0", tauri::LogicalSize::new(10, 340)).unwrap();
        assert_eq!((narrow.width, narrow.height), (MIN_WIDTH, 340.0));
        assert!(tool_minimum("float-measure-3", requested).is_none());
    }

    #[test]
    fn only_a_torn_off_window_is_controlled_from_the_renderer() {
        assert!(is_float("float-3"));
        assert!(!is_float(MAIN_LABEL));
        assert!(!is_float("ghost"));
    }
}
