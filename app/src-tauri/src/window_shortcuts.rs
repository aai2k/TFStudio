use tauri::WebviewWindow;
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, VIRTUAL_KEY, VK_CONTROL, VK_F, VK_F3, VK_F5, VK_G, VK_LWIN, VK_MENU, VK_RWIN,
    VK_SHIFT,
};

/// Keep Find, Find Next/Previous and Reload from taking keys before the
/// focused tool can handle them, including inside fields and report frames.
#[cfg(windows)]
pub(crate) fn reserve_app_keys(window: &WebviewWindow) {
    use webview2_com::AcceleratorKeyPressedEventHandler;

    if let Err(error) = window.with_webview(|webview| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(|_, args| {
            args.map_or(Ok(()), bypass_browser_action)
        }));
        let mut token = 0;
        // SAFETY: this closure runs on the controller's UI thread. The controller
        // owns the COM callback reference for its lifetime.
        if let Err(error) = unsafe {
            webview
                .controller()
                .add_AcceleratorKeyPressed(&handler, &mut token)
        } {
            eprintln!("could not reserve application shortcuts in WebView2: {error}");
        }
    }) {
        eprintln!("could not access WebView2 to reserve application shortcuts: {error}");
    }
}

#[cfg(windows)]
fn is_app_key(key: u32, pressed: impl Fn(VIRTUAL_KEY) -> bool) -> bool {
    let find = key == u32::from(VK_F3.0)
        || ([VK_F, VK_G].map(|vk| u32::from(vk.0)).contains(&key) && pressed(VK_CONTROL));
    let refinement = key == u32::from(VK_F5.0) && !pressed(VK_CONTROL) && !pressed(VK_SHIFT);
    (find || refinement) && ![VK_MENU, VK_LWIN, VK_RWIN].into_iter().any(pressed)
}

#[cfg(windows)]
fn bypass_browser_action(
    args: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2AcceleratorKeyPressedEventArgs,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2AcceleratorKeyPressedEventArgs2;
    use windows::core::Interface;

    let mut key = 0;
    // SAFETY: WebView2 supplies live event args on the controller's UI thread.
    unsafe {
        args.VirtualKey(&mut key)?;
        // Older runtimes may lack the per-key setting. The DOM handler still
        // cancels the default action for shortcuts sent to the renderer.
        if is_app_key(key, |key| GetKeyState(i32::from(key.0)) < 0)
            && let Ok(args) = args.cast::<ICoreWebView2AcceleratorKeyPressedEventArgs2>()
        {
            args.SetIsBrowserAcceleratorKeyEnabled(false)?;
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn reserve_app_keys(_: &WebviewWindow) {}

#[cfg(all(test, windows))]
#[test]
fn reserves_find_and_refinement_without_taking_text_editing_keys() {
    let reserved = |key: VIRTUAL_KEY, modifiers: &[VIRTUAL_KEY]| {
        is_app_key(u32::from(key.0), |key| modifiers.contains(&key))
    };
    assert!(reserved(VK_F3, &[]));
    assert!(reserved(VK_F3, &[VK_CONTROL]));
    assert!(reserved(VK_F3, &[VK_SHIFT]));
    assert!(reserved(VK_F, &[VK_CONTROL]));
    assert!(reserved(VK_G, &[VK_CONTROL, VK_SHIFT]));
    assert!(!reserved(VK_F, &[]));
    assert!(!reserved(VK_G, &[VK_SHIFT]));
    assert!(!reserved(VK_F, &[VK_CONTROL, VK_MENU]));
    assert!(reserved(VK_F5, &[]));
    assert!(!reserved(VK_F5, &[VK_CONTROL]));
    assert!(!reserved(VK_F5, &[VK_SHIFT]));
    assert!(!reserved(VK_F3, &[VK_CONTROL, VK_MENU]));
    assert!(!reserved(VK_CONTROL, &[]));
}
