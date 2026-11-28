use super::{BOTTOM, PrintOptions, SIDE, TOP};
use base64::prelude::*;
use serde_json::{Value, json};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use webview2_com::{CallDevToolsProtocolMethodCompletedHandler, CoTaskMemPWSTR};

/// Each export owns a hidden webview so simultaneous reports keep their own page and options.
pub(super) async fn print_report(
    app: &AppHandle,
    html: String,
    options: &PrintOptions,
) -> Result<Vec<u8>, String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let label = format!("report-print-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let window = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::External("about:blank".parse().expect("valid blank page URL")),
    )
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .on_navigation(|url| url.as_str() == "about:blank")
    .build()
    .map_err(|error| error.to_string())?;
    let result = print_page(&window, &html, options).await;
    let _ = window.destroy();
    result
}

async fn print_page(
    window: &WebviewWindow,
    html: &str,
    options: &PrintOptions,
) -> Result<Vec<u8>, String> {
    let source = serde_json::to_string(html).map_err(|error| error.to_string())?;
    let script = format!(
        "(async()=>{{document.open();document.write({source});document.close();\
        await Promise.all(Array.from(document.images,i=>i.decode().catch(()=>{{}})));\
        await document.fonts.ready;return document.documentElement.getBoundingClientRect().height;}})()"
    );
    let loaded = call(
        window,
        "Runtime.evaluate",
        json!({"expression":script,"awaitPromise":true,"returnByValue":true}),
    )
    .await?;
    if let Some(error) = loaded.get("exceptionDetails") {
        return Err(format!("Could not render report: {error}"));
    }
    let (width, height) = options.inches();
    let printed = call(window, "Page.printToPDF", json!({
        "printBackground": true, "paperWidth": width, "paperHeight": height,
        "marginTop": TOP, "marginBottom": BOTTOM, "marginLeft": SIDE, "marginRight": SIDE,
        "displayHeaderFooter": options.has_running_text(),
        "headerTemplate": template(&options.header), "footerTemplate": template(&options.footer),
    })).await?;
    BASE64_STANDARD
        .decode(
            printed["data"]
                .as_str()
                .ok_or("The printer returned no PDF")?,
        )
        .map_err(|e| e.to_string())
}

fn template(value: &str) -> &str {
    if value.is_empty() {
        "<span></span>"
    } else {
        value
    }
}

async fn call(
    window: &WebviewWindow,
    method: &'static str,
    arguments: Value,
) -> Result<Value, String> {
    let (reply, mut received) = tokio::sync::mpsc::unbounded_channel();
    window
        .with_webview(move |webview| {
            let done = reply.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |status, json| {
                    let _ = done.send(status.map(|()| json).map_err(|error| error.to_string()));
                    Ok(())
                },
            ));
            let method = CoTaskMemPWSTR::from(method);
            let arguments = CoTaskMemPWSTR::from(arguments.to_string().as_str());
            // SAFETY: with_webview owns the UI thread and both UTF-16 strings live through this call.
            let requested = unsafe {
                webview.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(
                        *method.as_ref().as_pcwstr(),
                        *arguments.as_ref().as_pcwstr(),
                        &handler,
                    )
                })
            };
            if let Err(error) = requested {
                let _ = reply.send(Err(error.to_string()));
            }
        })
        .map_err(|error| error.to_string())?;
    let response = received
        .recv()
        .await
        .ok_or("The report window closed before printing finished")??;
    serde_json::from_str(&response).map_err(|error| error.to_string())
}
