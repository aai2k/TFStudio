//! Design Editor operations. Layer IDs are unique, and the back coating of a
//! symmetric design is the mirror of the front.
//!
//! # Table order
//!
//! The Design Editor lists the layers of both coatings with the one touching the
//! substrate first. For the back coating that is the stored order. The front coating is
//! stored from the incident medium inward, so its table is the stored list reversed.
//! A `display_index` in this module counts in table order, from the substrate.

use crate::design::{Design, Layer, new_layer_id};
use crate::error::DesignError;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Upper limit on one layer's thickness in nm, a guard against a stray entry such as
/// 9999999999 corrupting the calculation. It is not a physical bound.
pub const MAX_THICKNESS_NM: f64 = 1e6;

/// The material a stack starts from for a layer of high index: the Stack Formula's H.
const HIGH_MATERIAL: &str = "builtin:TiO2";
/// The material a stack starts from for a layer of low index: the Stack Formula's L.
const LOW_MATERIAL: &str = "builtin:SiO2";
/// The back layer made from front layer `x` of a symmetric design has the id `b-x`.
const MIRROR_ID_PREFIX: &str = "b-";

/// A coating of the part.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Front,
    Back,
}

/// How a thickness is written: physical `d`, optical thickness `n d`, quarter waves
/// `4 n d / λ0` or full waves `n d / λ0`, with n at the reference wavelength λ0
/// (Macleod, Thin-Film Optical Filters, Section 3.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ThicknessUnit {
    #[serde(rename = "nm")]
    Nm,
    #[serde(rename = "OT")]
    Ot,
    #[serde(rename = "QWOT")]
    Qwot,
    #[serde(rename = "FWOT")]
    Fwot,
}

/// Which neighbour of a new row the stack is carried on from: `Above` for a layer
/// added below a row, `Below` for one added above a row.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Follows {
    Above,
    Below,
}

/// Which coatings the optimizers work on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SurfaceMode {
    FrontOnly,
    BackOnly,
    BothIndependent,
    Symmetric,
}

impl SurfaceMode {
    /// The value the file holds.
    pub fn as_str(self) -> &'static str {
        match self {
            SurfaceMode::FrontOnly => "front_only",
            SurfaceMode::BackOnly => "back_only",
            SurfaceMode::BothIndependent => "both_independent",
            SurfaceMode::Symmetric => "symmetric",
        }
    }
}

/// Why a coating is not editable.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum DormantReason {
    /// The back mirrors the front, so the front is the one to edit.
    Symmetric,
    /// The coating is outside the evaluation: "Ignore other side" is on.
    Ignored,
}

impl Side {
    /// Whether the table shows the layers of this side in the reverse of the order
    /// they are stored in.
    fn table_reverses_storage(self) -> bool {
        self == Side::Front
    }
}

impl Design {
    /// The layers of one coating in stored order.
    pub fn layers(&self, side: Side) -> &[Layer] {
        match side {
            Side::Front => &self.front_layers,
            Side::Back => &self.back_layers,
        }
    }

    fn layers_mut(&mut self, side: Side) -> &mut Vec<Layer> {
        match side {
            Side::Front => &mut self.front_layers,
            Side::Back => &mut self.back_layers,
        }
    }

    /// The layers of one coating in table order, the one touching the substrate first.
    pub fn table_layers(&self, side: Side) -> Vec<&Layer> {
        let layers = self.layers(side);
        if side.table_reverses_storage() {
            layers.iter().rev().collect()
        } else {
            layers.iter().collect()
        }
    }

    /// Where a layer at table row `display_index` sits in the stored list.
    fn storage_position(&self, side: Side, display_index: usize) -> usize {
        let len = self.layers(side).len();
        if side.table_reverses_storage() {
            len - display_index
        } else {
            display_index
        }
    }

    fn layer_position(&self, side: Side, id: &str) -> Result<usize, DesignError> {
        self.layers(side)
            .iter()
            .position(|layer| layer.id.as_deref() == Some(id))
            .ok_or_else(|| DesignError::NoSuchLayer { id: id.to_string() })
    }

    /// n of material `id` at the reference wavelength, NaN where the material is
    /// unresolved or has no index there.
    pub fn index_at_reference(&self, id: &str) -> f64 {
        self.material(id)
            .map_or(f64::NAN, |m| m.nk(self.reference_wavelength_nm()).n)
    }

    /// A thickness in the layer's own nm expressed in `unit` at the reference
    /// wavelength (`nmToUnit`): `None` where an optical unit has no index to use.
    pub fn thickness_in(&self, layer: &Layer, unit: ThicknessUnit) -> Option<f64> {
        let d = layer.thickness_nm();
        let reference = self.reference_wavelength_nm();
        let n = || {
            Some(self.index_at_reference(layer.material.as_deref().unwrap_or("")))
                .filter(|n| n.is_finite())
        };
        match unit {
            ThicknessUnit::Nm => Some(d),
            ThicknessUnit::Ot => n().map(|n| n * d),
            ThicknessUnit::Qwot => n().map(|n| 4.0 * n * d / reference),
            ThicknessUnit::Fwot => n().map(|n| n * d / reference),
        }
    }

    /// The physical thickness in nm that `value` in `unit` stands for at layer
    /// material `material` (`thicknessEntryToNm`): refused when it is negative or not
    /// a number, or when an optical unit has no index to convert with; cut to
    /// [`MAX_THICKNESS_NM`].
    fn thickness_from(
        &self,
        material: &str,
        value: f64,
        unit: ThicknessUnit,
    ) -> Result<f64, DesignError> {
        let invalid = || DesignError::InvalidValue { what: "thickness" };
        if !value.is_finite() || value < 0.0 {
            return Err(invalid());
        }
        let reference = self.reference_wavelength_nm();
        let nm = match unit {
            ThicknessUnit::Nm => value,
            optical => {
                let n = self.index_at_reference(material);
                if n.is_nan() {
                    return Err(invalid());
                }
                // A non-physical index leaves the value as typed.
                if n > 0.0 {
                    match optical {
                        ThicknessUnit::Ot => value / n,
                        ThicknessUnit::Qwot => value * reference / (4.0 * n),
                        _ => value * reference / n,
                    }
                } else {
                    value
                }
            }
        };
        if nm.is_finite() {
            Ok(nm.min(MAX_THICKNESS_NM))
        } else {
            Err(invalid())
        }
    }

    /// Adds a layer at table row `display_index` (past the last row is the end), made
    /// to carry the stack on from its neighbours. Gives
    /// the new layer's id.
    ///
    /// The layer follows the rows on the `follows` side: a copy of the layer two rows
    /// away on that side when its material differs from the nearer neighbour's, so
    /// H L H L goes on as H L H L H; otherwise a quarter wave at the reference
    /// wavelength of the low-index material (SiO2) beside anything of higher index
    /// than it, and of the high-index material (TiO2) beside anything else. An empty
    /// coating starts with a quarter wave of SiO2. Where SiO2 has no index at the
    /// reference wavelength the layer is TiO2.
    pub fn add_layer(
        &mut self,
        side: Side,
        display_index: usize,
        follows: Follows,
    ) -> Result<String, DesignError> {
        let table: Vec<Layer> = self.table_layers(side).into_iter().cloned().collect();
        let index = display_index.min(table.len());
        let mut layer = self.following_layer(&table, index, follows)?;
        let id = new_layer_id();
        layer.id = Some(id.clone());
        let at = self.storage_position(side, index);
        self.layers_mut(side).insert(at, layer);
        self.settle();
        Ok(id)
    }

    fn following_layer(
        &self,
        table: &[Layer],
        index: usize,
        follows: Follows,
    ) -> Result<Layer, DesignError> {
        let from_above = match follows {
            Follows::Below => index == table.len(),
            Follows::Above => index > 0,
        };
        let (neighbour, pattern) = if from_above {
            (
                index.checked_sub(1).and_then(|i| table.get(i)),
                index.checked_sub(2).and_then(|i| table.get(i)),
            )
        } else {
            (table.get(index), table.get(index + 1))
        };
        if let (Some(neighbour), Some(pattern)) = (neighbour, pattern)
            && pattern.material != neighbour.material
        {
            return Ok(Layer {
                id: None,
                locked: Some(false),
                ..pattern.clone()
            });
        }
        let n_low = self.index_at_reference(LOW_MATERIAL);
        let uses_low = match neighbour {
            Some(neighbour) => {
                self.index_at_reference(neighbour.material.as_deref().unwrap_or("")) > n_low
            }
            None => n_low > 0.0,
        };
        let material = if uses_low {
            LOW_MATERIAL
        } else {
            HIGH_MATERIAL
        };
        let n = self.index_at_reference(material);
        if !(n.is_finite() && n > 0.0) {
            return Err(DesignError::NoIndexAtReference {
                id: material.to_string(),
                lambda_nm: self.reference_wavelength_nm(),
            });
        }
        Ok(Layer {
            id: None,
            material: Some(material.to_string()),
            thickness_nm: Some(self.reference_wavelength_nm() / (4.0 * n)),
            locked: Some(false),
            other: Default::default(),
        })
    }

    /// Removes the layers with these ids, locked ones too, as the row's delete button
    /// does. Gives how many were removed.
    pub fn remove_layers(&mut self, side: Side, ids: &[String]) -> usize {
        let wanted: HashSet<&str> = ids.iter().map(String::as_str).collect();
        let layers = self.layers_mut(side);
        let before = layers.len();
        layers.retain(|layer| !layer.id.as_deref().is_some_and(|id| wanted.contains(id)));
        let removed = before - layers.len();
        if removed > 0 {
            self.settle();
        }
        removed
    }

    /// Moves a layer one row up (`delta` below 0) or down (above 0) in the table.
    /// A layer already at that end stays, and `false` says nothing changed.
    pub fn move_layer(&mut self, side: Side, id: &str, delta: i32) -> Result<bool, DesignError> {
        let position = self.layer_position(side, id)?;
        // Table rows run against the stored order for the front coating.
        let toward = if side.table_reverses_storage() {
            -delta.signum()
        } else {
            delta.signum()
        };
        let target = position as i64 + i64::from(toward);
        let layers = self.layers_mut(side);
        if toward == 0 || target < 0 || target >= layers.len() as i64 {
            return Ok(false);
        }
        layers.swap(position, target as usize);
        self.settle();
        Ok(true)
    }

    /// Gives a layer another material, which must resolve in this design.
    pub fn set_layer_material(
        &mut self,
        side: Side,
        id: &str,
        material: &str,
    ) -> Result<(), DesignError> {
        self.material(material)?;
        let position = self.layer_position(side, id)?;
        self.layers_mut(side)[position].material = Some(material.to_string());
        self.settle();
        Ok(())
    }

    /// Sets a layer's thickness from `value` written in `unit`. A locked layer keeps
    /// its thickness.
    pub fn set_layer_thickness(
        &mut self,
        side: Side,
        id: &str,
        value: f64,
        unit: ThicknessUnit,
    ) -> Result<(), DesignError> {
        let position = self.layer_position(side, id)?;
        let layer = &self.layers(side)[position];
        if layer.locked == Some(true) {
            return Err(DesignError::LayerLocked { id: id.to_string() });
        }
        let nm = self.thickness_from(layer.material.as_deref().unwrap_or(""), value, unit)?;
        self.layers_mut(side)[position].thickness_nm = Some(nm);
        self.settle();
        Ok(())
    }

    pub fn set_layer_locked(
        &mut self,
        side: Side,
        id: &str,
        locked: bool,
    ) -> Result<(), DesignError> {
        let position = self.layer_position(side, id)?;
        self.layers_mut(side)[position].locked = Some(locked);
        self.settle();
        Ok(())
    }

    /// The medium the light arrives from, which must resolve in this design.
    pub fn set_incident_medium(&mut self, material: &str) -> Result<(), DesignError> {
        self.material(material)?;
        self.incident_medium = Some(material.to_string());
        Ok(())
    }

    /// The medium behind the back face, which must resolve in this design.
    pub fn set_exit_medium(&mut self, material: &str) -> Result<(), DesignError> {
        self.material(material)?;
        self.exit_medium = Some(material.to_string());
        Ok(())
    }

    /// The substrate's material, which must resolve in this design.
    pub fn set_substrate_material(&mut self, material: &str) -> Result<(), DesignError> {
        self.material(material)?;
        self.substrate.material = material.to_string();
        Ok(())
    }

    /// The substrate's thickness in mm: a number of 0 or more.
    pub fn set_substrate_thickness_mm(&mut self, thickness_mm: f64) -> Result<(), DesignError> {
        if !thickness_mm.is_finite() || thickness_mm < 0.0 {
            return Err(DesignError::InvalidValue {
                what: "substrate thickness",
            });
        }
        self.substrate.thickness_mm = Some(thickness_mm);
        Ok(())
    }

    /// Moves the reference wavelength to `nm`, keeping every layer's quarter waves:
    /// a design specified in quarter waves stays so, and the physical thickness of a
    /// layer follows the dispersion of its material,
    /// `d_new = d_old (n_old / n_new) (λ_new / λ_old)`. A layer whose material has no
    /// positive index at either wavelength keeps its thickness
    /// (`rescaleLayersPreserveQWOT`).
    pub fn set_reference_wavelength_nm(&mut self, nm: f64) -> Result<(), DesignError> {
        if !(nm.is_finite() && nm > 0.0) {
            return Err(DesignError::InvalidValue {
                what: "reference wavelength",
            });
        }
        let old = self.reference_wavelength_nm();
        for side in [Side::Front, Side::Back] {
            let rescaled: Vec<Option<f64>> = self
                .layers(side)
                .iter()
                .map(|layer| {
                    let material = self
                        .material(layer.material.as_deref().unwrap_or(""))
                        .ok()?;
                    let (n_old, n_new) = (material.nk(old).n, material.nk(nm).n);
                    if !(n_old > 0.0 && n_new > 0.0) {
                        return None;
                    }
                    let quarter_waves = 4.0 * n_old * layer.thickness_nm() / old;
                    Some(quarter_waves * nm / (4.0 * n_new))
                })
                .collect();
            for (layer, thickness) in self.layers_mut(side).iter_mut().zip(rescaled) {
                if let Some(thickness) = thickness {
                    layer.thickness_nm = Some(thickness);
                }
            }
        }
        self.reference_wavelength_nm = Some(nm);
        self.settle();
        Ok(())
    }

    /// Writes `thicknesses_nm` into the layers the optimizers work on, in the order they take
    /// them: the front coating; the back coating of a
    /// back-only design; the front followed by the back when both are independent. A
    /// symmetric design's back coating follows its front. Entries past the layers are
    /// ignored. Locked layers are written too: the optimizers never move them.
    pub fn set_variable_thicknesses(&mut self, thicknesses_nm: &[f64]) {
        let (front, back) = match self.surface_mode() {
            "back_only" => (0, self.back_layers.len()),
            "both_independent" => (self.front_layers.len(), self.back_layers.len()),
            _ => (self.front_layers.len(), 0),
        };
        let mut values = thicknesses_nm.iter().copied();
        for layer in self.front_layers.iter_mut().take(front) {
            match values.next() {
                Some(value) => layer.thickness_nm = Some(value),
                None => break,
            }
        }
        for layer in self.back_layers.iter_mut().take(back) {
            match values.next() {
                Some(value) => layer.thickness_nm = Some(value),
                None => break,
            }
        }
        self.settle();
    }

    /// The surface mode, `front_only` where the file gives none.
    pub fn surface_mode(&self) -> &str {
        self.surface_mode.as_deref().unwrap_or("front_only")
    }

    /// Chooses which coatings the optimizers work on. A symmetric design takes its
    /// back coating from the front at once.
    pub fn set_surface_mode(&mut self, mode: SurfaceMode) {
        self.surface_mode = Some(mode.as_str().to_string());
        self.settle();
    }

    /// Whether a one-sided design is evaluated on its own surface alone, on a
    /// semi-infinite substrate, and not as the whole part (`mfEvalMode` `side`, the
    /// default).
    pub fn ignores_other_side(&self) -> bool {
        self.mf_eval_mode.as_deref().unwrap_or("side") == "side"
    }

    pub fn set_ignore_other_side(&mut self, ignore: bool) {
        self.mf_eval_mode = Some(if ignore { "side" } else { "total" }.to_string());
    }

    /// The coating the editor will not edit, and why: the back of a symmetric design, which mirrors the front, and
    /// the side that "Ignore other side" leaves out of the evaluation.
    pub fn dormant_side(&self) -> Option<(Side, DormantReason)> {
        if self.surface_mode() == "symmetric" {
            return Some((Side::Back, DormantReason::Symmetric));
        }
        let ignored = match self.surface_mode() {
            "front_only" => Some(Side::Back),
            "back_only" => Some(Side::Front),
            _ => None,
        };
        let whole = self.mf_eval_mode.as_deref() == Some("total");
        ignored
            .filter(|_| !whole)
            .map(|side| (side, DormantReason::Ignored))
    }

    /// Gives every layer of both coatings an id of its own: a layer with none, or one
    /// a layer before it already has, gets a new id (`ensureLayerIds`).
    pub fn ensure_layer_ids(&mut self) {
        for side in [Side::Front, Side::Back] {
            let mut seen: HashSet<String> = HashSet::new();
            for layer in self.layers_mut(side) {
                let taken = match layer.id.as_deref() {
                    None | Some("") => true,
                    Some(id) => seen.contains(id),
                };
                if taken {
                    layer.id = Some(new_layer_id());
                }
                if let Some(id) = &layer.id {
                    seen.insert(id.clone());
                }
            }
        }
    }

    /// What every edit leaves true: layer ids are unique, and the back coating of a
    /// symmetric design is the mirror of the front (`storedDesign`): the front's
    /// layers in the opposite order, ids `b-` and the front's id.
    fn settle(&mut self) {
        self.ensure_layer_ids();
        if self.surface_mode() == "symmetric" {
            self.back_layers = self
                .front_layers
                .iter()
                .rev()
                .map(|layer| Layer {
                    id: Some(format!(
                        "{MIRROR_ID_PREFIX}{}",
                        layer.id.as_deref().unwrap_or("")
                    )),
                    ..layer.clone()
                })
                .collect();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design_with(front: &[(&str, f64)], back: &[(&str, f64)]) -> Design {
        let mut design = Design::new("Test");
        design.front_layers = front.iter().map(|(m, d)| Layer::new(m, *d)).collect();
        design.back_layers = back.iter().map(|(m, d)| Layer::new(m, *d)).collect();
        design.ensure_layer_ids();
        design
    }

    fn materials(layers: &[Layer]) -> Vec<&str> {
        layers
            .iter()
            .map(|l| l.material.as_deref().unwrap_or(""))
            .collect()
    }

    fn id_of(design: &Design, side: Side, table_row: usize) -> String {
        design.table_layers(side)[table_row]
            .id
            .clone()
            .expect("layers have ids")
    }

    #[test]
    fn the_variable_thicknesses_go_to_the_coatings_the_surface_mode_names() {
        let thicknesses =
            |layers: &[Layer]| -> Vec<f64> { layers.iter().map(Layer::thickness_nm).collect() };
        let mut design = design_with(&[("TiO2", 50.0), ("SiO2", 90.0)], &[("SiO2", 10.0)]);
        design.set_variable_thicknesses(&[1.0, 2.0]);
        assert_eq!(thicknesses(&design.front_layers), [1.0, 2.0]);
        assert_eq!(thicknesses(&design.back_layers), [10.0]);
        design.set_surface_mode(SurfaceMode::BackOnly);
        design.set_variable_thicknesses(&[7.0]);
        assert_eq!(thicknesses(&design.front_layers), [1.0, 2.0]);
        assert_eq!(thicknesses(&design.back_layers), [7.0]);
        design.set_surface_mode(SurfaceMode::BothIndependent);
        design.set_variable_thicknesses(&[3.0, 4.0, 5.0]);
        assert_eq!(thicknesses(&design.front_layers), [3.0, 4.0]);
        assert_eq!(thicknesses(&design.back_layers), [5.0]);
        // A symmetric design's back coating is its front, mirrored; a short vector leaves
        // the rest alone.
        design.set_surface_mode(SurfaceMode::Symmetric);
        design.set_variable_thicknesses(&[8.0]);
        assert_eq!(thicknesses(&design.front_layers), [8.0, 4.0]);
        assert_eq!(thicknesses(&design.back_layers), [4.0, 8.0]);
    }

    #[test]
    fn the_first_layer_is_a_quarter_wave_of_the_low_index_material() {
        let mut design = Design::new("Test");
        design.add_layer(Side::Front, 0, Follows::Above).unwrap();
        let layer = &design.front_layers[0];
        assert_eq!(layer.material.as_deref(), Some("builtin:SiO2"));
        let n = design.index_at_reference("builtin:SiO2");
        let quarter_waves = 4.0 * n * layer.thickness_nm() / 550.0;
        assert!((quarter_waves - 1.0).abs() < 1e-12, "{quarter_waves}");
        assert_eq!(layer.locked, Some(false));
        assert!(layer.id.is_some());
    }

    #[test]
    fn a_layer_beside_the_low_index_material_is_the_high_index_one() {
        let mut design = design_with(&[("builtin:SiO2", 90.0)], &[]);
        design.add_layer(Side::Front, 1, Follows::Above).unwrap();
        // Table order has the substrate first, so the new row is the outermost layer.
        assert_eq!(
            materials(&design.front_layers),
            ["builtin:TiO2", "builtin:SiO2"]
        );
    }

    #[test]
    fn a_stack_goes_on_in_its_own_pattern() {
        // Table order, substrate first: H L. Adding below the last row gives H.
        let mut design = design_with(&[], &[("builtin:TiO2", 60.0), ("builtin:SiO2", 90.0)]);
        design.add_layer(Side::Back, 2, Follows::Above).unwrap();
        assert_eq!(
            materials(&design.back_layers),
            ["builtin:TiO2", "builtin:SiO2", "builtin:TiO2"]
        );
        // The copy keeps the thickness of the layer it repeats and is not locked.
        assert_eq!(design.back_layers[2].thickness_nm, Some(60.0));
        assert_ne!(design.back_layers[2].id, design.back_layers[0].id);
    }

    #[test]
    fn a_layer_added_above_a_row_follows_the_rows_below_it() {
        let mut design = design_with(&[], &[("builtin:TiO2", 60.0), ("builtin:SiO2", 90.0)]);
        design.add_layer(Side::Back, 0, Follows::Below).unwrap();
        // Table order H L: a new first row follows the rows from row 0 down, an L.
        assert_eq!(
            materials(&design.back_layers),
            ["builtin:SiO2", "builtin:TiO2", "builtin:SiO2"]
        );
    }

    #[test]
    fn the_front_table_runs_from_the_substrate_outward() {
        let mut design = design_with(&[("builtin:SiO2", 90.0), ("builtin:TiO2", 60.0)], &[]);
        // Stored incident first, so the table reads TiO2 (touching the substrate), SiO2.
        let table: Vec<&Layer> = design.table_layers(Side::Front);
        assert_eq!(table[0].material.as_deref(), Some("builtin:TiO2"));
        let new = design.add_layer(Side::Front, 0, Follows::Below).unwrap();
        // Row 0 of the table is the last of the stored list.
        assert_eq!(
            design.front_layers.last().unwrap().id.as_deref(),
            Some(new.as_str())
        );
        let new = design.add_layer(Side::Front, 99, Follows::Above).unwrap();
        assert_eq!(design.front_layers[0].id.as_deref(), Some(new.as_str()));
    }

    #[test]
    fn layers_move_one_row_in_the_table_and_stop_at_the_ends() {
        let mut design = design_with(&[("A", 1.0), ("B", 2.0), ("C", 3.0)], &[]);
        // Table order for the front: C, B, A.
        let a = id_of(&design, Side::Front, 2);
        assert!(design.move_layer(Side::Front, &a, -1).unwrap());
        assert_eq!(materials(&design.front_layers), ["B", "A", "C"]);
        assert!(
            !design
                .move_layer(Side::Front, &id_of(&design, Side::Front, 0), -1)
                .unwrap()
        );
        let last = id_of(&design, Side::Front, 2);
        assert!(!design.move_layer(Side::Front, &last, 1).unwrap());
        let mut back = design_with(&[], &[("A", 1.0), ("B", 2.0)]);
        let first = id_of(&back, Side::Back, 0);
        assert!(back.move_layer(Side::Back, &first, 1).unwrap());
        assert_eq!(materials(&back.back_layers), ["B", "A"]);
        assert!(matches!(
            back.move_layer(Side::Back, "nope", 1),
            Err(DesignError::NoSuchLayer { .. })
        ));
    }

    #[test]
    fn removing_layers_takes_the_named_ones_locked_or_not() {
        let mut design = design_with(&[("A", 1.0), ("B", 2.0), ("C", 3.0)], &[]);
        let b = design.front_layers[1].id.clone().unwrap();
        design.set_layer_locked(Side::Front, &b, true).unwrap();
        assert_eq!(
            design.remove_layers(Side::Front, &[b, "none".to_string()]),
            1
        );
        assert_eq!(materials(&design.front_layers), ["A", "C"]);
        assert_eq!(design.remove_layers(Side::Front, &["none".to_string()]), 0);
    }

    #[test]
    fn a_thickness_is_read_in_the_unit_it_is_typed_in() {
        let mut design = design_with(&[("builtin:SiO2", 10.0)], &[]);
        let id = design.front_layers[0].id.clone().unwrap();
        let n = design.index_at_reference("builtin:SiO2");
        for (unit, value, expected) in [
            (ThicknessUnit::Nm, 123.4, 123.4),
            (ThicknessUnit::Ot, 200.0, 200.0 / n),
            (ThicknessUnit::Qwot, 1.0, 550.0 / (4.0 * n)),
            (ThicknessUnit::Fwot, 0.5, 0.5 * 550.0 / n),
        ] {
            design
                .set_layer_thickness(Side::Front, &id, value, unit)
                .unwrap();
            let got = design.front_layers[0].thickness_nm();
            assert!(
                (got - expected).abs() <= 1e-12 * expected,
                "{unit:?}: {got}"
            );
            let back = design.thickness_in(&design.front_layers[0], unit).unwrap();
            assert!((back - value).abs() <= 1e-12 * value, "{unit:?}: {back}");
        }
    }

    #[test]
    fn a_thickness_that_is_not_usable_is_refused_and_a_huge_one_is_cut() {
        let mut design = design_with(&[("builtin:SiO2", 10.0)], &[]);
        let id = design.front_layers[0].id.clone().unwrap();
        for value in [-1.0, f64::NAN, f64::INFINITY] {
            assert!(matches!(
                design.set_layer_thickness(Side::Front, &id, value, ThicknessUnit::Nm),
                Err(DesignError::InvalidValue { .. })
            ));
        }
        design
            .set_layer_thickness(Side::Front, &id, 9.9e9, ThicknessUnit::Nm)
            .unwrap();
        assert_eq!(design.front_layers[0].thickness_nm(), MAX_THICKNESS_NM);
        design
            .set_layer_thickness(Side::Front, &id, 0.0, ThicknessUnit::Nm)
            .unwrap();
        assert!(!design.front_layers[0].is_present());
        assert_eq!(design.front_layers[0].thickness_nm, Some(0.0));
    }

    #[test]
    fn a_locked_layer_keeps_its_thickness_but_can_change_material() {
        let mut design = design_with(&[("builtin:SiO2", 10.0)], &[]);
        let id = design.front_layers[0].id.clone().unwrap();
        design.set_layer_locked(Side::Front, &id, true).unwrap();
        assert!(matches!(
            design.set_layer_thickness(Side::Front, &id, 50.0, ThicknessUnit::Nm),
            Err(DesignError::LayerLocked { .. })
        ));
        design
            .set_layer_material(Side::Front, &id, "builtin:TiO2")
            .unwrap();
        assert_eq!(
            design.front_layers[0].material.as_deref(),
            Some("builtin:TiO2")
        );
        assert_eq!(design.front_layers[0].thickness_nm(), 10.0);
    }

    #[test]
    fn an_optical_unit_of_a_material_nowhere_is_refused() {
        let mut design = design_with(&[("user:Gone", 10.0)], &[]);
        let id = design.front_layers[0].id.clone().unwrap();
        assert!(
            design
                .thickness_in(&design.front_layers[0], ThicknessUnit::Qwot)
                .is_none()
        );
        assert_eq!(
            design.thickness_in(&design.front_layers[0], ThicknessUnit::Nm),
            Some(10.0)
        );
        assert!(
            design
                .set_layer_thickness(Side::Front, &id, 1.0, ThicknessUnit::Qwot)
                .is_err()
        );
        assert!(
            design
                .set_layer_material(Side::Front, &id, "user:Other")
                .is_err()
        );
    }

    #[test]
    fn moving_the_reference_wavelength_keeps_the_quarter_waves() {
        let mut design = Design::new("Test");
        design.add_layer(Side::Front, 0, Follows::Above).unwrap();
        design.add_layer(Side::Front, 1, Follows::Above).unwrap();
        let before: Vec<f64> = design
            .front_layers
            .iter()
            .map(|l| design.thickness_in(l, ThicknessUnit::Qwot).unwrap())
            .collect();
        design.set_reference_wavelength_nm(633.0).unwrap();
        assert_eq!(design.reference_wavelength_nm(), 633.0);
        for (layer, was) in design.front_layers.iter().zip(before) {
            let now = design.thickness_in(layer, ThicknessUnit::Qwot).unwrap();
            assert!((now - was).abs() < 1e-12, "{now} {was}");
        }
        // Same material and wavelength: the closed form of the layer's thickness.
        let n = design.index_at_reference("builtin:SiO2");
        let sio2 = design
            .front_layers
            .iter()
            .find(|l| l.material.as_deref() == Some("builtin:SiO2"))
            .unwrap();
        assert!((sio2.thickness_nm() - 633.0 / (4.0 * n)).abs() < 1e-9);
        for bad in [0.0, -5.0, f64::NAN, f64::INFINITY] {
            assert!(design.set_reference_wavelength_nm(bad).is_err());
        }
        assert_eq!(design.reference_wavelength_nm(), 633.0);
    }

    #[test]
    fn media_must_resolve() {
        let mut design = Design::new("Test");
        design.set_incident_medium("builtin:H2O").unwrap();
        design.set_exit_medium("builtin:Air").unwrap();
        design.set_substrate_material("builtin:SiO2").unwrap();
        assert_eq!(design.incident_medium(), "builtin:H2O");
        assert_eq!(design.exit_medium(), "builtin:Air");
        assert_eq!(design.substrate.material, "builtin:SiO2");
        assert!(design.set_incident_medium("user:Nothing").is_err());
        assert_eq!(design.incident_medium(), "builtin:H2O");
        design.set_substrate_thickness_mm(2.5).unwrap();
        assert_eq!(design.substrate_thickness_mm(), 2.5);
        assert!(design.set_substrate_thickness_mm(-1.0).is_err());
        assert!(design.set_substrate_thickness_mm(f64::NAN).is_err());
    }

    #[test]
    fn a_symmetric_design_mirrors_its_front_in_the_back() {
        let mut design = design_with(&[("A", 1.0), ("B", 2.0)], &[("X", 9.0)]);
        design.set_surface_mode(SurfaceMode::Symmetric);
        // Front is stored incident first, back substrate first: the back reads the
        // front in the opposite order, so the same layer touches each face of the plate.
        assert_eq!(materials(&design.back_layers), ["B", "A"]);
        assert_eq!(design.back_layers[0].thickness_nm, Some(2.0));
        let b_id = design.front_layers[1].id.clone().unwrap();
        assert_eq!(design.back_layers[0].id, Some(format!("b-{b_id}")));
        let id = design.front_layers[0].id.clone().unwrap();
        design
            .set_layer_thickness(Side::Front, &id, 5.0, ThicknessUnit::Nm)
            .unwrap();
        assert_eq!(design.back_layers[1].thickness_nm, Some(5.0));
        design.add_layer(Side::Front, 0, Follows::Below).unwrap();
        assert_eq!(design.back_layers.len(), 3);
        design.set_surface_mode(SurfaceMode::BothIndependent);
        design.back_layers.clear();
        design.set_layer_locked(Side::Front, &id, true).unwrap();
        assert!(design.back_layers.is_empty());
    }

    #[test]
    fn missing_and_repeated_layer_ids_are_replaced_and_the_rest_kept() {
        let mut design = Design::new("Test");
        let keep = Layer::new("A", 1.0);
        let mut no_id = Layer::new("B", 2.0);
        no_id.id = None;
        let mut blank = Layer::new("C", 3.0);
        blank.id = Some(String::new());
        let mut repeat = keep.clone();
        repeat.thickness_nm = Some(4.0);
        design.front_layers = vec![keep.clone(), no_id, blank, repeat];
        design.ensure_layer_ids();
        let ids: Vec<&str> = design
            .front_layers
            .iter()
            .map(|l| l.id.as_deref().unwrap())
            .collect();
        let unique: HashSet<&&str> = ids.iter().collect();
        assert_eq!(unique.len(), 4, "{ids:?}");
        assert_eq!(design.front_layers[0].id, keep.id);
        assert!(ids.iter().all(|id| !id.is_empty()));
    }

    #[test]
    fn a_side_goes_dormant_by_surface_mode() {
        let mut design = Design::new("Test");
        // A new design is front only and evaluates its own surface: the back waits.
        assert_eq!(
            design.dormant_side(),
            Some((Side::Back, DormantReason::Ignored))
        );
        design.set_ignore_other_side(false);
        assert_eq!(design.dormant_side(), None);
        design.set_ignore_other_side(true);
        design.set_surface_mode(SurfaceMode::BackOnly);
        assert_eq!(
            design.dormant_side(),
            Some((Side::Front, DormantReason::Ignored))
        );
        design.set_surface_mode(SurfaceMode::BothIndependent);
        assert_eq!(design.dormant_side(), None);
        design.set_surface_mode(SurfaceMode::Symmetric);
        assert_eq!(
            design.dormant_side(),
            Some((Side::Back, DormantReason::Symmetric))
        );
    }

    #[test]
    fn the_surface_mode_is_the_value_the_file_holds() {
        for (mode, text) in [
            (SurfaceMode::FrontOnly, "front_only"),
            (SurfaceMode::BackOnly, "back_only"),
            (SurfaceMode::BothIndependent, "both_independent"),
            (SurfaceMode::Symmetric, "symmetric"),
        ] {
            assert_eq!(mode.as_str(), text);
            assert_eq!(serde_json::to_value(mode).unwrap(), text);
        }
        assert_eq!(serde_json::to_value(ThicknessUnit::Qwot).unwrap(), "QWOT");
        assert_eq!(serde_json::to_value(Side::Back).unwrap(), "back");
    }
}
