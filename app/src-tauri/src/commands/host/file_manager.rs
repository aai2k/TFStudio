use gtk::gio::{self, prelude::FileExt};
use gtk::glib::variant::ToVariant;
use std::{io, path::Path, process::Command};

pub(super) fn reveal(path: &Path, select: bool) -> io::Result<()> {
    reveal_using(path, select, show_item, |directory| {
        Command::new("xdg-open").arg(directory).spawn().map(|_| ())
    })
}

fn reveal_using(
    path: &Path,
    select: bool,
    show_item: impl FnOnce(&Path) -> bool,
    open_directory: impl FnOnce(&Path) -> io::Result<()>,
) -> io::Result<()> {
    if select {
        if show_item(path) {
            return Ok(());
        }
        open_directory(path.parent().unwrap_or(path))
    } else {
        open_directory(path)
    }
}

fn show_item(path: &Path) -> bool {
    const FILE_MANAGER: &str = "org.freedesktop.FileManager1";
    let uri = gio::File::for_path(path).uri();
    let parameters = (vec![uri.as_str()], "").to_variant();
    gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)
        .and_then(|connection| {
            connection.call_sync(
                Some(FILE_MANAGER),
                "/org/freedesktop/FileManager1",
                FILE_MANAGER,
                "ShowItems",
                Some(&parameters),
                None,
                gio::DBusCallFlags::NONE,
                2000,
                gio::Cancellable::NONE,
            )
        })
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_the_exact_file_and_falls_back_to_its_parent_when_selection_fails() {
        let path = Path::new("/Projects/High reflectors/Réflecteur, A.tfs");
        for handled in [true, false] {
            let mut opened = None;
            reveal_using(
                path,
                true,
                |item| {
                    assert_eq!(item, path);
                    handled
                },
                |directory| {
                    opened = Some(directory.to_owned());
                    Ok(())
                },
            )
            .unwrap();
            assert_eq!(opened.as_deref(), if handled { None } else { path.parent() });
        }
    }

    #[test]
    fn opens_a_folder_directly() {
        let path = Path::new("/Projects/High reflectors");
        reveal_using(path, false, |_| panic!("no file selected"), |directory| {
            assert_eq!(directory, path);
            Ok(())
        })
        .unwrap();
    }
}
