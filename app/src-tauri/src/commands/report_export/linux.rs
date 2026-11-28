//! WebKit prints the report and its running text. Only the top and bottom margins from
//! the numbered pages are added to the body, leaving its SVG artwork and text intact.
mod margins;
mod printer;

use super::PrintOptions;
use tauri::AppHandle;

pub(super) async fn print_report(
    app: &AppHandle,
    html: String,
    options: &PrintOptions,
) -> Result<Vec<u8>, String> {
    let body = print_html(app, html, options.letter, false).await?;
    if !options.has_running_text() {
        return Ok(body);
    }
    let mut document = lopdf::Document::load_mem(&body).map_err(|e| e.to_string())?;
    let pages = document.get_pages().len();
    if pages == 0 {
        return Err("The report has no printable pages".into());
    }
    let html = margins::numbered_html(options, pages);
    let printed = print_html(app, html, options.letter, true).await?;
    margins::add(&mut document, &printed).map_err(|error| error.to_string())
}

async fn print_html(
    app: &AppHandle,
    html: String,
    letter: bool,
    margins_only: bool,
) -> Result<Vec<u8>, String> {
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
