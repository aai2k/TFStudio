//! Print report HTML using WebKitGTK.
mod printer;

use super::PrintOptions;
use tauri::AppHandle;

pub(super) async fn print_html(
    app: &AppHandle,
    html: String,
    options: &PrintOptions,
    margins_only: bool,
) -> Result<Vec<u8>, String> {
    let letter = options.letter;
    let (done, result) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        gtk::glib::MainContext::default().spawn_local(async move {
            let _ = done.send(printer::to_pdf(&html, letter, margins_only).await);
        });
    })
    .map_err(|error| error.to_string())?;
    result
        .await
        .map_err(|_| "The report window closed before printing finished".to_owned())?
}
