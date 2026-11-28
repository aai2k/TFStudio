//! The ellipsometric angles of the open design as the Ellipsometry window asks for them
//! and gets them. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::spectrum_view::MAX_POINTS;
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_optics::{
    DeltaConvention, Ellipsometry, EllipsometrySide, OpticsError, angle_sweep, ellipsometry_angles,
    ellipsometry_spectrum, wavelength_grid_up_to,
};
use ts_rs::TS;

/// The first angle of incidence that has no result, as for a spectrum.
const GRAZING_DEG: f64 = 90.0;

/// What is swept: the wavelength at one angle, or the angle at one wavelength.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum EllipsometryMode {
    Spectral,
    Angular,
}

/// Which coating.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum EllipsometrySideChoice {
    Front,
    Back,
}

/// The sign of Delta: what an instrument writes, or `arg(r_p) - arg(r_s) + 180` degrees
/// from this workspace's reflection coefficients.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum DeltaConventionChoice {
    Azzam,
    Reversed,
}

/// What the Ellipsometry window asks for. The first group is read for a sweep in
/// wavelength, the second for one in angle.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct EllipsometryRequest {
    pub mode: EllipsometryMode,
    pub side: EllipsometrySideChoice,
    pub delta_convention: DeltaConventionChoice,
    pub lambda_start_nm: f64,
    pub lambda_end_nm: f64,
    /// A step that is not positive is 5 nm.
    pub lambda_step_nm: f64,
    /// The angle from the normal in the medium the light arrives from, in degrees.
    pub theta_deg: f64,
    pub lambda_nm: f64,
    pub angle_start_deg: f64,
    pub angle_end_deg: f64,
    pub angle_step_deg: f64,
}

/// Psi and Delta along a sweep, in degrees. A value that does not exist, where a
/// reflection amplitude is exactly zero, is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct EllipsometryView {
    pub mode: EllipsometryMode,
    /// The wavelengths in nm, or the angles in degrees, of the sweep.
    pub x: Vec<f64>,
    pub psi_deg: Vec<Option<f64>>,
    pub delta_deg: Vec<Option<f64>>,
}

impl From<EllipsometrySideChoice> for EllipsometrySide {
    fn from(side: EllipsometrySideChoice) -> EllipsometrySide {
        match side {
            EllipsometrySideChoice::Front => EllipsometrySide::Front,
            EllipsometrySideChoice::Back => EllipsometrySide::Back,
        }
    }
}

impl From<DeltaConventionChoice> for DeltaConvention {
    fn from(convention: DeltaConventionChoice) -> DeltaConvention {
        match convention {
            DeltaConventionChoice::Azzam => DeltaConvention::Azzam,
            DeltaConventionChoice::Reversed => DeltaConvention::Reversed,
        }
    }
}

fn finite(values: Vec<f64>) -> Vec<Option<f64>> {
    values
        .into_iter()
        .map(|v| v.is_finite().then_some(v))
        .collect()
}

fn check_angle(angle_deg: f64) -> Result<(), AppError> {
    if (0.0..GRAZING_DEG).contains(&angle_deg) {
        Ok(())
    } else {
        Err(AppError::Angle { angle_deg })
    }
}

impl EllipsometryView {
    /// The sweep of `design` for `request`.
    pub fn compute(
        design: &Design,
        request: &EllipsometryRequest,
    ) -> Result<EllipsometryView, AppError> {
        let side = request.side.into();
        let convention = request.delta_convention.into();
        let (x, result): (Vec<f64>, Ellipsometry) = match request.mode {
            EllipsometryMode::Spectral => {
                check_angle(request.theta_deg)?;
                let valid = |nm: f64| nm.is_finite() && nm > 0.0;
                if !valid(request.lambda_start_nm) || !valid(request.lambda_end_nm) {
                    return Err(AppError::NoWavelengths);
                }
                let (low, high) = (
                    request.lambda_start_nm.min(request.lambda_end_nm),
                    request.lambda_start_nm.max(request.lambda_end_nm),
                );
                let grid = wavelength_grid_up_to(low, high, request.lambda_step_nm, MAX_POINTS)
                    .map_err(|error| match error {
                        OpticsError::GridTooLarge => AppError::TooManyPoints { limit: MAX_POINTS },
                        other => AppError::Optics(other),
                    })?;
                let result =
                    ellipsometry_spectrum(design, side, &grid, request.theta_deg, convention)?;
                (grid, result)
            }
            EllipsometryMode::Angular => {
                if !(request.lambda_nm.is_finite() && request.lambda_nm > 0.0) {
                    return Err(AppError::NoWavelengths);
                }
                // An end past the limit of the sweep is held to it, as the window does.
                for angle in [request.angle_start_deg, request.angle_end_deg] {
                    if !angle.is_finite() || angle < 0.0 {
                        return Err(AppError::Angle { angle_deg: angle });
                    }
                }
                let angles = angle_sweep(
                    request.angle_start_deg,
                    request.angle_end_deg,
                    request.angle_step_deg,
                );
                let result =
                    ellipsometry_angles(design, side, request.lambda_nm, &angles, convention)?;
                (angles, result)
            }
        };
        Ok(EllipsometryView {
            mode: request.mode,
            x,
            psi_deg: finite(result.psi_deg),
            delta_deg: finite(result.delta_deg),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer;

    fn request(mode: EllipsometryMode) -> EllipsometryRequest {
        EllipsometryRequest {
            mode,
            side: EllipsometrySideChoice::Front,
            delta_convention: DeltaConventionChoice::Reversed,
            lambda_start_nm: 400.0,
            lambda_end_nm: 800.0,
            lambda_step_nm: 100.0,
            theta_deg: 65.0,
            lambda_nm: 550.0,
            angle_start_deg: 45.0,
            angle_end_deg: 80.0,
            angle_step_deg: 5.0,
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
    fn a_wavelength_sweep_holds_what_the_optics_crate_computes() {
        let design = coated();
        let view =
            EllipsometryView::compute(&design, &request(EllipsometryMode::Spectral)).unwrap();
        assert_eq!(view.mode, EllipsometryMode::Spectral);
        assert_eq!(view.x, vec![400.0, 500.0, 600.0, 700.0, 800.0]);
        let direct = ellipsometry_spectrum(
            &design,
            EllipsometrySide::Front,
            &view.x,
            65.0,
            DeltaConvention::Reversed,
        )
        .unwrap();
        for (got, want) in view.psi_deg.iter().zip(&direct.psi_deg) {
            assert_eq!(got.unwrap(), *want);
        }
        for (got, want) in view.delta_deg.iter().zip(&direct.delta_deg) {
            assert_eq!(got.unwrap(), *want);
        }
    }

    #[test]
    fn an_angle_sweep_runs_through_the_range_and_the_wavelength_is_fixed() {
        let view =
            EllipsometryView::compute(&coated(), &request(EllipsometryMode::Angular)).unwrap();
        assert_eq!(view.x, vec![45.0, 50.0, 55.0, 60.0, 65.0, 70.0, 75.0, 80.0]);
        assert_eq!(view.psi_deg.len(), 8);
        // Psi lies between 0 and 90 degrees and Delta between 0 and 360.
        assert!(
            view.psi_deg
                .iter()
                .all(|v| (0.0..=90.0).contains(&v.unwrap()))
        );
        assert!(
            view.delta_deg
                .iter()
                .all(|v| (0.0..360.0).contains(&v.unwrap()))
        );
    }

    #[test]
    fn a_range_given_backwards_is_swept_upward() {
        let mut backwards = request(EllipsometryMode::Spectral);
        backwards.lambda_start_nm = 800.0;
        backwards.lambda_end_nm = 400.0;
        let view = EllipsometryView::compute(&coated(), &backwards).unwrap();
        assert_eq!(view.x[0], 400.0);
        assert_eq!(view.x[4], 800.0);
    }

    #[test]
    fn the_back_coating_and_the_convention_change_the_answer() {
        let design = coated();
        let front =
            EllipsometryView::compute(&design, &request(EllipsometryMode::Angular)).unwrap();
        let mut back = request(EllipsometryMode::Angular);
        back.side = EllipsometrySideChoice::Back;
        let back = EllipsometryView::compute(&design, &back).unwrap();
        assert_ne!(front.psi_deg, back.psi_deg);
        let mut azzam = request(EllipsometryMode::Angular);
        azzam.delta_convention = DeltaConventionChoice::Azzam;
        let azzam = EllipsometryView::compute(&design, &azzam).unwrap();
        assert_eq!(front.psi_deg, azzam.psi_deg);
        for (a, b) in front.delta_deg.iter().zip(&azzam.delta_deg) {
            let sum = (a.unwrap() + b.unwrap()) % 360.0;
            assert!(sum.abs() < 1e-9 || (sum - 360.0).abs() < 1e-9);
        }
    }

    #[test]
    fn a_value_that_does_not_exist_is_null() {
        assert_eq!(
            finite(vec![1.0, f64::NAN, f64::INFINITY]),
            vec![Some(1.0), None, None]
        );
    }

    #[test]
    fn an_angle_or_a_wavelength_that_has_no_result_is_refused() {
        let design = coated();
        for angle in [-1.0, 90.0, f64::NAN] {
            let mut r = request(EllipsometryMode::Spectral);
            r.theta_deg = angle;
            assert!(
                matches!(
                    EllipsometryView::compute(&design, &r),
                    Err(AppError::Angle { .. })
                ),
                "{angle}"
            );
        }
        for angle in [-1.0, f64::NAN] {
            let mut r = request(EllipsometryMode::Angular);
            r.angle_start_deg = angle;
            assert!(
                matches!(
                    EllipsometryView::compute(&design, &r),
                    Err(AppError::Angle { .. })
                ),
                "{angle}"
            );
        }
        // An end past the limit of the sweep is held to it.
        let mut r = request(EllipsometryMode::Angular);
        r.angle_end_deg = 120.0;
        r.angle_step_deg = 20.0;
        let view = EllipsometryView::compute(&design, &r).unwrap();
        assert!(view.x.iter().all(|a| *a <= 89.5));
        for (from, to) in [(0.0, 600.0), (500.0, -1.0), (f64::NAN, 600.0)] {
            let mut r = request(EllipsometryMode::Spectral);
            r.lambda_start_nm = from;
            r.lambda_end_nm = to;
            assert!(
                matches!(
                    EllipsometryView::compute(&design, &r),
                    Err(AppError::NoWavelengths)
                ),
                "{from} {to}"
            );
        }
        let mut r = request(EllipsometryMode::Angular);
        r.lambda_nm = 0.0;
        assert!(matches!(
            EllipsometryView::compute(&design, &r),
            Err(AppError::NoWavelengths)
        ));
    }

    #[test]
    fn a_step_that_gives_too_many_points_is_refused() {
        let mut r = request(EllipsometryMode::Spectral);
        r.lambda_step_nm = 1e-4;
        assert!(matches!(
            EllipsometryView::compute(&coated(), &r),
            Err(AppError::TooManyPoints { .. })
        ));
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error =
            EllipsometryView::compute(&design, &request(EllipsometryMode::Angular)).unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let request: EllipsometryRequest = serde_json::from_str(
            r#"{"mode":"angular","side":"back","deltaConvention":"azzam","lambdaStartNm":400,"lambdaEndNm":800,"lambdaStepNm":0.5,"thetaDeg":65,"lambdaNm":633,"angleStartDeg":45,"angleEndDeg":80,"angleStepDeg":0.5}"#,
        )
        .unwrap();
        assert_eq!(request.mode, EllipsometryMode::Angular);
        assert_eq!(request.side, EllipsometrySideChoice::Back);
        assert_eq!(request.delta_convention, DeltaConventionChoice::Azzam);
        assert_eq!(request.lambda_nm, 633.0);
    }

    #[test]
    fn the_view_is_written_in_the_names_the_ui_reads() {
        let view =
            EllipsometryView::compute(&coated(), &request(EllipsometryMode::Spectral)).unwrap();
        let json = serde_json::to_value(&view).unwrap();
        for key in ["mode", "x", "psiDeg", "deltaDeg"] {
            assert!(json.get(key).is_some(), "{key}");
        }
        assert_eq!(json["mode"], "spectral");
    }
}
