use tauri::WebviewWindow;

/// WebView2 can handle browser accelerators before the renderer sees the key.
/// Skip WebView2's reload for plain F5 while still delivering it to the renderer.
#[cfg(windows)]
pub(crate) fn reserve_refinement_f5(window: &WebviewWindow) {
    use webview2_com::AcceleratorKeyPressedEventHandler;

    if let Err(error) = window.with_webview(|webview| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(|_, args| {
            args.map_or(Ok(()), bypass_reload)
        }));
        let mut token = 0;
        // SAFETY: this closure runs on the controller's UI thread. The controller
        // owns the COM callback reference for its lifetime.
        if let Err(error) = unsafe {
            webview
                .controller()
                .add_AcceleratorKeyPressed(&handler, &mut token)
        } {
            eprintln!("could not reserve F5 in WebView2: {error}");
        }
    }) {
        eprintln!("could not access WebView2 to reserve F5: {error}");
    }
}

#[cfg(windows)]
fn bypass_reload(
    args: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2AcceleratorKeyPressedEventArgs,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2AcceleratorKeyPressedEventArgs2;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetKeyState, VK_CONTROL, VK_F5, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
    };
    use windows::core::Interface;

    let mut key = 0;
    // SAFETY: WebView2 supplies live event args on the controller's UI thread.
    unsafe {
        args.VirtualKey(&mut key)?;
        if key != u32::from(VK_F5.0) {
            return Ok(());
        }
        let modified = [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
            .into_iter()
            .any(|key| GetKeyState(i32::from(key.0)) < 0);
        // Older runtimes may lack the per-key setting. The DOM handler still
        // cancels the default action for any F5 press sent to the renderer.
        if !modified && let Ok(args) = args.cast::<ICoreWebView2AcceleratorKeyPressedEventArgs2>() {
            args.SetIsBrowserAcceleratorKeyEnabled(false)?;
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn reserve_refinement_f5(_: &WebviewWindow) {}
