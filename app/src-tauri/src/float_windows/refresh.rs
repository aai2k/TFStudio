//! GTK 3's Wayland GL path can limit even pointer events to 60 Hz. Shared
//! presentation buffers let GTK follow the compositor without disabling WebGL.

use gtk::glib::object::ObjectType;
use libloading::os::unix::Library;
use std::ffi::{CStr, c_char, c_void};
use wayland_client::protocol::{wl_output, wl_registry};
use wayland_client::{Connection, Dispatch, QueueHandle, WEnum};

pub const SHARED_BUFFERS: &str = "WEBKIT_DMABUF_RENDERER_FORCE_SHM";

#[derive(Default)]
struct Outputs {
    high_refresh: bool,
}

impl Dispatch<wl_registry::WlRegistry, ()> for Outputs {
    fn event(
        _: &mut Self,
        registry: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &(),
        _: &Connection,
        queue: &QueueHandle<Self>,
    ) {
        if let wl_registry::Event::Global {
            name, interface, ..
        } = event
            && interface == "wl_output"
        {
            registry.bind::<wl_output::WlOutput, _, _>(name, 1, queue, ());
        }
    }
}

impl Dispatch<wl_output::WlOutput, ()> for Outputs {
    fn event(
        outputs: &mut Self,
        _: &wl_output::WlOutput,
        event: wl_output::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        outputs.record(event);
    }
}

impl Outputs {
    fn record(&mut self, event: wl_output::Event) {
        if let wl_output::Event::Mode {
            flags: WEnum::Value(flags),
            refresh,
            ..
        } = event
        {
            // Mode refresh is in millihertz. Ignore advertised but inactive modes.
            self.high_refresh |= flags.contains(wl_output::Mode::Current) && refresh > 60_000;
        }
    }
}

pub fn use_shared_buffers() -> bool {
    use std::env::var_os;
    // Do not consume a socket passed to GTK by the compositor.
    if var_os("WAYLAND_DISPLAY").is_none()
        || var_os("WAYLAND_SOCKET").is_some()
        || var_os("GDK_BACKEND").is_some_and(|backend| backend != "wayland")
    {
        return false;
    }
    if var_os(SHARED_BUFFERS).is_some() || var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_some() {
        return false;
    }
    let Ok(connection) = Connection::connect_to_env() else {
        return false;
    };
    let mut queue = connection.new_event_queue();
    let mut outputs = Outputs::default();
    let _registry = connection.display().get_registry(&queue.handle(), ());
    // The first round trip binds outputs. The second receives their modes.
    queue.roundtrip(&mut outputs).is_ok()
        && queue.roundtrip(&mut outputs).is_ok()
        && outputs.high_refresh
}

pub fn follow_display(settings: &webkit2gtk::Settings) {
    if std::env::var_os(SHARED_BUFFERS).is_some_and(|value| value == "1") {
        let _ = disable_frame_limit(settings);
    }
}

// The Rust bindings stop at 2.40. Resolve the 2.42 feature API only if
// present so older WebKitGTK installations can still start TFStudio.
fn disable_frame_limit(settings: &webkit2gtk::Settings) -> Result<(), libloading::Error> {
    type List = *mut c_void;
    type Feature = *mut c_void;
    type Set = unsafe extern "C" fn(*mut webkit2gtk::ffi::WebKitSettings, Feature, libc::c_int);
    let webkit = Library::this();
    // SAFETY: these signatures match WebKitSettings.h and WebKitFeature.h.
    // The view owns settings on the GTK thread. Each feature and its
    // identifier are borrowed from the list until the matching unref.
    unsafe {
        let all =
            webkit.get::<unsafe extern "C" fn() -> List>(b"webkit_settings_get_all_features")?;
        let unref = webkit.get::<unsafe extern "C" fn(List)>(b"webkit_feature_list_unref")?;
        let len =
            webkit.get::<unsafe extern "C" fn(List) -> usize>(b"webkit_feature_list_get_length")?;
        let get = webkit
            .get::<unsafe extern "C" fn(List, usize) -> Feature>(b"webkit_feature_list_get")?;
        let id = webkit.get::<unsafe extern "C" fn(Feature) -> *const c_char>(
            b"webkit_feature_get_identifier",
        )?;
        let set = webkit.get::<Set>(b"webkit_settings_set_feature_enabled")?;
        let list = all();
        for i in 0..len(list) {
            let feature = get(list, i);
            if CStr::from_ptr(id(feature)) == c"PreferPageRenderingUpdatesNear60FPS" {
                set(settings.as_ptr(), feature, 0);
                break;
            }
        }
        unref(list);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_current_high_refresh_mode_changes_the_buffer_choice() {
        let mut outputs = Outputs::default();
        let mode = |flags, refresh| wl_output::Event::Mode {
            flags: WEnum::Value(flags),
            width: 1920,
            height: 1200,
            refresh,
        };
        outputs.record(mode(wl_output::Mode::Preferred, 144_000));
        outputs.record(mode(wl_output::Mode::Current, 60_000));
        assert!(!outputs.high_refresh);
        outputs.record(mode(
            wl_output::Mode::Current | wl_output::Mode::Preferred,
            144_000,
        ));
        outputs.record(mode(wl_output::Mode::Current, 59_940));
        assert!(outputs.high_refresh);
    }
}
