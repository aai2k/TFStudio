//! A Measure panel belongs to the window showing Optical Evaluation. Its size follows
//! the readout, while the desktop handles dragging across displays.
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{
    AppHandle, LogicalSize, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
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
            #[cfg(windows)]
            disable_transitions(&window);
            NewWindowResponse::Create { window }
        }
        Err(_) => NewWindowResponse::Deny,
    }
}

#[cfg(windows)]
fn disable_transitions(window: &WebviewWindow) {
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

#[tauri::command]
pub fn host_measure_size(
    app: AppHandle,
    label: String,
    width: f64,
    height: f64,
    position: Option<tauri::LogicalPosition<f64>>,
) -> Result<(), String> {
    if !is_measure(&label) || !(width > 0.0 && height > 0.0) {
        return Err("Invalid Measure window or size.".into());
    }
    let Some(window) = app.get_webview_window(&label) else {
        return Ok(());
    };
    if let Some(at) = position {
        super::place_page_at(&window, at.x, at.y).map_err(|e| e.to_string())?;
    }
    fit(&window, LogicalSize::new(width, height)).map_err(|e| e.to_string())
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
