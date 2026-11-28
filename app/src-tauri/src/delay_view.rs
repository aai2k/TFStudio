//! The phase, group delay and dispersion of the open design as the Group Delay window
//! asks for them and gets them. These types cross into TypeScript: `npm run types`
//! writes their definitions to `app/src/backend/types/`.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_optics::{
    Coefficient, DelaySpectrum, PhaseEvaluator, PhaseSide, PolarizationChoice, delay_spectrum,
};
use ts_rs::TS;

/// The first angle of incidence that has no result, as for a spectrum.
const GRAZING_DEG: f64 = 90.0;

/// Which coating's phase the window shows: the front coating from the incident
/// medium, or the back coating as light arrives from the exit medium.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum DelaySide {
    Front,
    Back,
}

/// The coefficient the phase is read from: reflection or transmission.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
pub enum DelayResponse {
    R,
    T,
}

/// Natural light, or s or p.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum DelayPolarization {
    Avg,
    S,
    P,
}

/// What the Group Delay window asks for.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DelayRequest {
    pub side: DelaySide,
    pub response: DelayResponse,
    pub polarization: DelayPolarization,
    /// Angle from the normal in the medium the light arrives from, in degrees.
    pub angle_deg: f64,
    pub lambda_start_nm: f64,
    pub lambda_end_nm: f64,
}

/// A run of wavelengths whose values were taken from outside the data of a material.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct OutsideBand {
    /// The first material the points were outside the data of.
    pub material: String,
    pub from_nm: f64,
    pub to_nm: f64,
}

/// A wavelength with no value, and why.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct MaskedPoint {
    pub wavelength_nm: f64,
    pub reason: String,
}

/// The delay spectrum of the open design. Every list has one entry for each
/// wavelength; a wavelength with no value has none in any list (null).
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DelayView {
    pub wavelengths_nm: Vec<f64>,
    /// Unwrapped along the wavelengths, in degrees.
    pub phase_deg: Vec<Option<f64>>,
    pub gd_fs: Vec<Option<f64>>,
    pub gdd_fs2: Vec<Option<f64>>,
    pub tod_fs3: Vec<Option<f64>>,
    pub cdc_fs_per_nm: Vec<Option<f64>>,
    pub outside: Vec<OutsideBand>,
    pub masked: Vec<MaskedPoint>,
    /// Points the refinement around reflection minima added to the uniform grid.
    pub adaptive_points: u32,
}

fn finite(values: Vec<f64>) -> Vec<Option<f64>> {
    values
        .into_iter()
        .map(|v| v.is_finite().then_some(v))
        .collect()
}

/// The runs of consecutive points taken outside the data of the same material.
fn outside_bands(wavelengths_nm: &[f64], outside: &[Option<String>]) -> Vec<OutsideBand> {
    let mut bands: Vec<OutsideBand> = Vec::new();
    let mut open: Option<usize> = None;
    for (&wavelength, material) in wavelengths_nm.iter().zip(outside) {
        match (material, open) {
            (Some(name), Some(i)) if bands[i].material == *name => bands[i].to_nm = wavelength,
            (Some(name), _) => {
                bands.push(OutsideBand {
                    material: name.clone(),
                    from_nm: wavelength,
                    to_nm: wavelength,
                });
                open = Some(bands.len() - 1);
            }
            (None, _) => open = None,
        }
    }
    bands
}

impl From<DelaySide> for PhaseSide {
    fn from(side: DelaySide) -> PhaseSide {
        match side {
            DelaySide::Front => PhaseSide::Front,
            DelaySide::Back => PhaseSide::Back,
        }
    }
}

impl From<DelayResponse> for Coefficient {
    fn from(response: DelayResponse) -> Coefficient {
        match response {
            DelayResponse::R => Coefficient::Reflection,
            DelayResponse::T => Coefficient::Transmission,
        }
    }
}

impl From<DelayPolarization> for PolarizationChoice {
    fn from(polarization: DelayPolarization) -> PolarizationChoice {
        match polarization {
            DelayPolarization::Avg => PolarizationChoice::Average,
            DelayPolarization::S => PolarizationChoice::S,
            DelayPolarization::P => PolarizationChoice::P,
        }
    }
}

impl From<DelaySpectrum> for DelayView {
    fn from(s: DelaySpectrum) -> DelayView {
        DelayView {
            outside: outside_bands(&s.wavelengths_nm, &s.outside_range),
            masked: s
                .invalid
                .into_iter()
                .map(|p| MaskedPoint {
                    wavelength_nm: p.wavelength_nm,
                    reason: p.reason,
                })
                .collect(),
            adaptive_points: s.adaptive_point_count as u32,
            phase_deg: finite(s.phase_deg),
            gd_fs: finite(s.gd_fs),
            gdd_fs2: finite(s.gdd_fs2),
            tod_fs3: finite(s.tod_fs3),
            cdc_fs_per_nm: finite(s.cdc_fs_per_nm),
            wavelengths_nm: s.wavelengths_nm,
        }
    }
}

impl DelayView {
    /// The delay spectrum of `design` for `request`.
    pub fn compute(design: &Design, request: &DelayRequest) -> Result<DelayView, AppError> {
        if !(0.0..GRAZING_DEG).contains(&request.angle_deg) {
            return Err(AppError::Angle {
                angle_deg: request.angle_deg,
            });
        }
        let valid = |nm: f64| nm.is_finite() && nm > 0.0;
        if !valid(request.lambda_start_nm) || !valid(request.lambda_end_nm) {
            return Err(AppError::NoWavelengths);
        }
        let evaluator = PhaseEvaluator::new(
            design,
            request.side.into(),
            request.response.into(),
            request.angle_deg,
        )?;
        Ok(delay_spectrum(
            &evaluator,
            request.polarization.into(),
            request.lambda_start_nm,
            request.lambda_end_nm,
            false,
        )
        .into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer;

    fn request(
        side: DelaySide,
        response: DelayResponse,
        polarization: DelayPolarization,
    ) -> DelayRequest {
        DelayRequest {
            side,
            response,
            polarization,
            angle_deg: 0.0,
            lambda_start_nm: 500.0,
            lambda_end_nm: 600.0,
        }
    }

    /// Two layers on BK7 and a thin one on the back.
    fn coated() -> Design {
        let mut design = Design::new("coated");
        design.front_layers = vec![
            Layer::new("builtin:SiO2", 92.0),
            Layer::new("builtin:TiO2", 55.0),
        ];
        design.back_layers = vec![Layer::new("builtin:MgF2", 99.0)];
        design
    }

    #[test]
    fn the_view_holds_what_the_optics_crate_computes() {
        let design = coated();
        let r = request(DelaySide::Front, DelayResponse::R, DelayPolarization::S);
        let view = DelayView::compute(&design, &r).unwrap();
        let evaluator =
            PhaseEvaluator::new(&design, PhaseSide::Front, Coefficient::Reflection, 0.0).unwrap();
        let direct = delay_spectrum(&evaluator, PolarizationChoice::S, 500.0, 600.0, false);
        assert_eq!(view.wavelengths_nm, direct.wavelengths_nm);
        assert_eq!(view.gd_fs.len(), view.wavelengths_nm.len());
        for (got, want) in view.gdd_fs2.iter().zip(&direct.gdd_fs2) {
            assert_eq!(got.unwrap(), *want);
        }
        assert_eq!(view.adaptive_points as usize, direct.adaptive_point_count);
        assert!(view.masked.is_empty());
    }

    #[test]
    fn each_side_and_response_has_its_own_curve() {
        let design = coated();
        let front = DelayView::compute(
            &design,
            &request(DelaySide::Front, DelayResponse::R, DelayPolarization::Avg),
        )
        .unwrap();
        let back = DelayView::compute(
            &design,
            &request(DelaySide::Back, DelayResponse::R, DelayPolarization::Avg),
        )
        .unwrap();
        let transmitted = DelayView::compute(
            &design,
            &request(DelaySide::Front, DelayResponse::T, DelayPolarization::Avg),
        )
        .unwrap();
        assert_ne!(front.gd_fs, back.gd_fs);
        assert_ne!(front.gd_fs, transmitted.gd_fs);
    }

    #[test]
    fn a_value_that_does_not_exist_is_null() {
        // NaN does not travel as JSON; an absent value does.
        assert_eq!(
            finite(vec![1.0, f64::NAN, f64::INFINITY]),
            vec![Some(1.0), None, None]
        );
    }

    #[test]
    fn a_run_outside_the_data_of_a_material_is_one_band() {
        let wavelengths = [400.0, 410.0, 420.0, 430.0, 440.0, 450.0];
        let outside = [
            Some("BK7".to_string()),
            Some("BK7".to_string()),
            None,
            Some("BK7".to_string()),
            Some("TiO2".to_string()),
            Some("TiO2".to_string()),
        ];
        let bands = outside_bands(&wavelengths, &outside);
        assert_eq!(
            bands,
            vec![
                OutsideBand {
                    material: "BK7".into(),
                    from_nm: 400.0,
                    to_nm: 410.0
                },
                OutsideBand {
                    material: "BK7".into(),
                    from_nm: 430.0,
                    to_nm: 430.0
                },
                OutsideBand {
                    material: "TiO2".into(),
                    from_nm: 440.0,
                    to_nm: 450.0
                },
            ]
        );
        assert!(outside_bands(&wavelengths, &[None, None, None, None, None, None]).is_empty());
    }

    #[test]
    fn an_angle_or_a_range_that_has_no_result_is_refused() {
        let design = coated();
        let mut r = request(DelaySide::Front, DelayResponse::R, DelayPolarization::S);
        for angle in [-1.0, 90.0, f64::NAN] {
            r.angle_deg = angle;
            assert!(
                matches!(DelayView::compute(&design, &r), Err(AppError::Angle { .. })),
                "{angle}"
            );
        }
        r.angle_deg = 45.0;
        assert!(DelayView::compute(&design, &r).is_ok());
        for (from, to) in [(0.0, 600.0), (500.0, -1.0), (f64::NAN, 600.0)] {
            r.lambda_start_nm = from;
            r.lambda_end_nm = to;
            assert!(
                matches!(
                    DelayView::compute(&design, &r),
                    Err(AppError::NoWavelengths)
                ),
                "{from} {to}"
            );
        }
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error = DelayView::compute(
            &design,
            &request(DelaySide::Front, DelayResponse::R, DelayPolarization::S),
        )
        .unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let request: DelayRequest = serde_json::from_str(
            r#"{"side":"back","response":"T","polarization":"avg","angleDeg":30,"lambdaStartNm":450,"lambdaEndNm":700}"#,
        )
        .unwrap();
        assert_eq!(request.side, DelaySide::Back);
        assert_eq!(request.response, DelayResponse::T);
        assert_eq!(request.polarization, DelayPolarization::Avg);
        assert_eq!(request.angle_deg, 30.0);
    }

    #[test]
    fn the_view_is_written_in_the_names_the_ui_reads() {
        let view = DelayView::compute(
            &coated(),
            &request(DelaySide::Front, DelayResponse::R, DelayPolarization::S),
        )
        .unwrap();
        let json = serde_json::to_value(&view).unwrap();
        for key in [
            "wavelengthsNm",
            "phaseDeg",
            "gdFs",
            "gddFs2",
            "todFs3",
            "cdcFsPerNm",
            "outside",
            "masked",
            "adaptivePoints",
        ] {
            assert!(json.get(key).is_some(), "{key}");
        }
    }
}
