//! KWin reports the client frames during a compositor move. GTK's Wayland
//! backend reports (0, 0) for both origins. A missing or ambiguous frame
//! leaves the move entirely with the compositor.
use gtk::gio::{self, DBusConnection};
use gtk::glib::{Variant, variant::ToVariant};
use serde::Serialize;
use std::collections::HashMap;
use tauri::{AppHandle, Manager};

const KWIN: &str = "org.kde.KWin";

type Properties = HashMap<String, Variant>;

fn query(
    bus: &DBusConnection,
    path: &str,
    interface: &str,
    method: &str,
    arg: &str,
) -> Option<Variant> {
    bus.call_sync(
        Some(KWIN),
        path,
        interface,
        method,
        Some(&(arg,).to_variant()),
        None,
        gio::DBusCallFlags::NO_AUTO_START,
        150,
        gio::Cancellable::NONE,
    )
    .ok()?
    .try_child_value(0)
}

#[derive(Clone, Copy, Serialize)]
pub struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Serialize)]
pub struct Geometry {
    main: Frame,
    tool: Option<Frame>,
}

fn moved(a: Frame, b: Frame) -> bool {
    (a.x - b.x).hypot(a.y - b.y) > 4.0
}

fn number(value: &Variant) -> Option<f64> {
    value
        .get::<f64>()
        .or_else(|| value.get::<i32>().map(f64::from))
}

fn own_frame(info: &Properties) -> Option<Frame> {
    if info.get("pid")?.get::<i32>()? != std::process::id() as i32
        || info.get("minimized")?.get::<bool>()?
    {
        return None;
    }
    let frame = Frame {
        x: number(info.get("x")?)?,
        y: number(info.get("y")?)?,
        width: number(info.get("width")?)?,
        height: number(info.get("height")?)?,
    };
    (frame.width > 0.0 && frame.height > 0.0).then_some(frame)
}

fn frame(bus: &DBusConnection, id: &str) -> Option<Frame> {
    let properties = query(bus, "/KWin", KWIN, "getWindowInfo", id)?.get()?;
    own_frame(&properties)
}

// The window runner's Activate action carries the UUID used by getWindowInfo.
// Restrict the search to the two titles and verify the PID before using a frame.
fn matching(bus: &DBusConnection, title: &str) -> Option<Vec<(String, Frame)>> {
    if title.is_empty() {
        return None;
    }
    let matches = query(bus, "/WindowsRunner", "org.kde.krunner1", "Match", title)?;
    Some(
        matches
            .iter()
            .filter_map(|row| {
                let caption = row.try_child_value(1)?;
                let suffix = caption.str()?.strip_prefix(title)?;
                if !suffix.is_empty() && !suffix.starts_with(" <") {
                    return None;
                }
                let action = row.try_child_value(0)?;
                let id = action.str()?.strip_prefix("0_")?;
                Some((id.to_owned(), frame(bus, id)?))
            })
            .collect(),
    )
}

pub(super) struct Drag {
    label: String,
    bus: DBusConnection,
    main: String,
    tools: Vec<(String, Frame)>,
}

impl Drag {
    fn begin(label: String, main_title: &str, tool_title: &str) -> Option<Self> {
        let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
        let [(main, _)] = matching(&bus, main_title)?.try_into().ok()?;
        let tools = matching(&bus, tool_title)?;
        (!tools.is_empty()).then_some(Self {
            label,
            bus,
            main,
            tools,
        })
    }

    fn sample(&self) -> Option<Geometry> {
        let main = frame(&self.bus, &self.main)?;
        let mut candidates = self.tools.iter().filter_map(|(id, initial)| {
            let current = frame(&self.bus, id)?;
            moved(*initial, current).then_some(current)
        });
        // Two copies can have the same title. Only the moving one can be the source.
        let tool = candidates.next();
        candidates
            .next()
            .is_none()
            .then_some(Geometry { main, tool })
    }
}

/// Read the two client rectangles in the same logical coordinate system.
/// Calls run off the GTK thread and only for the lifetime of a title drag.
#[tauri::command]
pub async fn host_float_drag_geometry(
    app: AppHandle,
    label: String,
    start: bool,
) -> Option<Geometry> {
    if !super::is_float(&label) {
        return None;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let floats = app.state::<super::FloatWindows>();
        let mut drag = floats.drag.lock().ok()?;
        if start {
            let main = app.get_webview_window(super::MAIN_LABEL)?.title().ok()?;
            let tool = app.get_webview_window(&label)?.title().ok()?;
            *drag = Drag::begin(label.clone(), &main, &tool);
        }
        drag.as_ref().filter(|d| d.label == label)?.sample()
    })
    .await
    .ok()?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn properties() -> Properties {
        Properties::from([
            ("pid".into(), (std::process::id() as i32).to_variant()),
            ("minimized".into(), false.to_variant()),
            ("x".into(), (-105.5_f64).to_variant()),
            ("y".into(), 5_i32.to_variant()),
            ("width".into(), 600_i32.to_variant()),
            ("height".into(), 400.0_f64.to_variant()),
        ])
    }

    #[test]
    fn accepts_fractional_and_integer_frames_and_ignores_clicks() {
        let frame = own_frame(&properties()).unwrap();
        assert_eq!((frame.x, frame.y), (-105.5, 5.0));
        assert!(!moved(frame, Frame { x: -103.0, ..frame }));
        assert!(moved(frame, Frame { y: 30.0, ..frame }));
    }

    #[test]
    fn ignores_another_process_and_unusable_windows() {
        for (key, value) in [
            ("pid", 0_i32.to_variant()),
            ("minimized", true.to_variant()),
            ("width", 0_i32.to_variant()),
            ("height", "unknown".to_variant()),
        ] {
            let mut info = properties();
            info.insert(key.into(), value);
            assert!(own_frame(&info).is_none());
        }
    }
}
