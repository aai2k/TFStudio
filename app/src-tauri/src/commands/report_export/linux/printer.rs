use super::super::{BOTTOM, SIDE, TOP};
use gtk::{PageSetup, PaperSize, PrintSettings, Unit};
use std::path::PathBuf;
use tokio::sync::mpsc;
use webkit2gtk::{
    LoadEvent, PrintOperation, PrintOperationExt, SettingsExt, WebContext, WebView, WebViewExt,
};

/// GTK prints asynchronously to the file named by a URI.
struct Output(PathBuf);

impl Drop for Output {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(self.0.join("report.pdf"));
        let _ = std::fs::remove_dir(&self.0);
    }
}

pub(super) async fn to_pdf(
    html: &str,
    letter: bool,
    margins_only: bool,
) -> Result<Vec<u8>, String> {
    let dir = gtk::glib::mkdtemp_full(std::env::temp_dir().join("tfstudio-report-XXXXXX"), 0o700)
        .ok_or("Could not create a private directory for printing")?;
    let output = Output(dir);
    let path = output.0.join("report.pdf");
    let view = WebView::with_context(&WebContext::new_ephemeral());
    let settings = view.settings().ok_or("Missing report webview settings")?;
    settings.set_enable_javascript(false);
    settings.set_print_backgrounds(true);
    load(&view, html).await?;
    let operation = PrintOperation::new(&view);
    let settings = PrintSettings::new();
    settings.set_printer("Print to File");
    settings.set("output-file-format", Some("pdf"));
    let uri = gtk::glib::filename_to_uri(&path, None).map_err(|e| e.to_string())?;
    settings.set("output-uri", Some(uri.as_str()));
    operation.set_print_settings(&settings);
    operation.set_page_setup(&page_setup(letter, margins_only));
    let (send, mut recv) = mpsc::unbounded_channel();
    let fail = send.clone();
    operation.connect_failed(move |_, error| {
        let _ = fail.send(Err(error.to_string()));
    });
    operation.connect_finished(move |_| {
        let _ = send.send(Ok(()));
    });
    operation.print();
    recv.recv().await.ok_or("The report printer closed")??;
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if !bytes.starts_with(b"%PDF-") {
        return Err("The printer returned no PDF".to_owned());
    }
    Ok(bytes)
}

async fn load(view: &WebView, html: &str) -> Result<(), String> {
    let (send, mut recv) = mpsc::unbounded_channel();
    let fail = send.clone();
    view.connect_load_failed(move |_, _, _, error| {
        let _ = fail.send(Err(error.to_string()));
        false
    });
    view.connect_load_changed(move |_, event| {
        if event == LoadEvent::Finished {
            let _ = send.send(Ok(()));
        }
    });
    view.load_html(html, None);
    recv.recv()
        .await
        .ok_or("The report window closed while loading")?
}

fn page_setup(letter: bool, margins_only: bool) -> PageSetup {
    let setup = PageSetup::new();
    setup.set_paper_size(&PaperSize::new(Some(if letter {
        "na_letter"
    } else {
        "iso_a4"
    })));
    let (top, bottom, side) = if margins_only {
        (0.0, 0.0, 0.0)
    } else {
        (TOP, BOTTOM, SIDE)
    };
    setup.set_top_margin(top, Unit::Inch);
    setup.set_bottom_margin(bottom, Unit::Inch);
    setup.set_left_margin(side, Unit::Inch);
    setup.set_right_margin(side, Unit::Inch);
    setup
}
