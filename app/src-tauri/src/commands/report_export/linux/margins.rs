use super::super::{BOTTOM, PrintOptions, TOP, offline_html};
use lopdf::{Document, Object, Stream, dictionary};
use std::fmt::Write;

/// WebKit's GTK printer does not render CSS page margin boxes. These separate sheets
/// use the same header and footer HTML as the Report window, including translated page counts.
pub(super) fn numbered_html(options: &PrintOptions, pages: usize) -> String {
    let (width, height) = options.inches();
    let mut html = format!(
        r#"<!DOCTYPE html><html><head><meta charset="utf-8"><style>
        @page {{ size: {width}in {height}in; margin: 0; }}
        * {{ box-sizing: border-box }} html,body {{ margin:0; padding:0 }}
        section {{ position:relative; width:{width}in; height:1px; break-before:page }}
        section:first-child {{ break-before:auto }}
        header,footer {{ position:absolute; left:0; right:0; }}
        header {{ top:5mm }} footer {{ top:calc({height}in - 5mm); transform:translateY(-100%) }}
        </style></head><body>"#
    );
    for page in 1..=pages {
        let numbered = |template: &str| {
            template
                .replace(r#"<span class="pageNumber"></span>"#, &page.to_string())
                .replace(r#"<span class="totalPages"></span>"#, &pages.to_string())
        };
        write!(
            html,
            "<section><header>{}</header><footer>{}</footer></section>",
            numbered(&options.header),
            numbered(&options.footer)
        )
        .expect("writing to a string");
    }
    html.push_str("</body></html>");
    offline_html(&html)
}

pub(super) fn add(body: &mut Document, printed: &[u8]) -> lopdf::Result<Vec<u8>> {
    let mut margins = Document::load_mem(printed)?;
    margins.renumber_objects_with(body.max_id + 1);
    let sheets = margins.get_pages();
    let pages = body.get_pages();
    if sheets.len() != pages.len() {
        return Err(lopdf::Error::Syntax(
            "Could not match running headers to the report pages".into(),
        ));
    }
    // Keep all font, image and other resources referenced by the margin sheets.
    body.max_id = margins.max_id;
    for (&n, &page) in &pages {
        let sheet = sheets[&n];
        let dict = margins.get_dictionary(sheet)?;
        let bounds = dict.get(b"MediaBox")?.clone();
        let resources = dict.get(b"Resources")?.clone();
        let form = Stream::new(
            dictionary! {
                "Type" => "XObject", "Subtype" => "Form", "BBox" => bounds.clone(), "Resources" => resources,
            },
            margins.get_page_content(sheet),
        );
        let form = body.add_object(form);
        body.add_xobject(page, b"TFReportMargins".to_vec(), form)?;
        let box_ = bounds.as_array()?;
        let (w, h) = (box_[2].as_float()? as f64, box_[3].as_float()? as f64);
        let top = TOP * 72.0;
        let bottom = BOTTOM * 72.0;
        let mut contents = vec![Object::Reference(
            body.add_object(Stream::new(dictionary! {}, b"q\n".to_vec())),
        )];
        contents.extend(
            body.get_page_contents(page)
                .into_iter()
                .map(Object::Reference),
        );
        let draw = format!(
            "Q\nq\n0 0 {w} {bottom} re\n0 {} {w} {top} re\nW n\n/TFReportMargins Do\nQ\n",
            h - top
        );
        contents.push(Object::Reference(
            body.add_object(Stream::new(dictionary! {}, draw.into_bytes())),
        ));
        body.get_dictionary_mut(page)?
            .set("Contents", Object::Array(contents));
    }
    body.objects.append(&mut margins.objects);
    body.prune_objects();
    let mut pdf = Vec::new();
    body.save_to(&mut pdf)?;
    Ok(pdf)
}
