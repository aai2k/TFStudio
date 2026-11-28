//! The design the window has open: where it came from, whether it changed since, and
//! what an edit does to it. Nothing here touches Tauri, so it is tested on its own.

use crate::error::AppError;
use crate::view::{DesignEdit, DesignView, Edited};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tf_design::{Design, new_design_id};
use tf_materials::Catalogs;

/// The extension of a design file.
pub const DESIGN_EXTENSION: &str = "tfs";

/// The name a new design starts with.
const NEW_DESIGN_NAME: &str = "New Design";

struct OpenDesign {
    design: Design,
    /// The file it was opened from or last saved to.
    path: Option<PathBuf>,
    /// The design as it is on disk, to tell whether it has changed.
    saved: Design,
}

/// At most one design is open at a time.
#[derive(Default)]
pub struct Session {
    open: Option<OpenDesign>,
    /// The catalogs of this computer, which every design opened here resolves its
    /// catalog materials against.
    catalogs: Option<Arc<Catalogs>>,
}

/// A file name for `name`: the characters Windows does not allow in one are replaced
/// (`safeFileName` of the JavaScript app).
pub fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if "\\/:*?\"<>|".contains(c) || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    if trimmed.is_empty() {
        NEW_DESIGN_NAME.to_string()
    } else {
        trimmed.to_string()
    }
}

fn file_stem(path: &Path) -> String {
    path.file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default()
}

impl Session {
    fn view_of(open: &OpenDesign) -> DesignView {
        DesignView::of(
            &open.design,
            open.path.as_deref(),
            open.design != open.saved,
        )
    }

    /// The open design as the UI shows it.
    pub fn view(&self) -> Option<DesignView> {
        self.open.as_ref().map(Session::view_of)
    }

    /// The catalogs of this computer, which a design opened here resolves its catalog
    /// materials against; the open design takes them at once.
    pub fn set_catalogs(&mut self, catalogs: Arc<Catalogs>) {
        if let Some(open) = &mut self.open {
            open.design.catalogs = Some(catalogs.clone());
            open.saved.catalogs = Some(catalogs.clone());
        }
        self.catalogs = Some(catalogs);
    }

    /// The catalogs of this computer; none until [`Session::set_catalogs`] gives some.
    pub fn catalogs(&self) -> Option<&Arc<Catalogs>> {
        self.catalogs.as_ref()
    }

    /// Opens a bare substrate with no file behind it, in place of any open design.
    pub fn new_design(&mut self) -> DesignView {
        let mut design = Design::new(NEW_DESIGN_NAME);
        design.catalogs = self.catalogs.clone();
        self.open = Some(OpenDesign {
            saved: design.clone(),
            design,
            path: None,
        });
        self.view().expect("a design was just opened")
    }

    /// Opens the `.tfs` file at `path` in place of any open design. The design takes
    /// the name of its file when its own name is another one, and an id when the file
    /// has none, as the JavaScript app does when it lists the files of a folder. The
    /// file is not changed until the next save.
    pub fn open(&mut self, path: &Path) -> Result<DesignView, AppError> {
        let mut design = Design::read(path)?;
        let stem = file_stem(path);
        if safe_file_name(design.name()) != stem {
            design.name = Some(stem);
        }
        if design.id.is_none() {
            design.id = Some(new_design_id());
        }
        design.ensure_layer_ids();
        design.catalogs = self.catalogs.clone();
        self.open = Some(OpenDesign {
            saved: design.clone(),
            design,
            path: Some(path.to_path_buf()),
        });
        Ok(self.view().expect("a design was just opened"))
    }

    /// A copy of the open design, for a calculation that runs without holding the session.
    pub fn design(&self) -> Option<Design> {
        self.open.as_ref().map(|open| open.design.clone())
    }

    /// The file the open design is saved in, if it has one.
    pub fn path(&self) -> Option<&Path> {
        self.open.as_ref().and_then(|open| open.path.as_deref())
    }

    /// A file name to offer for the open design.
    pub fn suggested_file_name(&self) -> String {
        let name = self
            .open
            .as_ref()
            .map_or(NEW_DESIGN_NAME, |open| open.design.name());
        format!("{}.{DESIGN_EXTENSION}", safe_file_name(name))
    }

    /// Writes the design to the file it came from. A design with no file has to be
    /// saved with [`Session::save_as`].
    pub fn save(&mut self) -> Result<DesignView, AppError> {
        let open = self.open.as_mut().ok_or(AppError::NoDesign)?;
        let path = open.path.clone().ok_or(AppError::NoDesign)?;
        open.design.write(&path)?;
        open.saved = open.design.clone();
        Ok(Session::view_of(open))
    }

    /// Writes the design to `path`, which becomes its file, and names the design after it.
    pub fn save_as(&mut self, path: &Path) -> Result<DesignView, AppError> {
        let open = self.open.as_mut().ok_or(AppError::NoDesign)?;
        let mut named = open.design.clone();
        named.name = Some(file_stem(path));
        named.write(path)?;
        open.design = named;
        open.saved = open.design.clone();
        open.path = Some(path.to_path_buf());
        Ok(Session::view_of(open))
    }

    /// Writes the thicknesses a refinement found into the variable layers of the open design,
    /// as one edit (`Design::set_variable_thicknesses`).
    pub fn set_variable_thicknesses(&mut self, thicknesses_nm: &[f64]) -> Result<DesignView, AppError> {
        let open = self.open.as_mut().ok_or(AppError::NoDesign)?;
        open.design.set_variable_thicknesses(thicknesses_nm);
        Ok(Session::view_of(open))
    }

    /// Makes one edit to the open design. An edit that fails leaves the design as it was.
    pub fn apply(&mut self, edit: DesignEdit) -> Result<Edited, AppError> {
        let open = self.open.as_mut().ok_or(AppError::NoDesign)?;
        let mut edited = open.design.clone();
        let new_layer_id = apply_edit(&mut edited, edit)?;
        open.design = edited;
        Ok(Edited {
            design: Session::view_of(open),
            new_layer_id,
        })
    }
}

fn apply_edit(design: &mut Design, edit: DesignEdit) -> Result<Option<String>, AppError> {
    match edit {
        DesignEdit::AddLayer {
            side,
            display_index,
            follows,
        } => return Ok(Some(design.add_layer(side, display_index as usize, follows)?)),
        DesignEdit::RemoveLayers { side, ids } => {
            design.remove_layers(side, &ids);
        }
        DesignEdit::MoveLayer { side, id, delta } => {
            design.move_layer(side, &id, delta)?;
        }
        DesignEdit::SetLayerMaterial { side, id, material } => {
            design.set_layer_material(side, &id, &material)?
        }
        DesignEdit::SetLayerThickness {
            side,
            id,
            value,
            unit,
        } => design.set_layer_thickness(side, &id, value, unit)?,
        DesignEdit::SetLayerLocked { side, id, locked } => {
            design.set_layer_locked(side, &id, locked)?
        }
        DesignEdit::SetIncidentMedium { material } => design.set_incident_medium(&material)?,
        DesignEdit::SetSubstrateMaterial { material } => design.set_substrate_material(&material)?,
        DesignEdit::SetExitMedium { material } => design.set_exit_medium(&material)?,
        DesignEdit::SetSubstrateThickness { thickness_mm } => {
            design.set_substrate_thickness_mm(thickness_mm)?
        }
        DesignEdit::SetReferenceWavelength { wavelength_nm } => {
            design.set_reference_wavelength_nm(wavelength_nm)?
        }
        DesignEdit::SetSurfaceMode { mode } => design.set_surface_mode(mode),
        DesignEdit::SetIgnoreOtherSide { ignore } => design.set_ignore_other_side(ignore),
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::{Follows, Side, SurfaceMode, ThicknessUnit};

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../crates/tf-design/tests/data/designs")
            .join(name)
    }

    fn scratch(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("tf-app-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn nothing_is_open_at_first_and_edits_say_so() {
        let mut session = Session::default();
        assert!(session.view().is_none());
        let edit = DesignEdit::SetSurfaceMode {
            mode: SurfaceMode::Symmetric,
        };
        assert!(matches!(session.apply(edit), Err(AppError::NoDesign)));
        assert!(matches!(session.save(), Err(AppError::NoDesign)));
    }

    #[test]
    fn a_new_design_is_unchanged_until_it_is_edited() {
        let mut session = Session::default();
        let view = session.new_design();
        assert_eq!(view.name, "New Design");
        assert!(!view.changed && view.file_path.is_none());
        let edited = session
            .apply(DesignEdit::AddLayer {
                side: Side::Front,
                display_index: 0,
                follows: Follows::Above,
            })
            .unwrap();
        assert!(edited.design.changed);
        assert_eq!(edited.design.front_layers.len(), 1);
        assert_eq!(
            Some(edited.design.front_layers[0].id.clone()),
            edited.new_layer_id
        );
    }

    #[test]
    fn an_edit_that_changes_nothing_leaves_the_design_unchanged() {
        let mut session = Session::default();
        session.new_design();
        let edited = session
            .apply(DesignEdit::SetSurfaceMode {
                mode: SurfaceMode::FrontOnly,
            })
            .unwrap();
        assert!(!edited.design.changed);
    }

    #[test]
    fn a_failed_edit_leaves_the_design_as_it_was() {
        let mut session = Session::default();
        session.new_design();
        let before = session.view().unwrap();
        let result = session.apply(DesignEdit::SetReferenceWavelength { wavelength_nm: -3.0 });
        assert!(result.is_err());
        assert_eq!(session.view().unwrap(), before);
        let result = session.apply(DesignEdit::SetLayerLocked {
            side: Side::Front,
            id: "no such layer".to_string(),
            locked: true,
        });
        assert!(result.unwrap_err().to_string().contains("no such layer"));
    }

    #[test]
    fn refined_thicknesses_go_into_the_variable_layers_as_a_change() {
        let mut session = Session::default();
        assert!(matches!(session.set_variable_thicknesses(&[1.0]), Err(AppError::NoDesign)));
        session.new_design();
        session
            .apply(DesignEdit::AddLayer {
                side: Side::Front,
                display_index: 0,
                follows: Follows::Above,
            })
            .unwrap();
        let view = session.set_variable_thicknesses(&[123.0]).unwrap();
        assert!(view.changed);
        assert_eq!(session.design().unwrap().front_layers[0].thickness_nm(), 123.0);
    }

    #[test]
    fn opening_a_file_shows_its_layers_and_names_the_design_after_the_file() {
        let mut session = Session::default();
        let view = session.open(&fixture("library-substrate-and-coatings.tfs")).unwrap();
        assert_eq!(view.name, "library-substrate-and-coatings");
        assert!(!view.changed);
        assert!(view.file_path.unwrap().ends_with("library-substrate-and-coatings.tfs"));
        assert!(!view.front_layers.is_empty() || !view.back_layers.is_empty());
        let ids: Vec<&String> = view
            .front_layers
            .iter()
            .chain(&view.back_layers)
            .map(|l| &l.id)
            .collect();
        assert!(ids.iter().all(|id| !id.is_empty()));
    }

    #[test]
    fn a_file_without_layer_ids_is_opened_with_ids() {
        let mut session = Session::default();
        let view = session.open(&fixture("foreign-utf16-no-id.tfs")).unwrap();
        let ids: Vec<&String> = view.front_layers.iter().chain(&view.back_layers).map(|l| &l.id).collect();
        assert!(ids.iter().all(|id| !id.is_empty()));
    }

    #[test]
    fn a_file_that_will_not_open_leaves_the_open_design_alone() {
        let mut session = Session::default();
        session.new_design();
        let folder = scratch("bad");
        let bad = folder.join("bad.tfs");
        std::fs::write(&bad, "{ not json").unwrap();
        assert!(session.open(&bad).is_err());
        assert_eq!(session.view().unwrap().name, "New Design");
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn saving_writes_the_file_and_clears_the_changed_mark() {
        let folder = scratch("save");
        let path = folder.join("Coat.tfs");
        let mut session = Session::default();
        session.new_design();
        assert!(session.save().is_err(), "a design with no file needs Save as");
        session
            .apply(DesignEdit::AddLayer {
                side: Side::Front,
                display_index: 0,
                follows: Follows::Above,
            })
            .unwrap();
        let view = session.save_as(&path).unwrap();
        assert_eq!(view.name, "Coat");
        assert!(!view.changed);
        assert_eq!(session.path(), Some(path.as_path()));
        let read = Design::read(&path).unwrap();
        assert_eq!(read.name(), "Coat");
        assert_eq!(read.front_layers.len(), 1);
        // Saved again after another edit, to the same file.
        let edited = session
            .apply(DesignEdit::SetSubstrateThickness { thickness_mm: 3.0 })
            .unwrap();
        assert!(edited.design.changed);
        let view = session.save().unwrap();
        assert!(!view.changed);
        assert_eq!(Design::read(&path).unwrap().substrate_thickness_mm(), 3.0);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn file_names_are_safe_ones() {
        assert_eq!(safe_file_name("AR 400-700"), "AR 400-700");
        assert_eq!(safe_file_name("a/b:c*d"), "a_b_c_d");
        assert_eq!(safe_file_name("  "), "New Design");
        assert_eq!(safe_file_name("name."), "name");
        let mut session = Session::default();
        session.new_design();
        assert_eq!(session.suggested_file_name(), "New Design.tfs");
    }

    /// Every design of the JavaScript corpus, opened, edited and saved as a new file in
    /// `target/saved-designs/`. Nothing the edits do not touch is lost, and the files
    /// are what `tools/reference/saved_designs.mjs` has the JavaScript app read.
    #[test]
    fn every_corpus_design_survives_an_edit_and_a_save() {
        let folder = fixture("");
        let saved_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/saved-designs");
        let _ = std::fs::remove_dir_all(&saved_dir);
        std::fs::create_dir_all(&saved_dir).unwrap();
        let mut count = 0;
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|e| e != "tfs") {
                continue;
            }
            let original = Design::read(&path).unwrap();
            let mut session = Session::default();
            session.open(&path).unwrap();
            let added = session
                .apply(DesignEdit::AddLayer {
                    side: Side::Front,
                    display_index: 0,
                    follows: Follows::Below,
                })
                .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            session
                .apply(DesignEdit::SetLayerThickness {
                    side: Side::Front,
                    id: added.new_layer_id.unwrap(),
                    value: 123.4,
                    unit: ThicknessUnit::Nm,
                })
                .unwrap();
            session
                .apply(DesignEdit::SetSubstrateThickness { thickness_mm: 2.0 })
                .unwrap();
            let target = saved_dir.join(path.file_name().unwrap());
            session.save_as(&target).unwrap();

            let saved = Design::read(&target).unwrap();
            let name = path.display();
            assert_eq!(saved.other, original.other, "{name}: fields kept");
            assert_eq!(saved.materials, original.materials, "{name}: materials kept");
            assert_eq!(saved.substrate.other, original.substrate.other, "{name}");
            assert_eq!(saved.substrate_thickness_mm(), 2.0, "{name}");
            if original.surface_mode() != "symmetric" {
                assert_eq!(saved.back_layers, original.back_layers, "{name}: back coating kept");
            }
            // The layer the edit added is first in the table, so last in the stored front list.
            assert_eq!(saved.front_layers.len(), original.front_layers.len() + 1, "{name}");
            assert_eq!(saved.front_layers.last().unwrap().thickness_nm, Some(123.4), "{name}");
            assert_eq!(&saved.front_layers[..original.front_layers.len()], &original.front_layers[..], "{name}");
            count += 1;
        }
        assert!(count >= 28, "{count} designs");
    }

    #[test]
    fn thickness_and_material_edits_reach_the_view() {
        let mut session = Session::default();
        session.new_design();
        let added = session
            .apply(DesignEdit::AddLayer {
                side: Side::Front,
                display_index: 0,
                follows: Follows::Above,
            })
            .unwrap();
        let id = added.new_layer_id.unwrap();
        session
            .apply(DesignEdit::SetLayerMaterial {
                side: Side::Front,
                id: id.clone(),
                material: "builtin:MgF2".to_string(),
            })
            .unwrap();
        let edited = session
            .apply(DesignEdit::SetLayerThickness {
                side: Side::Front,
                id,
                value: 101.5,
                unit: ThicknessUnit::Nm,
            })
            .unwrap();
        let layer = &edited.design.front_layers[0];
        assert_eq!(layer.material.id, "builtin:MgF2");
        assert_eq!(layer.thickness_nm, 101.5);
    }
}
