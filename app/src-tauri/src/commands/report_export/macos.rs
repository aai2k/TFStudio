//! Print report HTML using the macOS WebKit print operation.
use super::{BOTTOM, PrintOptions, SIDE, TOP};
use objc2::rc::Retained;
use objc2::runtime::{Bool, NSObject, ProtocolObject};
use objc2::{DefinedClass, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob, NSPrintingPaginationMode,
};
use objc2_foundation::{NSSize, NSString, NSURL};
use objc2_web_kit::WKWebView;
use ring::rand::{SecureRandom, SystemRandom};
use std::cell::Cell;
use std::ffi::c_void;
use std::fs;
use std::os::unix::fs::DirBuilderExt;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tokio::sync::{mpsc, oneshot};

const BLANK: &str = "about:blank";
const WINDOW_TIMEOUT: Duration = Duration::from_secs(60);
static PRINT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

type PrintDone = oneshot::Sender<Result<(), String>>;
type PrintState = (Retained<NSPrintOperation>, PrintDone);

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Cell<Option<PrintState>>]
    struct TFStudioPrintCompletion;

    impl TFStudioPrintCompletion {
        #[unsafe(method(tfStudioPrintDidRun:success:contextInfo:))]
        fn did_run(&self, _operation: &NSPrintOperation, success: Bool, context: *mut c_void) {
            // SAFETY: AppKit returns the retained delegate pointer once, on completion.
            let _retained = unsafe { Retained::<Self>::from_raw(context.cast()) };
            if let Some((_operation, completed)) = self.ivars().take() {
                let result = if success.as_bool() {
                    Ok(())
                } else {
                    Err("Could not export the report as a PDF".into())
                };
                let _ = completed.send(result);
            }
        }
    }
);

struct Output(PathBuf);

impl Drop for Output {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub(super) async fn print_html(
    app: &AppHandle,
    html: String,
    options: &PrintOptions,
    margins_only: bool,
) -> Result<Vec<u8>, String> {
    let _printing = PRINT_LOCK.lock().await;
    let mut random = [0u8; 16];
    SystemRandom::new()
        .fill(&mut random)
        .map_err(|_| "Could not choose a private location for printing")?;
    let label = format!("tfstudio-report-{}", hex::encode(random));
    let path = std::env::temp_dir().join(&label);
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&path)
        .map_err(|error| error.to_string())?;
    let output = Output(path);
    let directory = fs::canonicalize(&output.0).map_err(|error| error.to_string())?;
    let page = directory.join("report.html");
    let pdf = directory.join("report.pdf");
    fs::write(&page, html).map_err(|error| error.to_string())?;
    let page_url = Url::from_file_path(page).map_err(|_| "Invalid report HTML path")?;
    let pdf_url = Url::from_file_path(&pdf).map_err(|_| "Invalid report PDF path")?;
    let allowed = page_url.clone();
    let expected = page_url.clone();
    let (page_event, mut loaded) = mpsc::unbounded_channel();
    let finished = page_event.clone();
    let (width, height) = options.inches();
    let window = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::External(BLANK.parse().expect("blank URL")),
    )
    .visible(false)
    .focused(false)
    .incognito(true)
    .inner_size(width * 96.0, height * 96.0)
    .on_navigation(move |url| url.as_str() == BLANK || url == &allowed)
    .on_page_load(move |_, page| {
        if page.event() == PageLoadEvent::Finished && page.url() == &expected {
            let _ = finished.send(Ok(()));
        }
    })
    .build()
    .map_err(|error| error.to_string())?;
    let result = async {
        window
            .with_webview(move |webview| {
                let request = NSURL::URLWithString(&NSString::from_str(page_url.as_str()))
                    .and_then(|url| {
                        // SAFETY: Tauri calls this on the UI thread with its live WKWebView.
                        // The file URL grants access to the report HTML only.
                        unsafe {
                            let view = &*webview.inner().cast::<WKWebView>();
                            view.loadFileURL_allowingReadAccessToURL(&url, &url)
                        }
                    });
                if request.is_none() {
                    let _ = page_event.send(Err("Could not load the report for printing"));
                }
            })
            .map_err(|error| error.to_string())?;
        tokio::time::timeout(WINDOW_TIMEOUT, loaded.recv())
            .await
            .map_err(|_| "The report did not load for printing")?
            .ok_or("The report window closed while loading")??;
        let (done, printed) = oneshot::channel();
        window
            .with_webview(move |webview| {
                // SAFETY: This callback borrows the live WKWebView on the UI thread.
                let view = unsafe { &*webview.inner().cast::<WKWebView>() };
                start_printing(view, &pdf_url, (width, height), margins_only, done);
            })
            .map_err(|error| error.to_string())?;
        printed
            .await
            .map_err(|_| "The report printer closed".to_owned())?
    }
    .await;
    close_window(&window).await;
    result?;
    let bytes = fs::read(pdf).map_err(|error| error.to_string())?;
    if !bytes.starts_with(b"%PDF-") {
        return Err("The printer returned no PDF".into());
    }
    Ok(bytes)
}

async fn close_window(window: &WebviewWindow) {
    let (closed, destroyed) = oneshot::channel();
    let closed = Mutex::new(Some(closed));
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed)
            && let Some(closed) = closed.lock().expect("print window close lock").take()
        {
            let _ = closed.send(());
        }
    });
    // Tao uses the NSWindow address as its ID. Let Tauri handle Destroyed before creating
    // another print window, so a reused address cannot be associated with the old event.
    if window.destroy().is_ok() {
        let _ = tokio::time::timeout(WINDOW_TIMEOUT, destroyed).await;
    }
}

fn start_printing(
    view: &WKWebView,
    url: &Url,
    size: (f64, f64),
    margins_only: bool,
    completed: PrintDone,
) {
    let prepared = view
        .window()
        .ok_or_else(|| "The report window closed before printing".to_owned())
        .and_then(|window| pdf_operation(view, url, size, margins_only).map(|op| (window, op)));
    let (window, operation) = match prepared {
        Ok(prepared) => prepared,
        Err(error) => {
            let _ = completed.send(Err(error));
            return;
        }
    };
    if let Some(print_view) = operation.view() {
        print_view.setFrame(view.bounds());
    }
    operation.setShowsPrintPanel(false);
    operation.setShowsProgressPanel(false);
    let delegate = TFStudioPrintCompletion::alloc(view.mtm())
        .set_ivars(Cell::new(Some((operation.clone(), completed))));
    // SAFETY: The completion delegate uses NSObject's initializer and the print callback
    // signature required by AppKit. Retain the delegate until AppKit returns its context pointer.
    unsafe {
        let delegate: Retained<TFStudioPrintCompletion> = msg_send![super(delegate), init];
        let context = Retained::into_raw(delegate.clone()).cast();
        // WebKit paginates on the app thread while AppKit prints on its printing thread.
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            &window,
            Some(&delegate),
            Some(sel!(tfStudioPrintDidRun:success:contextInfo:)),
            context,
        );
    }
}

fn pdf_operation(
    view: &WKWebView,
    url: &Url,
    (width, height): (f64, f64),
    margins_only: bool,
) -> Result<Retained<NSPrintOperation>, String> {
    let destination = NSURL::URLWithString(&NSString::from_str(url.as_str()))
        .ok_or("Invalid report PDF destination")?;
    let info = NSPrintInfo::new();
    info.setPaperSize(NSSize::new(width * 72.0, height * 72.0));
    let (top, bottom, side) = if margins_only {
        (0.0, 0.0, 0.0)
    } else {
        (TOP, BOTTOM, SIDE)
    };
    info.setTopMargin(top * 72.0);
    info.setBottomMargin(bottom * 72.0);
    info.setLeftMargin(side * 72.0);
    info.setRightMargin(side * 72.0);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
    // SAFETY: AppKit expects an NSURL for the save destination. WebKit's print operation
    // can return nil if the loaded page cannot be printed.
    let operation: Option<Retained<NSPrintOperation>> = unsafe {
        info.setJobDisposition(NSPrintSaveJob);
        info.dictionary()
            .setObject_forKey(&destination, ProtocolObject::from_ref(NSPrintJobSavingURL));
        msg_send![view, printOperationWithPrintInfo: &*info]
    };
    operation.ok_or_else(|| "This report could not be printed".to_owned())
}
