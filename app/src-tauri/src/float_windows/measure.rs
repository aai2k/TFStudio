//! A Measure panel belongs to the window showing Optical Evaluation. Its size follows
//! the readout, while the desktop handles dragging across displays.
use serde_json::json;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry,
};

fn is_measure(label: &str) -> bool {
    label
        .strip_prefix("float-measure-")
        .is_some_and(|id| !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit()))
}

fn label_for(url: &str) -> Option<&str> {
    url.strip_prefix("about:blank#").filter(|s| is_measure(s))
}

pub(super) fn open(
    app: &AppHandle,
    owner: &str,
    url: &Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<Wry> {
    let Some(label) = label_for(url.as_str()) else {
        return NewWindowResponse::Deny;
    };
    let Some(parent) = app.get_webview_window(owner) else {
        return NewWindowResponse::Deny;
    };
    let builder = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::External("about:blank".parse().expect("a url")),
    )
    .window_features(features)
    .background_color(crate::main_window::background(app))
    .decorations(false)
    .resizable(false)
    .minimizable(false)
    .maximizable(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .visible(false)
    .on_document_title_changed(|window, title| {
        let _ = window.set_title(&title);
    });
    match builder.parent(&parent).and_then(|child| child.build()) {
        Ok(window) => {
            track_panel(&window, owner);
            crate::window_shortcuts::reserve_refinement_f5(&window);
            #[cfg(any(windows, target_os = "macos"))]
            configure_panel(&window);
            NewWindowResponse::Create { window }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

// WebView2 can destroy a controller without sending beforeunload. The native
// owner and the renderer must both forget the panel in that case.
fn track_panel(window: &WebviewWindow, owner: &str) {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    app.state::<super::FloatWindows>()
        .measure_owners
        .lock()
        .unwrap()
        .insert(label.clone(), owner.to_owned());
    let last_height = AtomicU32::new(0);
    window.on_window_event(move |event| {
        let detail = match event {
            WindowEvent::Destroyed => {
                app.state::<super::FloatWindows>()
                    .measure_owners
                    .lock()
                    .unwrap()
                    .remove(&label);
                json!({ "label": label, "closed": true })
            }
            WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => {
                // A move to a shorter display at the same DPI doesn't resize the page.
                let Some(height) = work_height(&app, &label) else {
                    return;
                };
                if last_height.swap(height, Ordering::Relaxed) == height {
                    return;
                }
                json!({ "label": label, "availableHeight": height })
            }
            _ => return,
        };
        let _ = app.emit_to(super::MAIN_LABEL, "float-window", detail);
    });
}

fn work_height(app: &AppHandle, label: &str) -> Option<u32> {
    let monitor = app.get_webview_window(label)?.current_monitor().ok()??;
    Some((f64::from(monitor.work_area().size.height) / monitor.scale_factor()).floor() as u32)
}

#[cfg(windows)]
fn configure_panel(window: &WebviewWindow) {
    use windows::Win32::Graphics::Dwm::{DWMWA_TRANSITIONS_FORCEDISABLED, DwmSetWindowAttribute};
    use windows::core::BOOL;

    if let Ok(hwnd) = window.hwnd() {
        let disabled = BOOL(1);
        // SAFETY: this live window owns the handle and DWM reads one BOOL during the call.
        let _ = unsafe {
            DwmSetWindowAttribute(
                hwnd,
                DWMWA_TRANSITIONS_FORCEDISABLED,
                std::ptr::from_ref(&disabled).cast(),
                size_of::<BOOL>() as u32,
            )
        };
    }
}

#[cfg(target_os = "macos")]
fn configure_panel(window: &WebviewWindow) {
    use objc2_app_kit::{NSWindow, NSWindowAnimationBehavior};

    let _ = window.with_webview(|view| {
        // SAFETY: Tauri lends the webview's NSWindow on the AppKit thread for this callback.
        if let Some(panel) = unsafe { view.ns_window().cast::<NSWindow>().as_ref() } {
            panel.setAnimationBehavior(NSWindowAnimationBehavior::None);
            panel.setExcludedFromWindowsMenu(true);
            panel.setHidesOnDeactivate(false);
        }
    });
}

#[tauri::command]
pub fn host_measure_size(
    app: AppHandle,
    label: String,
    width: f64,
    height: f64,
    position: Option<LogicalPosition<f64>>,
) -> Result<(), String> {
    if !is_measure(&label) || !(width > 0.0 && height > 0.0) {
        return Err("Invalid Measure window or size.".into());
    }
    let Some(window) = app.get_webview_window(&label) else {
        return Ok(());
    };
    if let Some(offset) = position {
        let owner = app
            .state::<super::FloatWindows>()
            .measure_owners
            .lock()
            .unwrap()
            .get(&label)
            .cloned();
        if let Some(parent) = owner.and_then(|name| app.get_webview_window(&name)) {
            place_at_plot(&window, &parent, offset).map_err(|e| e.to_string())?;
        }
    }
    fit(&window, LogicalSize::new(width, height)).map_err(|e| e.to_string())
}

// A prepared window may still be on a different display. Only the plot's
// local CSS offset needs scaling. Its native origin is already in pixels.
fn plot_point(
    origin: PhysicalPosition<i32>,
    offset: LogicalPosition<f64>,
    scale: f64,
) -> PhysicalPosition<i32> {
    let local = offset.to_physical::<i32>(scale);
    PhysicalPosition::new(origin.x + local.x, origin.y + local.y)
}

fn place_at_plot(
    window: &WebviewWindow,
    parent: &WebviewWindow,
    offset: LogicalPosition<f64>,
) -> tauri::Result<()> {
    let at = plot_point(parent.inner_position()?, offset, parent.scale_factor()?);
    let (outer, inner) = (window.outer_position()?, window.inner_position()?);
    window.set_position(PhysicalPosition::new(
        at.x - (inner.x - outer.x),
        at.y - (inner.y - outer.y),
    ))
}

fn within_axis(at: i32, length: u32, start: i32, available: u32) -> i32 {
    at.clamp(start, start + available.saturating_sub(length) as i32)
}

// Keep the bottom controls reachable when the panel grows near a screen edge.
fn fit(window: &WebviewWindow, size: LogicalSize<f64>) -> tauri::Result<()> {
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::{GtkWindowExt, WidgetExt};
        // GTK uses the size request for a non-resizable window. WebKit supplies
        // no initial dimensions from window.open on this platform.
        let gtk = window.gtk_window()?;
        let (width, height) = (size.width as i32, size.height as i32);
        gtk.set_default_size(width, height);
        gtk.set_size_request(width, height);
        gtk.resize(width, height);
    }
    #[cfg(not(target_os = "linux"))]
    window.set_size(size)?;
    if super::native_window_drag() {
        return Ok(());
    }
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };
    let scale = window.scale_factor()?;
    let area = monitor.work_area();
    let origin = window.inner_position()?;
    let size = size.to_physical(scale);
    let x = within_axis(origin.x, size.width, area.position.x, area.size.width);
    let y = within_axis(origin.y, size.height, area.position.y, area.size.height);
    if x != origin.x || y != origin.y {
        super::place_page_at(window, f64::from(x) / scale, f64::from(y) / scale)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placement_uses_the_plot_displays_origin_and_scale() {
        let origin = PhysicalPosition::new(-2560, 100);
        let point = plot_point(origin, LogicalPosition::new(400.0, 60.0), 1.5);
        assert_eq!(point, PhysicalPosition::new(-1960, 190));
    }

    #[test]
    fn a_growing_panel_stays_on_its_current_display() {
        assert_eq!(within_axis(-1410, 330, -1920, 1920), -1410);
        assert_eq!(within_axis(-250, 330, -1920, 1920), -330);
        assert_eq!(within_axis(800, 640, 40, 1000), 400);
        assert_eq!(within_axis(300, 1060, 40, 1000), 40);
    }

    #[test]
    fn only_a_blank_measure_page_can_be_an_owned_window() {
        assert_eq!(
            label_for("about:blank#float-measure-12"),
            Some("float-measure-12")
        );
        for url in [
            "about:blank",
            "about:blank#main",
            "about:blank#float-0",
            "about:blank#float-measure-",
            "about:blank#float-measure-2/3",
            "https://example.com/#float-measure-1",
        ] {
            assert_eq!(label_for(url), None);
        }
    }
}
