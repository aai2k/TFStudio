//! The spectra of the open design as the Optical Evaluation window asks for them and
//! gets them. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_optics::{
    EvalMode, OpticsError, PolarizedSpectrum, resolve_eval_mode, spectrum, wavelength_grid_up_to,
};
use ts_rs::TS;

/// The most values one request may hold, counting a wavelength once for every angle.
/// The result goes to the window as JSON, nine numbers to a point and angle, and at
/// this size that is some 20 MB, as much as the window should be handed at once.
pub const MAX_POINTS: usize = 100_000;

/// The first angle of incidence that has no result. At 90 degrees the cosine in the
/// incident medium is zero and light does not enter the stack.
const GRAZING_DEG: f64 = 90.0;

/// What the Optical Evaluation window asks for.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SpectrumRequest {
    pub lambda_start_nm: f64,
    pub lambda_end_nm: f64,
    /// A step that is not positive is 5 nm.
    pub lambda_step_nm: f64,
    /// Angles from the normal in the incident medium, in degrees. None is 0.
    pub angles_deg: Vec<f64>,
}

/// Which spectrum the window is showing: the front coating on a semi-infinite
/// substrate, the back coating the same way, or the whole part.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum EvaluationMode {
    Front,
    Back,
    Total,
}

/// Reflectance, transmittance and absorptance as fractions of the incident light,
/// one value for each wavelength of the grid.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Curves {
    pub reflectance: Vec<f64>,
    pub transmittance: Vec<f64>,
    pub absorptance: Vec<f64>,
}

impl From<PolarizedSpectrum> for Curves {
    fn from(spectrum: PolarizedSpectrum) -> Curves {
        Curves {
            reflectance: spectrum.reflectance,
            transmittance: spectrum.transmittance,
            absorptance: spectrum.absorptance,
        }
    }
}

/// The curves at one angle of incidence, for natural light and for s and p.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AngleSpectrum {
    pub angle_deg: f64,
    /// Natural light: the mean of s and p.
    pub average: Curves,
    pub s: Curves,
    pub p: Curves,
}

/// The spectra of the open design, one entry for each angle asked for, in that order.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SpectrumView {
    pub mode: EvaluationMode,
    pub wavelengths_nm: Vec<f64>,
    pub angles: Vec<AngleSpectrum>,
}

impl From<EvalMode> for EvaluationMode {
    fn from(mode: EvalMode) -> EvaluationMode {
        match mode {
            EvalMode::Front => EvaluationMode::Front,
            EvalMode::Back => EvaluationMode::Back,
            EvalMode::Total => EvaluationMode::Total,
        }
    }
}

impl SpectrumView {
    /// The spectra of `design` for `request`, in the evaluation the design's surface
    /// mode calls for ([`resolve_eval_mode`]).
    pub fn compute(design: &Design, request: &SpectrumRequest) -> Result<SpectrumView, AppError> {
        let angles = if request.angles_deg.is_empty() {
            vec![0.0]
        } else {
            request.angles_deg.clone()
        };
        if let Some(&angle_deg) = angles
            .iter()
            .find(|a| !(0.0..GRAZING_DEG).contains(*a))
        {
            return Err(AppError::Angle { angle_deg });
        }
        let wavelengths_nm = wavelength_grid_up_to(
            request.lambda_start_nm,
            request.lambda_end_nm,
            request.lambda_step_nm,
            MAX_POINTS / angles.len(),
        )
        .map_err(|error| match error {
            OpticsError::GridTooLarge => AppError::TooManyPoints { limit: MAX_POINTS },
            other => AppError::Optics(other),
        })?;
        if wavelengths_nm.is_empty() {
            return Err(AppError::NoWavelengths);
        }
        let mode = resolve_eval_mode(design);
        let angles = angles
            .into_iter()
            .map(|angle_deg| {
                let result = spectrum(design, &wavelengths_nm, angle_deg, mode)?;
                Ok(AngleSpectrum {
                    angle_deg,
                    average: result.average().into(),
                    s: result.s.into(),
                    p: result.p.into(),
                })
            })
            .collect::<Result<Vec<_>, AppError>>()?;
        Ok(SpectrumView {
            mode: mode.into(),
            wavelengths_nm,
            angles,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::{Layer, SurfaceMode};

    fn request(angles: &[f64]) -> SpectrumRequest {
        SpectrumRequest {
            lambda_start_nm: 400.0,
            lambda_end_nm: 800.0,
            lambda_step_nm: 50.0,
            angles_deg: angles.to_vec(),
        }
    }

    /// Two layers on BK7, the back coating left bare.
    fn coated() -> Design {
        let mut design = Design::new("AR");
        design.front_layers = vec![Layer::new("builtin:SiO2", 92.0), Layer::new("builtin:TiO2", 55.0)];
        design
    }

    #[test]
    fn the_view_holds_what_the_optics_crate_computes() {
        let design = coated();
        let view = SpectrumView::compute(&design, &request(&[0.0, 45.0])).unwrap();
        assert_eq!(view.mode, EvaluationMode::Front);
        assert_eq!(view.wavelengths_nm.len(), 9);
        assert_eq!(view.wavelengths_nm[0], 400.0);
        assert_eq!(view.angles.len(), 2);
        assert_eq!(view.angles[1].angle_deg, 45.0);
        for angle in &view.angles {
            let direct = spectrum(&design, &view.wavelengths_nm, angle.angle_deg, EvalMode::Front).unwrap();
            assert_eq!(angle.s.reflectance, direct.s.reflectance);
            assert_eq!(angle.p.transmittance, direct.p.transmittance);
            assert_eq!(angle.average, direct.average().into());
        }
    }

    #[test]
    fn s_and_p_agree_at_normal_incidence_and_split_away_from_it() {
        let view = SpectrumView::compute(&coated(), &request(&[0.0, 60.0])).unwrap();
        let (normal, oblique) = (&view.angles[0], &view.angles[1]);
        for (s, p) in normal.s.reflectance.iter().zip(&normal.p.reflectance) {
            assert!((s - p).abs() < 1e-12);
        }
        assert!(
            oblique
                .s
                .reflectance
                .iter()
                .zip(&oblique.p.reflectance)
                .any(|(s, p)| (s - p).abs() > 1e-3)
        );
    }

    #[test]
    fn a_coating_without_loss_gives_back_all_the_light() {
        let view = SpectrumView::compute(&coated(), &request(&[0.0])).unwrap();
        let curves = &view.angles[0].average;
        for i in 0..view.wavelengths_nm.len() {
            let sum = curves.reflectance[i] + curves.transmittance[i] + curves.absorptance[i];
            assert!((sum - 1.0).abs() < 1e-12, "R + T + A at {}", view.wavelengths_nm[i]);
        }
    }

    #[test]
    fn the_surface_mode_picks_the_evaluation() {
        let mut design = coated();
        design.surface_mode = Some("symmetric".to_string());
        let view = SpectrumView::compute(&design, &request(&[0.0])).unwrap();
        assert_eq!(view.mode, EvaluationMode::Total);
        design.set_surface_mode(SurfaceMode::BackOnly);
        design.mf_eval_mode = None;
        let view = SpectrumView::compute(&design, &request(&[0.0])).unwrap();
        assert_eq!(view.mode, EvaluationMode::Back);
    }

    #[test]
    fn no_angle_is_normal_incidence() {
        let view = SpectrumView::compute(&coated(), &request(&[])).unwrap();
        assert_eq!(view.angles.len(), 1);
        assert_eq!(view.angles[0].angle_deg, 0.0);
    }

    #[test]
    fn an_angle_outside_zero_to_ninety_is_refused() {
        for angle in [-1.0, 90.0, 120.0, f64::NAN] {
            let error = SpectrumView::compute(&coated(), &request(&[0.0, angle])).unwrap_err();
            assert!(matches!(error, AppError::Angle { .. }), "{angle}");
        }
        assert!(SpectrumView::compute(&coated(), &request(&[89.9])).is_ok());
    }

    #[test]
    fn a_range_with_no_points_or_too_many_is_refused() {
        let mut backwards = request(&[0.0]);
        backwards.lambda_start_nm = 800.0;
        backwards.lambda_end_nm = 400.0;
        assert!(matches!(
            SpectrumView::compute(&coated(), &backwards),
            Err(AppError::NoWavelengths)
        ));
        let mut fine = request(&[0.0]);
        fine.lambda_step_nm = 1e-4;
        assert!(matches!(
            SpectrumView::compute(&coated(), &fine),
            Err(AppError::TooManyPoints { .. })
        ));
        // The limit counts every angle: 50 000 points at two angles is 100 000, at
        // three it is over.
        let mut wide = request(&[0.0, 10.0, 20.0]);
        wide.lambda_end_nm = 899.99;
        wide.lambda_step_nm = 0.01;
        assert!(matches!(
            SpectrumView::compute(&coated(), &wide),
            Err(AppError::TooManyPoints { .. })
        ));
        wide.angles_deg.truncate(2);
        assert!(SpectrumView::compute(&coated(), &wide).is_ok());
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error = SpectrumView::compute(&design, &request(&[0.0])).unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let request: SpectrumRequest = serde_json::from_str(
            r#"{"lambdaStartNm":400,"lambdaEndNm":800,"lambdaStepNm":0.5,"anglesDeg":[0,45]}"#,
        )
        .unwrap();
        assert_eq!(request.lambda_step_nm, 0.5);
        assert_eq!(request.angles_deg, [0.0, 45.0]);
    }
}
