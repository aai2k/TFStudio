//! The design as the UI sees it, and the edits it asks for. These types cross into
//! TypeScript: `npm run types` writes their definitions to `app/src/backend/types/`.
//!
//! Layers are listed in table order, the one touching the substrate first, for both
//! coatings. The UI never needs to know that the file stores the front coating the
//! other way round.

use serde::{Deserialize, Serialize};
use std::path::Path;
use tf_design::{Design, DormantReason, Follows, Layer, Side, SurfaceMode, ThicknessUnit};
use tf_materials::{Catalogs, GROUPS, Library};
use ts_rs::TS;

/// Wavelengths in nm at which a substrate with no k at all is recognised as one whose
/// absorption is not modelled (`materialHasNoK`).
const NO_K_TEST_WAVELENGTHS_NM: [f64; 6] = [350.0, 400.0, 500.0, 600.0, 700.0, 800.0];

/// A material a design names: the id the file holds and the name shown for it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MaterialRef {
    pub id: String,
    pub name: String,
    /// `#rrggbb`, when the material's definition gives one.
    pub color: Option<String>,
    /// The design does not hold a definition of this material, so nothing can be
    /// computed with it.
    pub missing: bool,
}

/// One layer row.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LayerView {
    pub id: String,
    pub material: MaterialRef,
    /// Physical thickness in nm.
    pub thickness_nm: f64,
    /// Optical thickness `n d` in nm, at the reference wavelength. `None`, and so for
    /// the two after it, where the material has no index there.
    pub optical_thickness_nm: Option<f64>,
    /// Thickness in quarter waves `4 n d / λ0`.
    pub quarter_waves: Option<f64>,
    /// Thickness in full waves `n d / λ0`.
    pub full_waves: Option<f64>,
    pub locked: bool,
}

/// The coating the editor will not edit and the reason.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DormantView {
    pub side: Side,
    pub reason: DormantReason,
}

/// The open design.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DesignView {
    pub name: String,
    /// The file the design was opened from or last saved to, if any.
    pub file_path: Option<String>,
    /// Edited since it was opened or saved.
    pub changed: bool,
    pub incident_medium: MaterialRef,
    pub substrate_material: MaterialRef,
    /// Substrate thickness in mm.
    pub substrate_thickness_mm: f64,
    pub exit_medium: MaterialRef,
    /// Wavelength in nm that optical and quarter-wave thicknesses refer to.
    pub reference_wavelength_nm: f64,
    pub surface_mode: SurfaceMode,
    pub ignore_other_side: bool,
    pub dormant: Option<DormantView>,
    pub front_layers: Vec<LayerView>,
    pub back_layers: Vec<LayerView>,
    /// The substrate's k is 0 across the visible, so its absorption is not modelled.
    pub substrate_has_no_k: bool,
}

/// One entry of the material list.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MaterialInfo {
    /// The id a design holds for it, `builtin:` and the library's id.
    pub id: String,
    pub name: String,
    /// `#rrggbb`.
    pub color: String,
    pub group: String,
}

/// The materials the library offers, grouped as the library groups them.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MaterialList {
    pub groups: Vec<String>,
    pub materials: Vec<MaterialInfo>,
}

/// What the app holds when the UI first asks: the design a command line file opened,
/// or why it could not.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Startup {
    pub design: Option<DesignView>,
    pub error: Option<String>,
}

/// An edit to the open design. Layers are named by id; a table row is counted from
/// the substrate.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum DesignEdit {
    AddLayer {
        side: Side,
        display_index: u32,
        follows: Follows,
    },
    RemoveLayers {
        side: Side,
        ids: Vec<String>,
    },
    /// One row up (`delta` -1) or down (+1) in the table.
    MoveLayer {
        side: Side,
        id: String,
        delta: i32,
    },
    SetLayerMaterial {
        side: Side,
        id: String,
        material: String,
    },
    SetLayerThickness {
        side: Side,
        id: String,
        value: f64,
        unit: ThicknessUnit,
    },
    SetLayerLocked {
        side: Side,
        id: String,
        locked: bool,
    },
    SetIncidentMedium {
        material: String,
    },
    SetSubstrateMaterial {
        material: String,
    },
    SetExitMedium {
        material: String,
    },
    SetSubstrateThickness {
        thickness_mm: f64,
    },
    /// Layers keep their quarter waves.
    SetReferenceWavelength {
        wavelength_nm: f64,
    },
    SetSurfaceMode {
        mode: SurfaceMode,
    },
    SetIgnoreOtherSide {
        ignore: bool,
    },
}

/// The design after an edit, and the layer the edit made, if it made one.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Edited {
    pub design: DesignView,
    pub new_layer_id: Option<String>,
}

pub(crate) fn material_ref(design: &Design, id: &str) -> MaterialRef {
    match design.material(id) {
        Ok(material) => MaterialRef {
            id: id.to_string(),
            name: material.name().to_string(),
            color: Some(material.display_color()),
            missing: false,
        },
        Err(_) => MaterialRef {
            id: id.to_string(),
            name: id.to_string(),
            color: None,
            missing: true,
        },
    }
}

fn layer_view(design: &Design, layer: &Layer) -> LayerView {
    LayerView {
        id: layer.id.clone().unwrap_or_default(),
        material: material_ref(design, layer.material.as_deref().unwrap_or("")),
        thickness_nm: layer.thickness_nm(),
        optical_thickness_nm: design.thickness_in(layer, ThicknessUnit::Ot),
        quarter_waves: design.thickness_in(layer, ThicknessUnit::Qwot),
        full_waves: design.thickness_in(layer, ThicknessUnit::Fwot),
        locked: layer.locked == Some(true),
    }
}

fn surface_mode_of(design: &Design) -> SurfaceMode {
    match design.surface_mode() {
        "back_only" => SurfaceMode::BackOnly,
        "both_independent" => SurfaceMode::BothIndependent,
        "symmetric" => SurfaceMode::Symmetric,
        _ => SurfaceMode::FrontOnly,
    }
}

fn substrate_has_no_k(design: &Design) -> bool {
    design.material(&design.substrate.material).is_ok_and(|m| {
        NO_K_TEST_WAVELENGTHS_NM
            .iter()
            .all(|&wavelength_nm| m.nk(wavelength_nm).k == 0.0)
    })
}

impl DesignView {
    pub fn of(design: &Design, path: Option<&Path>, changed: bool) -> DesignView {
        let layers = |side| {
            design
                .table_layers(side)
                .into_iter()
                .map(|layer| layer_view(design, layer))
                .collect()
        };
        DesignView {
            name: design.name().to_string(),
            file_path: path.map(|p| p.display().to_string()),
            changed,
            incident_medium: material_ref(design, design.incident_medium()),
            substrate_material: material_ref(design, &design.substrate.material),
            substrate_thickness_mm: design.substrate_thickness_mm(),
            exit_medium: material_ref(design, design.exit_medium()),
            reference_wavelength_nm: design.reference_wavelength_nm(),
            surface_mode: surface_mode_of(design),
            ignore_other_side: design.ignores_other_side(),
            dormant: design
                .dormant_side()
                .map(|(side, reason)| DormantView { side, reason }),
            front_layers: layers(Side::Front),
            back_layers: layers(Side::Back),
            substrate_has_no_k: substrate_has_no_k(design),
        }
    }
}

impl MaterialList {
    /// The built-in library in the order it lists its materials, under `builtin:` ids.
    pub fn builtin() -> MaterialList {
        let materials = Library::builtin()
            .materials()
            .iter()
            .map(|material| {
                let record = material.record();
                MaterialInfo {
                    id: format!("builtin:{}", material.id()),
                    name: material.name().to_string(),
                    color: material.display_color(),
                    group: record.group.clone().unwrap_or_default(),
                }
            })
            .collect();
        MaterialList {
            groups: GROUPS.iter().map(|group| (*group).to_string()).collect(),
            materials,
        }
    }

    /// The built-in library followed by the materials of each catalog of this computer,
    /// a group to a catalog under the catalog's name, under `catalogId:materialId` ids.
    /// A material that gives no optical constants is left out, as a design cannot compute
    /// with it. The picker finds a material's group by name, so a catalog whose name is
    /// taken already by a group or an earlier catalog is listed as `name (id)`.
    pub fn with_catalogs(catalogs: Option<&Catalogs>) -> MaterialList {
        let mut list = MaterialList::builtin();
        for catalog in catalogs.map(Catalogs::list).unwrap_or_default() {
            let group = if list.groups.contains(&catalog.name) {
                format!("{} ({})", catalog.name, catalog.id)
            } else {
                catalog.name.clone()
            };
            let before = list.materials.len();
            for (key, _) in catalog.materials() {
                let Some(material) = catalog.material(key) else {
                    continue;
                };
                list.materials.push(MaterialInfo {
                    id: format!("{}:{key}", catalog.id),
                    name: material.name().to_string(),
                    color: material.display_color(),
                    group: group.clone(),
                });
            }
            if list.materials.len() > before {
                list.groups.push(group);
            }
        }
        list
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_material_list_has_the_library_under_builtin_ids() {
        let list = MaterialList::builtin();
        assert_eq!(list.materials.len(), Library::builtin().materials().len());
        assert_eq!(list.materials[0].id, "builtin:Air");
        assert!(list.materials.iter().all(|m| m.color.starts_with('#')));
        assert!(
            list.materials
                .iter()
                .all(|m| list.groups.contains(&m.group)),
            "every material is in a listed group"
        );
        let design = Design::new("x");
        for material in &list.materials {
            assert!(design.material(&material.id).is_ok(), "{}", material.id);
        }
    }

    #[test]
    fn a_design_view_lists_both_coatings_from_the_substrate_out() {
        let mut design = Design::new("View");
        design.front_layers = vec![Layer::new("builtin:SiO2", 92.0), Layer::new("builtin:TiO2", 55.0)];
        design.back_layers = vec![Layer::new("builtin:MgF2", 99.0)];
        let view = DesignView::of(&design, None, false);
        assert_eq!(view.front_layers[0].material.id, "builtin:TiO2");
        assert_eq!(view.front_layers[1].material.name, "SiO2 (Fused Silica)");
        assert_eq!(view.front_layers[1].material.color.as_deref(), Some("#00a5c8"));
        assert_eq!(view.back_layers[0].thickness_nm, 99.0);
        let n = design.index_at_reference("builtin:TiO2");
        let layer = &view.front_layers[0];
        assert_eq!(layer.optical_thickness_nm, Some(n * 55.0));
        assert_eq!(layer.quarter_waves, Some(4.0 * n * 55.0 / 550.0));
        assert_eq!(layer.full_waves, Some(n * 55.0 / 550.0));
        assert!(view.dormant.is_some());
        assert!(!view.changed && view.file_path.is_none());
    }

    #[test]
    fn a_missing_material_is_marked_and_has_no_optical_thickness() {
        let mut design = Design::new("View");
        design.front_layers = vec![Layer::new("user:Gone", 50.0)];
        let layer = &DesignView::of(&design, None, false).front_layers[0];
        assert!(layer.material.missing);
        assert_eq!(layer.material.name, "user:Gone");
        assert_eq!(layer.optical_thickness_nm, None);
        assert_eq!(layer.thickness_nm, 50.0);
    }

    #[test]
    fn a_substrate_with_no_k_data_is_flagged() {
        let mut design = Design::new("View");
        // Air is a formula with no k table: its absorption is not modelled.
        design.substrate.material = "builtin:Air".to_string();
        assert!(DesignView::of(&design, None, false).substrate_has_no_k);
        for material in ["builtin:Au", "builtin:BK7"] {
            design.substrate.material = material.to_string();
            assert!(!DesignView::of(&design, None, false).substrate_has_no_k, "{material}");
        }
    }

    #[test]
    fn edits_are_read_from_the_json_the_ui_sends() {
        let edit: DesignEdit = serde_json::from_str(
            r#"{"kind":"setLayerThickness","side":"front","id":"l-1","value":2.5,"unit":"QWOT"}"#,
        )
        .unwrap();
        assert_eq!(
            edit,
            DesignEdit::SetLayerThickness {
                side: Side::Front,
                id: "l-1".to_string(),
                value: 2.5,
                unit: ThicknessUnit::Qwot,
            }
        );
        let edit: DesignEdit = serde_json::from_str(
            r#"{"kind":"addLayer","side":"back","displayIndex":3,"follows":"above"}"#,
        )
        .unwrap();
        assert_eq!(
            edit,
            DesignEdit::AddLayer {
                side: Side::Back,
                display_index: 3,
                follows: Follows::Above
            }
        );
    }
}
