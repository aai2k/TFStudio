use crate::{automation, commands, drag_ghost, float_windows, host, live_link, main_window, mcp, refinement_run, script_console};
use crate::commands::design::AppState;
use host::instance::Start;
use host::portable::Places;
use std::path::PathBuf;
use tauri::Manager;

/// The environment variable that names another Materials folder than the data folder's, for
/// checking the app against a folder of catalogs made for the check.
const MATERIALS_DIR_VARIABLE: &str = "TFSTUDIO_MATERIALS_DIR";

pub(crate) fn analysis_materials_override() -> Option<PathBuf> {
    std::env::var_os(MATERIALS_DIR_VARIABLE).map(PathBuf::from)
}

/// What a later start of this copy of the app asked of the running one: the design file it was
/// given is opened, and the window comes to the front.
fn come_forward(app: &tauri::AppHandle, open: Option<PathBuf>) {
    if let Some(file) = open {
        app.state::<commands::host::HostState>()
            .deliver_open_file(app, file.to_string_lossy().into_owned());
    }
    if let Some(window) = app.get_webview_window(float_windows::MAIN_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

// The desktop and the hidden Appearance window share one embedded frontend.
pub(crate) fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

pub fn run() {
    // Tauri packages the usr tree. GStreamer's default scanner path is
    // outside that tree, so tell WebKit where to find the bundled helper.
    #[cfg(target_os = "linux")]
    if std::env::var_os("GST_PLUGIN_SCANNER").is_none()
        && let Ok(exe) = std::env::current_exe()
        && let Some(dir) = host::portable::appimage_dir(&exe)
    {
        let scanner = dir.join("usr/libexec/gstreamer-1.0/gst-plugin-scanner");
        // SAFETY: this is the single-threaded entry point, before any WebView starts.
        unsafe { std::env::set_var("GST_PLUGIN_SCANNER", scanner) };
    }
    if automation::appearance::webview::start_if_requested() {
        return;
    }
    if mcp::start_if_requested() || automation::start_if_requested() {
        return;
    }
    let places = match Places::detect() {
        Ok(places) => places,
        Err(error) => {
            eprintln!("TFStudio: {error}");
            return;
        }
    };
    // A second start of this copy hands the design it was asked to open to the first and leaves.
    let cwd = std::env::current_dir().unwrap_or_default();
    let open = host::instance::design_file_from_args(std::env::args_os().skip(1), &cwd);
    let Start::First(instance) = host::instance::acquire(&places.user_data_dir, open.as_deref())
    else {
        return;
    };
    // Every web view of the app, the main window, the tools torn out of it and the drag preview,
    // keeps its profile in the folder WebView2 reads from this variable. It is named here, once,
    // and not on each window, so that the windows are made as they always were.
    //
    // SAFETY: nothing but this thread exists yet; the other threads of the app (the instance
    // listener, the seeding of the materials, the runs) are started after this line.
    unsafe { std::env::set_var(host::portable::WEBVIEW_VARIABLE, &places.webview_dir) };
    // GTK 3's GL frame clock runs at 60 Hz on Wayland. Choose the backing
    // store before WebKit starts, while the process is still single-threaded.
    #[cfg(target_os = "linux")]
    if float_windows::refresh::use_shared_buffers() {
        // SAFETY: same startup point as the WebView2 setting above.
        unsafe { std::env::set_var(float_windows::refresh::SHARED_BUFFERS, "1") };
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(std::sync::Arc::new(refinement_run::RunRegistry::default()))
        .manage(script_console::RunRegistry::default())
        .manage(host::manual::Manual::default())
        .manage(live_link::LiveBridge::new(
            places.user_data_dir.join(live_link::LINK_FILE),
        ))
        .manage(drag_ghost::DragGhost::default())
        .manage(main_window::Reveal::default())
        .manage(places.clone())
        .on_window_event(float_windows::close_with_main)
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                stop_window_sessions(window, window.label());
            }
        })
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                stop_window_sessions(webview, webview.label());
            }
        })
        .setup(move |app| {
            let host = commands::host::HostState::new(&places, open)?;
            let materials = analysis_materials_override().unwrap_or_else(|| host.materials_dir());
            app.manage(host);
            let state = app.state::<AppState>();
            state.load_catalogs(&materials);
            state.open_command_line_file(std::env::args_os().skip(1));
            let handle = app.handle().clone();
            instance.serve(move |request| come_forward(&handle, request.open));
            // The main window is made here, not by the configuration, so that it can answer the
            // `window.open` of a tool torn out of the layout. It is made hidden, in the colour of
            // the theme, and shown when its page has drawn (`main_window`).
            let main = app.config().app.windows[0].clone();
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            let main = main_window::fit_to_work_area(app.handle(), main);
            let native_window_drag = float_windows::native_window_drag();
            let floats = float_windows::FloatWindows::for_display();
            let transparent_tools = floats.transparent_tools;
            app.manage(floats);
            let builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &main)?;
            let builder = script_console::worker::replies::attach(builder, app.handle().clone());
            let window = builder
                .background_color(main_window::background(app.handle()))
                .visible(false)
                .initialization_script(format!(
                    "window.__TFSTUDIO_NATIVE_WINDOW_DRAG__ = {native_window_drag}; \
                     window.__TFSTUDIO_TRANSPARENT_TOOLS__ = {transparent_tools};"
                ))
                .on_new_window(float_windows::on_new_window(app.handle().clone()))
                .build()?;
            float_windows::configure_owner(&window);
            main_window::reveal_after_fallback(app.handle().clone());
            if !native_window_drag {
                drag_ghost::prepare(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            live_link::desktop::live_listen,
            live_link::desktop::live_interactive,
            live_link::desktop::live_terminate,
            live_link::desktop::live_answer,
            live_link::desktop::live_reply,
            script_console::script_console_run,
            script_console::script_console_stop,
            script_console::worker::worker_script_start,
            script_console::worker::worker_script_send,
            script_console::worker::worker_script_reply,
            script_console::worker::worker_script_file,
            script_console::worker::worker_script_finish,
            script_console::script_console_find_python,
            script_console::files::script_console_open,
            script_console::files::script_console_save,
            commands::host::script_console_library,
            commands::host::script_console_reveal,
            script_console::files::script_console_choose_python,
            commands::app_info::app_info,
            commands::panorama::appearance_panorama,
            main_window::host_window_ready,
            main_window::host_set_window_background,
            commands::host::host_analysis_evaluate,
            commands::host::host_import_design_files,
            commands::host::host_pick_macleod_database,
            commands::process_files::host_pick_process_dir,
            commands::process_files::host_save_process_files,
            commands::chart_export::host_save_chart_picture,
            commands::report_export::host_save_report_html,
            commands::report_export::host_export_report_pdf,
            commands::report_export::host_load_report_logo,
            commands::host::host_rii_fetch_yaml,
            commands::host::host_rii_read_local,
            commands::host::host_rii_write_local,
            commands::host::host_rii_status,
            commands::host::host_rii_update,
            commands::host::host_list_user_paths,
            commands::host::host_take_data_folder_notices,
            commands::host::host_choose_user_path,
            commands::host::host_set_user_path,
            commands::host::host_reset_user_path,
            commands::host::host_reveal_user_path,
            commands::host::host_load_catalogs,
            commands::host::host_save_catalog,
            commands::host::host_record_agf_source,
            commands::host::host_delete_catalog,
            commands::host::host_catalogs_dir,
            commands::host::host_scan_agf_dir,
            commands::host::host_import_catalog_agf,
            commands::host::host_import_material_files,
            commands::host::host_load_settings,
            commands::host::host_save_settings,
            commands::host::host_load_preferences,
            commands::host::host_save_preferences_block,
            commands::host::host_load_folders,
            commands::host::host_save_design,
            commands::host::host_take_pending_open_files,
            commands::host::host_open_tfs_path,
            commands::host::host_import_tfs,
            commands::host::host_delete_item,
            commands::host::host_rename_item,
            commands::host::host_move_item,
            commands::host::host_create_folder,
            commands::host::host_rename_folder,
            commands::host::host_delete_folder,
            commands::host::host_show_in_folder,
            commands::host::host_open_external,
            commands::host::host_open_help,
            commands::host::host_check_for_updates,
            commands::host::host_toggle_devtools,
            commands::presets::host_preset_list,
            commands::presets::host_preset_load,
            commands::presets::host_preset_save,
            commands::presets::host_preset_delete,
            commands::presets::host_report_list_presets,
            commands::presets::host_report_load_preset,
            commands::presets::host_report_save_preset,
            commands::presets::host_report_delete_preset,
            commands::presets::host_report_load_branding,
            commands::presets::host_report_save_branding,
            commands::presets::host_integrals_load_all,
            commands::presets::host_integrals_save,
            commands::presets::host_integrals_delete,
            commands::presets::host_spectrum_pick_file,
            commands::presets::host_import_vscode_theme,
            commands::presets::host_spectrum_save_file,
            commands::presets::host_zemax_pick_coating_file,
            commands::presets::host_zemax_save_coating_file,
            commands::presets::host_codev_pick_coating_file,
            commands::presets::host_codev_save_coating_file,
            commands::presets::host_coating_pack,
            float_windows::host_float_claim,
            float_windows::host_window_state,
            #[cfg(target_os = "linux")]
            float_windows::kwin::host_float_drag_geometry,
            #[cfg(target_os = "linux")]
            float_windows::host_float_drag_at_pointer,
            float_windows::host_float_control,
            float_windows::host_float_move,
            float_windows::measure::host_measure_size,
            #[cfg(target_os = "linux")]
            drag_ghost::linux::host_drag_pane_image,
            drag_ghost::host_drag_ghost_show,
            drag_ghost::host_drag_ghost_move,
            drag_ghost::host_drag_ghost_hide,
            commands::design::startup_state,
            commands::design::new_design,
            commands::design::open_design,
            commands::design::open_design_dialog,
            commands::design::save_design,
            commands::design::save_design_as,
            commands::design::edit_design,
            commands::design::list_materials,
            commands::materials::material_curves,
            commands::optics::optical_spectrum,
            commands::optics::delay_spectrum,
            commands::optics::electric_field,
            commands::optics::color_report,
            commands::optics::admittance_diagram,
            commands::optics::ellipsometry,
            commands::refine::refine_design,
            commands::refinement::start_refinement,
            commands::refinement::stop_refinement,
            commands::synthesis::needle_synthesis,
            commands::synthesis::gradual_evolution,
            commands::synthesis::start_needle,
            commands::synthesis::start_gradual,
            commands::synthesis::start_structural,
            commands::synthesis::start_deep,
            commands::synthesis::stop_synthesis,
            commands::characterization::start_characterization,
            commands::characterization::stop_characterization,
            commands::merit::merit_values,
        ])
        .run(context())
        .expect("the Tauri runtime failed to start");
}

fn stop_window_sessions(window: &impl Manager<tauri::Wry>, label: &str) {
    if let Some(runs) = window.try_state::<script_console::RunRegistry>() {
        runs.stop_owner(label);
    }
    if label == float_windows::MAIN_LABEL
        && let Some(bridge) = window.try_state::<live_link::LiveBridge>()
    {
        bridge.stop();
    }
}
