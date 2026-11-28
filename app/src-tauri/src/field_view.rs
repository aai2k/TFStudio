//! The electric field through one coating of the open design as the Electric Field
//! window asks for it and gets it. These types cross into TypeScript: `npm run types`
//! writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::view::{MaterialRef, material_ref};
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_optics::{
    DesignField, FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldProfile, FieldSide, design_field,
};
use ts_rs::TS;

/// The first angle of incidence that has no result, as for a spectrum.
const GRAZING_DEG: f64 = 90.0;

/// Which coating's field the window shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum FieldSideChoice {
    Front,
    Back,
}

/// Natural light, or s or p.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum FieldPolarizationChoice {
    Avg,
    S,
    P,
}

/// What the Electric Field window asks for.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FieldRequest {
    pub side: FieldSideChoice,
    pub polarization: FieldPolarizationChoice,
    pub wavelength_nm: f64,
    /// Angle from the normal in the medium the light arrives from, in degrees.
    pub angle_deg: f64,
    /// The wavelength the optical depth axes are measured at; none takes the design's.
    pub reference_nm: Option<f64>,
}

/// The field of one polarization at every sample of the profile, as a fraction of the
/// incident `|E|^2`.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FieldCurve {
    pub polarization: FieldPolarizationChoice,
    /// The resultant: the semi-major axis of the ellipse the field vector traces.
    pub total: Vec<Option<f64>>,
    /// Along the layers.
    pub tangential: Vec<Option<f64>>,
    /// Normal to the layers.
    pub normal: Vec<Option<f64>>,
}

/// A layer that takes part, in the order light meets it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FieldLayerView {
    pub material: MaterialRef,
    pub thickness_nm: f64,
    /// The real index at the reference wavelength, which the optical depth axes
    /// measure with; none where the material has no index there.
    pub reference_index: Option<f64>,
}

/// The field through one coating.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct FieldView {
    /// Depth from the front of the first layer, in nm, shared by every curve.
    pub depth_nm: Vec<f64>,
    /// Natural light first, then s, then p, for those asked for.
    pub curves: Vec<FieldCurve>,
    /// Where each layer begins in nm, and the end of the last.
    pub layer_bounds_nm: Vec<f64>,
    pub layers: Vec<FieldLayerView>,
    /// The real index of the incident medium, which scales the field to V/m.
    pub incident_index: Option<f64>,
    pub reference_nm: f64,
}

fn finite(values: &[f64]) -> Vec<Option<f64>> {
    values.iter().map(|&v| v.is_finite().then_some(v)).collect()
}

fn curve(polarization: FieldPolarizationChoice, profile: &FieldProfile) -> FieldCurve {
    FieldCurve {
        polarization,
        total: finite(&profile.e2),
        tangential: finite(&profile.e2_tangential),
        normal: finite(&profile.e2_normal),
    }
}

impl From<FieldSideChoice> for FieldSide {
    fn from(side: FieldSideChoice) -> FieldSide {
        match side {
            FieldSideChoice::Front => FieldSide::Front,
            FieldSideChoice::Back => FieldSide::Back,
        }
    }
}

impl From<FieldPolarizationChoice> for FieldPolarization {
    fn from(polarization: FieldPolarizationChoice) -> FieldPolarization {
        match polarization {
            FieldPolarizationChoice::Avg => FieldPolarization::Average,
            FieldPolarizationChoice::S => FieldPolarization::S,
            FieldPolarizationChoice::P => FieldPolarization::P,
        }
    }
}

impl FieldView {
    fn of(design: &Design, field: DesignField) -> FieldView {
        let curves: Vec<FieldCurve> = [
            (FieldPolarizationChoice::Avg, &field.average),
            (FieldPolarizationChoice::S, &field.s),
            (FieldPolarizationChoice::P, &field.p),
        ]
        .into_iter()
        .filter_map(|(polarization, profile)| profile.as_ref().map(|p| curve(polarization, p)))
        .collect();
        // Every profile samples the same depths; the first one carries them.
        let first = field
            .average
            .as_ref()
            .or(field.s.as_ref())
            .or(field.p.as_ref())
            .expect("a field has a profile");
        FieldView {
            depth_nm: first.z_nm.clone(),
            curves,
            layer_bounds_nm: first.layer_bounds_nm.clone(),
            layers: field
                .layers
                .iter()
                .map(|l| FieldLayerView {
                    material: material_ref(design, &l.material_id),
                    thickness_nm: l.thickness_nm,
                    reference_index: l.reference_index.is_finite().then_some(l.reference_index),
                })
                .collect(),
            incident_index: field
                .incident_index
                .is_finite()
                .then_some(field.incident_index),
            reference_nm: field.reference_nm,
        }
    }

    /// The field of `design` for `request`; none where the coating has no layer that
    /// takes part.
    pub fn compute(design: &Design, request: &FieldRequest) -> Result<Option<FieldView>, AppError> {
        if !(0.0..GRAZING_DEG).contains(&request.angle_deg) {
            return Err(AppError::Angle {
                angle_deg: request.angle_deg,
            });
        }
        if !(request.wavelength_nm.is_finite() && request.wavelength_nm > 0.0) {
            return Err(AppError::NoWavelengths);
        }
        let field = design_field(
            design,
            request.side.into(),
            request.wavelength_nm,
            request.angle_deg,
            request.polarization.into(),
            request.reference_nm,
            FIELD_SAMPLES_PER_LAYER,
        )?;
        Ok(field.map(|field| FieldView::of(design, field)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer;

    fn request(side: FieldSideChoice, polarization: FieldPolarizationChoice) -> FieldRequest {
        FieldRequest {
            side,
            polarization,
            wavelength_nm: 550.0,
            angle_deg: 0.0,
            reference_nm: None,
        }
    }

    fn coated() -> Design {
        let mut design = Design::new("coated");
        design.front_layers = vec![
            Layer::new("builtin:SiO2", 92.0),
            Layer::new("builtin:TiO2", 55.0),
        ];
        design
    }

    #[test]
    fn the_view_holds_the_profile_the_optics_crate_computes() {
        let design = coated();
        let view = FieldView::compute(
            &design,
            &request(FieldSideChoice::Front, FieldPolarizationChoice::S),
        )
        .unwrap()
        .unwrap();
        assert_eq!(view.curves.len(), 1);
        assert_eq!(view.curves[0].polarization, FieldPolarizationChoice::S);
        assert_eq!(view.depth_nm.len(), 2 * FIELD_SAMPLES_PER_LAYER + 1);
        assert_eq!(view.layer_bounds_nm, vec![0.0, 92.0, 147.0]);
        assert_eq!(view.layers.len(), 2);
        assert_eq!(view.layers[0].material.id, "builtin:SiO2");
        assert!(view.layers[0].reference_index.unwrap() > 1.4);
        assert_eq!(view.incident_index, Some(1.0));
        assert_eq!(view.reference_nm, 550.0);
        let direct = design_field(
            &design,
            FieldSide::Front,
            550.0,
            0.0,
            FieldPolarization::S,
            None,
            FIELD_SAMPLES_PER_LAYER,
        )
        .unwrap()
        .unwrap();
        let want: Vec<Option<f64>> = direct.s.unwrap().e2.into_iter().map(Some).collect();
        assert_eq!(view.curves[0].total, want);
    }

    #[test]
    fn natural_light_comes_with_s_and_p_behind_it() {
        let view = FieldView::compute(
            &coated(),
            &request(FieldSideChoice::Front, FieldPolarizationChoice::Avg),
        )
        .unwrap()
        .unwrap();
        let named: Vec<_> = view.curves.iter().map(|c| c.polarization).collect();
        assert_eq!(
            named,
            [
                FieldPolarizationChoice::Avg,
                FieldPolarizationChoice::S,
                FieldPolarizationChoice::P
            ]
        );
    }

    #[test]
    fn a_coating_with_no_layer_has_no_field() {
        let view = FieldView::compute(
            &coated(),
            &request(FieldSideChoice::Back, FieldPolarizationChoice::S),
        )
        .unwrap();
        assert!(view.is_none());
    }

    #[test]
    fn an_angle_or_a_wavelength_that_has_no_result_is_refused() {
        let design = coated();
        let mut r = request(FieldSideChoice::Front, FieldPolarizationChoice::P);
        for angle in [-1.0, 90.0, f64::NAN] {
            r.angle_deg = angle;
            assert!(
                matches!(FieldView::compute(&design, &r), Err(AppError::Angle { .. })),
                "{angle}"
            );
        }
        r.angle_deg = 45.0;
        assert!(FieldView::compute(&design, &r).is_ok());
        for wavelength in [0.0, -5.0, f64::NAN] {
            r.wavelength_nm = wavelength;
            assert!(
                matches!(
                    FieldView::compute(&design, &r),
                    Err(AppError::NoWavelengths)
                ),
                "{wavelength}"
            );
        }
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error = FieldView::compute(
            &design,
            &request(FieldSideChoice::Front, FieldPolarizationChoice::S),
        )
        .unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let r: FieldRequest = serde_json::from_str(
            r#"{"side":"back","polarization":"avg","wavelengthNm":632.8,"angleDeg":30,"referenceNm":null}"#,
        )
        .unwrap();
        assert_eq!(r.side, FieldSideChoice::Back);
        assert_eq!(r.polarization, FieldPolarizationChoice::Avg);
        assert_eq!(r.reference_nm, None);
    }
}
