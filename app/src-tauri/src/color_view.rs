//! The colour of the open design as the Color Evaluation window asks for it and gets
//! it. These types cross into TypeScript: `npm run types` writes their definitions to
//! `app/src/backend/types/`.

use crate::error::AppError;
use crate::spectrum_view::{EvaluationMode, MAX_POINTS};
use serde::{Deserialize, Serialize};
use tf_color::{
    ColorReport, Illuminant, Observer, chromaticity_xy, color_report, lab_difference,
    planckian_xyz, spectrum_locus, uv_prime,
};
use tf_design::Design;
use tf_optics::{OpticsError, resolve_eval_mode, spectrum, wavelength_grid_up_to};
use ts_rs::TS;

/// The first angle of incidence that has no result, as for a spectrum.
const GRAZING_DEG: f64 = 90.0;

/// The band the colour is integrated over, in nm.
const BAND_NM: [f64; 2] = [380.0, 780.0];

/// The Planckian locus is drawn from 1000 K to 100 000 K, past which it barely moves, at
/// 160 temperatures evenly spaced in log T: the straight segments between them stay
/// within 3e-5 of the curve in x, y, well under a pixel.
const PLANCKIAN_FROM_K: f64 = 1000.0;
const PLANCKIAN_TO_K: f64 = 100_000.0;
const PLANCKIAN_STEPS: usize = 160;

/// The temperatures of common sources the Planckian locus is marked at, in K.
const PLANCKIAN_MARKS_K: [f64; 6] = [1500.0, 2000.0, 3000.0, 4000.0, 6500.0, 10_000.0];

/// Reflection or transmission.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
pub enum ColorResponse {
    R,
    T,
}

/// Natural light, or s or p.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum ColorPolarization {
    Avg,
    S,
    P,
}

/// The standard observer: CIE 1931 at 2 degrees or CIE 1964 at 10.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
pub enum ColorObserver {
    #[serde(rename = "2")]
    Two,
    #[serde(rename = "10")]
    Ten,
}

/// The standard illuminant the spectrum is weighted with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
pub enum ColorIlluminant {
    D65,
    D50,
    A,
    E,
}

impl From<ColorObserver> for Observer {
    fn from(observer: ColorObserver) -> Observer {
        match observer {
            ColorObserver::Two => Observer::Two,
            ColorObserver::Ten => Observer::Ten,
        }
    }
}

impl From<ColorIlluminant> for Illuminant {
    fn from(illuminant: ColorIlluminant) -> Illuminant {
        match illuminant {
            ColorIlluminant::D65 => Illuminant::D65,
            ColorIlluminant::D50 => Illuminant::D50,
            ColorIlluminant::A => Illuminant::A,
            ColorIlluminant::E => Illuminant::E,
        }
    }
}

/// What the Color Evaluation window asks for.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ColorRequest {
    pub response: ColorResponse,
    pub polarization: ColorPolarization,
    /// Angles from the normal in the incident medium, in degrees. None is 0.
    pub angles_deg: Vec<f64>,
    pub observer: ColorObserver,
    pub illuminant: ColorIlluminant,
    /// The step of the spectrum the colour is integrated on, in nm. A feature narrower
    /// than the step is not seen. A step that is not positive is 5 nm.
    pub step_nm: f64,
}

/// Tristimulus values.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ColorXyz {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// A point of the CIE 1931 x, y diagram.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ColorXy {
    pub x: f64,
    pub y: f64,
}

/// A point of the CIE 1976 u', v' diagram.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ColorUv {
    pub u: f64,
    pub v: f64,
}

/// CIE L*a*b* with chroma and hue angle in degrees.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ColorLab {
    pub l: f64,
    pub a: f64,
    pub b: f64,
    pub chroma: f64,
    pub hue_deg: f64,
}

/// CIE L*u*v* with chroma, hue angle in degrees and saturation.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ColorLuv {
    pub l: f64,
    pub u: f64,
    pub v: f64,
    pub chroma: f64,
    pub hue_deg: f64,
    pub saturation: f64,
}

/// Hunter Lab.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ColorHunter {
    pub l: f64,
    pub a: f64,
    pub b: f64,
}

/// How the colour at an angle differs from the colour at the first angle.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ColorDifference {
    pub d_l: f64,
    pub d_a: f64,
    pub d_b: f64,
    /// The straight distance in CIELAB.
    pub d_e_ab: f64,
    /// CIEDE2000.
    pub d_e_00: f64,
}

/// The colour at one angle. A value a colour does not have is null: a dominant
/// wavelength for a purple, a complementary one for any other colour, a CCT and Duv
/// where the nearest blackbody is outside 1000 K to 10^6 K, and a CCT alone where the
/// colour is more than 0.05 from the Planckian locus.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AngleColor {
    pub angle_deg: f64,
    pub xyz: ColorXyz,
    pub xy: ColorXy,
    pub lab: ColorLab,
    pub luv: ColorLuv,
    pub hunter: ColorHunter,
    pub uv_prime: ColorUv,
    pub uv_1960: ColorUv,
    pub dominant_nm: Option<f64>,
    pub complementary_nm: Option<f64>,
    /// Excitation purity as a fraction.
    pub purity: f64,
    pub cct_k: Option<f64>,
    pub duv: Option<f64>,
    /// The sRGB swatch scaled against a perfect white reflector, channels 0 to 255.
    pub swatch: [u8; 3],
    /// The swatch with its brightest channel at full, which shows the hue of a dim colour.
    pub swatch_fit: [u8; 3],
    pub difference: ColorDifference,
}

/// A wavelength on the spectrum locus.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LocusMark {
    pub wavelength_nm: f64,
    pub xy: ColorXy,
    pub uv_prime: ColorUv,
}

/// A temperature on the Planckian locus.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlanckianMark {
    pub kelvin: f64,
    pub xy: ColorXy,
    pub uv_prime: ColorUv,
}

/// The colour of the open design at each angle asked for, in that order, with what the
/// two chromaticity diagrams are drawn from.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ColorView {
    pub mode: EvaluationMode,
    /// The illuminant's white on the same grid, with Y 100.
    pub white: ColorXyz,
    pub white_xy: ColorXy,
    pub white_uv_prime: ColorUv,
    pub angles: Vec<AngleColor>,
    /// The spectrum locus of the observer at every 5 nm, 380 to 780.
    pub locus: Vec<LocusMark>,
    pub planckian: Vec<PlanckianMark>,
    /// The Planckian locus at the temperatures of common sources.
    pub planckian_marks: Vec<PlanckianMark>,
}

impl ColorView {
    /// The colour of `design` for `request`, in the evaluation the design's surface mode
    /// calls for ([`resolve_eval_mode`]), from the spectrum on 380 to 780 nm at the
    /// request's step.
    pub fn compute(design: &Design, request: &ColorRequest) -> Result<ColorView, AppError> {
        let angles = if request.angles_deg.is_empty() {
            vec![0.0]
        } else {
            request.angles_deg.clone()
        };
        if let Some(&angle_deg) = angles.iter().find(|a| !(0.0..GRAZING_DEG).contains(*a)) {
            return Err(AppError::Angle { angle_deg });
        }
        let wavelengths_nm = wavelength_grid_up_to(
            BAND_NM[0],
            BAND_NM[1],
            request.step_nm,
            MAX_POINTS / angles.len(),
        )
        .map_err(|error| match error {
            OpticsError::GridTooLarge => AppError::TooManyPoints { limit: MAX_POINTS },
            other => AppError::Optics(other),
        })?;
        let mode = resolve_eval_mode(design);
        let observer = Observer::from(request.observer);
        let illuminant = Illuminant::from(request.illuminant);

        let reports = angles
            .iter()
            .map(|&angle_deg| {
                let result = spectrum(design, &wavelengths_nm, angle_deg, mode)?;
                let curves = match request.polarization {
                    ColorPolarization::Avg => result.average(),
                    ColorPolarization::S => result.s,
                    ColorPolarization::P => result.p,
                };
                let values = match request.response {
                    ColorResponse::R => curves.reflectance,
                    ColorResponse::T => curves.transmittance,
                };
                Ok(color_report(&wavelengths_nm, &values, observer, illuminant))
            })
            .collect::<Result<Vec<ColorReport>, AppError>>()?;

        let first = reports[0];
        let angles = angles
            .iter()
            .zip(&reports)
            .map(|(&angle_deg, report)| angle_color(angle_deg, report, &first))
            .collect();
        Ok(ColorView {
            mode: mode.into(),
            white: xyz(first.white),
            white_xy: xy(first.white_xy),
            white_uv_prime: uv(uv_prime(first.white)),
            angles,
            locus: spectrum_locus(observer)
                .into_iter()
                .map(|p| {
                    let chromaticity = tf_color::Xy { x: p.x, y: p.y };
                    LocusMark {
                        wavelength_nm: p.lambda_nm,
                        xy: xy(chromaticity),
                        uv_prime: uv(uv_of_chromaticity(chromaticity)),
                    }
                })
                .collect(),
            planckian: log_spaced(PLANCKIAN_FROM_K, PLANCKIAN_TO_K, PLANCKIAN_STEPS)
                .into_iter()
                .map(|kelvin| planckian_mark(kelvin, observer))
                .collect(),
            planckian_marks: PLANCKIAN_MARKS_K
                .into_iter()
                .map(|kelvin| planckian_mark(kelvin, observer))
                .collect(),
        })
    }
}

fn xyz(v: tf_color::Xyz) -> ColorXyz {
    ColorXyz {
        x: v.x,
        y: v.y,
        z: v.z,
    }
}

fn xy(v: tf_color::Xy) -> ColorXy {
    ColorXy { x: v.x, y: v.y }
}

fn uv(v: tf_color::UvPrime) -> ColorUv {
    ColorUv { u: v.u, v: v.v }
}

/// u', v' of a chromaticity, taken at unit luminance.
fn uv_of_chromaticity(chromaticity: tf_color::Xy) -> tf_color::UvPrime {
    uv_prime(tf_color::xy_to_xyz(chromaticity, 1.0))
}

/// `count` values from `from` to `to`, evenly spaced in the logarithm.
fn log_spaced(from: f64, to: f64, count: usize) -> Vec<f64> {
    (0..count)
        .map(|i| from * (to / from).powf(i as f64 / (count - 1) as f64))
        .collect()
}

fn planckian_mark(kelvin: f64, observer: Observer) -> PlanckianMark {
    let tristimulus = planckian_xyz(kelvin, observer);
    PlanckianMark {
        kelvin,
        xy: xy(chromaticity_xy(tristimulus)),
        uv_prime: uv(uv_prime(tristimulus)),
    }
}

fn angle_color(angle_deg: f64, report: &ColorReport, first: &ColorReport) -> AngleColor {
    let lab = report.lab;
    let luv = report.luv;
    let difference = lab_difference(&first.lab, &lab);
    let finite = |v: f64| v.is_finite().then_some(v);
    AngleColor {
        angle_deg,
        xyz: xyz(report.xyz),
        xy: xy(report.xy),
        lab: ColorLab {
            l: lab.l,
            a: lab.a,
            b: lab.b,
            chroma: lab.chroma,
            hue_deg: lab.hue_deg,
        },
        luv: ColorLuv {
            l: luv.l,
            u: luv.u,
            v: luv.v,
            chroma: luv.chroma,
            hue_deg: luv.hue_deg,
            saturation: luv.saturation,
        },
        hunter: ColorHunter {
            l: report.hunter.l,
            a: report.hunter.a,
            b: report.hunter.b,
        },
        uv_prime: uv(report.uv_prime),
        uv_1960: ColorUv {
            u: report.uv_1960.u,
            v: report.uv_1960.v,
        },
        dominant_nm: report.dominant.dominant_nm,
        complementary_nm: report.dominant.complementary_nm,
        purity: report.dominant.purity,
        cct_k: finite(report.cct.cct_k),
        duv: finite(report.cct.duv),
        swatch: report.swatch(false),
        swatch_fit: report.swatch(true),
        difference: ColorDifference {
            d_l: difference.d_l,
            d_a: difference.d_a,
            d_b: difference.d_b,
            d_e_ab: difference.d_e_ab,
            d_e_00: difference.d_e_00,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use tf_design::Layer;

    fn request(response: ColorResponse, angles: &[f64]) -> ColorRequest {
        ColorRequest {
            response,
            polarization: ColorPolarization::Avg,
            angles_deg: angles.to_vec(),
            observer: ColorObserver::Two,
            illuminant: ColorIlluminant::D65,
            step_nm: 5.0,
        }
    }

    /// Two layers on BK7, the back coating left bare.
    fn coated() -> Design {
        let mut design = Design::new("AR");
        design.front_layers = vec![
            Layer::new("builtin:SiO2", 92.0),
            Layer::new("builtin:TiO2", 55.0),
        ];
        design
    }

    #[test]
    fn the_first_angle_is_the_reference_of_the_differences() {
        let view = ColorView::compute(&coated(), &request(ColorResponse::R, &[0.0, 40.0])).unwrap();
        assert_eq!(view.angles.len(), 2);
        let first = view.angles[0].difference;
        assert_eq!(
            (first.d_l, first.d_a, first.d_b, first.d_e_ab, first.d_e_00),
            (0.0, 0.0, 0.0, 0.0, 0.0)
        );
        assert!(view.angles[1].difference.d_e_ab > 0.0);
        assert_eq!(view.angles[1].angle_deg, 40.0);
    }

    #[test]
    fn no_angle_is_normal_incidence() {
        let view = ColorView::compute(&coated(), &request(ColorResponse::T, &[])).unwrap();
        assert_eq!(view.angles.len(), 1);
        assert_eq!(view.angles[0].angle_deg, 0.0);
    }

    #[test]
    fn a_coated_surface_reflects_little_and_transmits_most() {
        let design = coated();
        let reflected = ColorView::compute(&design, &request(ColorResponse::R, &[0.0])).unwrap();
        let transmitted = ColorView::compute(&design, &request(ColorResponse::T, &[0.0])).unwrap();
        assert!(reflected.angles[0].xyz.y < 20.0);
        assert!(transmitted.angles[0].xyz.y > 80.0);
        // The same illuminant and grid: the same white.
        assert_eq!(reflected.white, transmitted.white);
    }

    #[test]
    fn the_diagrams_come_with_their_loci() {
        let view = ColorView::compute(&coated(), &request(ColorResponse::R, &[0.0])).unwrap();
        assert_eq!(view.locus.len(), 81);
        assert_eq!(view.locus[0].wavelength_nm, 380.0);
        assert_eq!(view.planckian.len(), PLANCKIAN_STEPS);
        assert_eq!(view.planckian[0].kelvin, PLANCKIAN_FROM_K);
        assert!((view.planckian[PLANCKIAN_STEPS - 1].kelvin - PLANCKIAN_TO_K).abs() < 1e-6);
        assert_eq!(view.planckian_marks.len(), PLANCKIAN_MARKS_K.len());
        // D65 is at x = 0.3127, y = 0.3290 and u' = 0.1978, v' = 0.4683 (CIE 15:2004).
        assert!((view.white_xy.x - 0.3127).abs() < 2e-4);
        assert!((view.white_uv_prime.u - 0.1978).abs() < 2e-4);
        assert!((view.white_uv_prime.v - 0.4683).abs() < 2e-4);
        // Monochromatic 520 nm light is green: v' near 0.58 on the 2 degree locus.
        let green = view
            .locus
            .iter()
            .find(|m| m.wavelength_nm == 520.0)
            .unwrap();
        assert!((green.uv_prime.v - 0.58).abs() < 0.02, "{green:?}");
    }

    #[test]
    fn the_surface_mode_picks_the_evaluation() {
        let mut design = coated();
        design.surface_mode = Some("symmetric".to_string());
        let view = ColorView::compute(&design, &request(ColorResponse::R, &[0.0])).unwrap();
        assert_eq!(view.mode, EvaluationMode::Total);
    }

    #[test]
    fn an_angle_outside_zero_to_ninety_is_refused() {
        for angle in [-1.0, 90.0, f64::NAN] {
            let error = ColorView::compute(&coated(), &request(ColorResponse::R, &[0.0, angle]))
                .unwrap_err();
            assert!(matches!(error, AppError::Angle { .. }), "{angle}");
        }
    }

    #[test]
    fn a_step_that_gives_too_many_points_is_refused() {
        let mut fine = request(ColorResponse::R, &[0.0]);
        fine.step_nm = 1e-4;
        assert!(matches!(
            ColorView::compute(&coated(), &fine),
            Err(AppError::TooManyPoints { .. })
        ));
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error = ColorView::compute(&design, &request(ColorResponse::R, &[0.0])).unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let request: ColorRequest = serde_json::from_str(
            r#"{"response":"T","polarization":"p","anglesDeg":[0,30],"observer":"10","illuminant":"A","stepNm":0.5}"#,
        )
        .unwrap();
        assert_eq!(request.response, ColorResponse::T);
        assert_eq!(request.polarization, ColorPolarization::P);
        assert_eq!(request.observer, ColorObserver::Ten);
        assert_eq!(request.illuminant, ColorIlluminant::A);
        assert_eq!(request.step_nm, 0.5);
    }

    #[test]
    fn the_view_is_written_in_the_names_the_ui_reads() {
        let view = ColorView::compute(&coated(), &request(ColorResponse::R, &[0.0])).unwrap();
        let json = serde_json::to_value(&view).unwrap();
        for key in [
            "mode",
            "white",
            "whiteXy",
            "whiteUvPrime",
            "angles",
            "locus",
            "planckian",
            "planckianMarks",
        ] {
            assert!(json.get(key).is_some(), "{key}");
        }
        let angle = &json["angles"][0];
        for key in [
            "angleDeg",
            "xyz",
            "xy",
            "lab",
            "luv",
            "hunter",
            "uvPrime",
            "uv1960",
            "dominantNm",
            "complementaryNm",
            "purity",
            "cctK",
            "duv",
            "swatch",
            "swatchFit",
            "difference",
        ] {
            assert!(angle.get(key).is_some(), "{key}");
        }
        assert!(angle["lab"].get("hueDeg").is_some());
        assert!(angle["difference"].get("dE00").is_some());
    }

    // The designs of the JavaScript corpus against its Color Evaluation window.

    #[derive(serde::Deserialize)]
    struct File {
        designs: Vec<RecordedDesign>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedDesign {
        name: String,
        mode: String,
        cases: Vec<RecordedCase>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedCase {
        response: String,
        polarization: String,
        angles_deg: Vec<f64>,
        observer: String,
        illuminant: String,
        step_nm: f64,
        reports: Vec<RecordedReport>,
    }

    #[derive(serde::Deserialize)]
    struct RecordedReport {
        angle_deg: f64,
        xyz: [f64; 3],
        xy: [f64; 2],
        white: [f64; 3],
        lab: [f64; 5],
        luv: [f64; 6],
        hunter: [f64; 3],
        uv_prime: [f64; 2],
        uv_1960: [f64; 2],
        dominant_nm: Option<f64>,
        complementary_nm: Option<f64>,
        purity: f64,
        cct_k: Option<f64>,
        duv: Option<f64>,
        swatch: [u8; 3],
        difference: [f64; 5],
    }

    /// A kind of difference with its allowance and the worst one seen.
    struct Worst {
        kind: &'static str,
        allowed: f64,
        worst: f64,
        at: String,
        count: usize,
    }

    impl Worst {
        fn new(kind: &'static str, allowed: f64) -> Worst {
            Worst {
                kind,
                allowed,
                worst: 0.0,
                at: String::new(),
                count: 0,
            }
        }

        /// `got` against `want`, relative for a large `want` and absolute, in units of
        /// `scale`, for a small one.
        fn check(&mut self, got: f64, want: f64, scale: f64, at: &str) {
            self.count += 1;
            let difference = (got - want).abs() / want.abs().max(scale);
            assert!(
                difference <= self.allowed,
                "{at}: {} off by {difference:e} ({got} against {want}), allowed {:e}",
                self.kind,
                self.allowed
            );
            if difference > self.worst {
                self.worst = difference;
                self.at = at.to_string();
            }
        }

        fn report(&self) {
            println!(
                "  worst {:<22} {:.1e} of {:.0e}  ({} comparisons, at {})",
                self.kind, self.worst, self.allowed, self.count, self.at
            );
        }
    }

    fn present(got: Option<f64>, want: Option<f64>, at: &str, worst: &mut Worst) {
        match (got, want) {
            (None, None) => {}
            (Some(g), Some(w)) => worst.check(g, w, 1.0, at),
            _ => panic!("{at}: {} has {got:?} against {want:?}", worst.kind),
        }
    }

    fn corpus_request(case: &RecordedCase) -> ColorRequest {
        ColorRequest {
            response: if case.response == "R" {
                ColorResponse::R
            } else {
                ColorResponse::T
            },
            polarization: match case.polarization.as_str() {
                "s" => ColorPolarization::S,
                "p" => ColorPolarization::P,
                _ => ColorPolarization::Avg,
            },
            angles_deg: case.angles_deg.clone(),
            observer: if case.observer == "10" {
                ColorObserver::Ten
            } else {
                ColorObserver::Two
            },
            illuminant: match case.illuminant.as_str() {
                "D50" => ColorIlluminant::D50,
                "A" => ColorIlluminant::A,
                "E" => ColorIlluminant::E,
                _ => ColorIlluminant::D65,
            },
            step_nm: case.step_nm,
        }
    }

    #[test]
    fn colours_match_the_color_evaluation_window_on_every_corpus_design() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/color_window.json");
        let file: File = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        // The spectrum is the optics crate's, which matches the JavaScript's to about 1e-13
        // relative, and the colour a sum and a quotient of it; the cube root of CIELAB, the
        // arctangent of the hue and the iteration of the CCT add a little.
        let mut tristimulus = Worst::new("tristimulus", 1e-13);
        let mut chromaticity = Worst::new("chromaticity", 1e-13);
        let mut spaces = Worst::new("Lab, Luv, Hunter", 1e-11);
        let mut hue = Worst::new("hue angle, degrees", 1e-9);
        let mut locus = Worst::new("dominant wavelength", 1e-12);
        let mut temperature = Worst::new("CCT and Duv", 1e-10);
        let mut differences = Worst::new("colour difference", 1e-11);
        let mut designs = 0;
        let mut swatch_misses = 0;
        for recorded in &file.designs {
            designs += 1;
            let design = Design::read(
                &Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../../crates/tf-design/tests/data/designs")
                    .join(format!("{}.tfs", recorded.name)),
            )
            .unwrap();
            for case in &recorded.cases {
                let view = ColorView::compute(&design, &corpus_request(case))
                    .unwrap_or_else(|e| panic!("{}: {e}", recorded.name));
                let mode = match view.mode {
                    EvaluationMode::Front => "front",
                    EvaluationMode::Back => "back",
                    EvaluationMode::Total => "total",
                };
                assert_eq!(mode, recorded.mode, "{}", recorded.name);
                assert_eq!(view.angles.len(), case.reports.len());
                for (got, want) in view.angles.iter().zip(&case.reports) {
                    let at = format!(
                        "{} {}{} {} deg observer {} {} step {}",
                        recorded.name,
                        case.response,
                        case.polarization,
                        want.angle_deg,
                        case.observer,
                        case.illuminant,
                        case.step_nm
                    );
                    assert_eq!(got.angle_deg, want.angle_deg);
                    for (g, w) in [
                        (got.xyz.x, want.xyz[0]),
                        (got.xyz.y, want.xyz[1]),
                        (got.xyz.z, want.xyz[2]),
                        (view.white.x, want.white[0]),
                        (view.white.y, want.white[1]),
                        (view.white.z, want.white[2]),
                    ] {
                        tristimulus.check(g, w, 1.0, &at);
                    }
                    for (g, w) in [
                        (got.xy.x, want.xy[0]),
                        (got.xy.y, want.xy[1]),
                        (got.uv_prime.u, want.uv_prime[0]),
                        (got.uv_prime.v, want.uv_prime[1]),
                        (got.uv_1960.u, want.uv_1960[0]),
                        (got.uv_1960.v, want.uv_1960[1]),
                    ] {
                        chromaticity.check(g, w, 1.0, &at);
                    }
                    for (g, w) in [
                        (got.lab.l, want.lab[0]),
                        (got.lab.a, want.lab[1]),
                        (got.lab.b, want.lab[2]),
                        (got.lab.chroma, want.lab[3]),
                        (got.luv.l, want.luv[0]),
                        (got.luv.u, want.luv[1]),
                        (got.luv.v, want.luv[2]),
                        (got.luv.chroma, want.luv[3]),
                        (got.luv.saturation, want.luv[5]),
                        (got.hunter.l, want.hunter[0]),
                        (got.hunter.a, want.hunter[1]),
                        (got.hunter.b, want.hunter[2]),
                    ] {
                        spaces.check(g, w, 1.0, &at);
                    }
                    // A hue has no direction where the chroma is rounding noise.
                    for (g, w, chroma) in [
                        (got.lab.hue_deg, want.lab[4], want.lab[3]),
                        (got.luv.hue_deg, want.luv[4], want.luv[3]),
                    ] {
                        if chroma > 1e-6 {
                            let turn = (g - w).abs() % 360.0;
                            hue.check(turn.min(360.0 - turn), 0.0, 1.0, &at);
                        }
                    }
                    present(got.dominant_nm, want.dominant_nm, &at, &mut locus);
                    present(got.complementary_nm, want.complementary_nm, &at, &mut locus);
                    locus.check(got.purity, want.purity, 1.0, &at);
                    present(got.cct_k, want.cct_k, &at, &mut temperature);
                    present(got.duv, want.duv, &at, &mut temperature);
                    for (g, w) in [
                        (got.difference.d_l, want.difference[0]),
                        (got.difference.d_a, want.difference[1]),
                        (got.difference.d_b, want.difference[2]),
                        (got.difference.d_e_ab, want.difference[3]),
                        (got.difference.d_e_00, want.difference[4]),
                    ] {
                        differences.check(g, w, 1.0, &at);
                    }
                    for (g, w) in got.swatch.iter().zip(want.swatch) {
                        if g.abs_diff(w) > 0 {
                            swatch_misses += 1;
                            println!("  swatch channel {g} against {w}: {at}");
                        }
                    }
                }
            }
        }
        for worst in [
            &tristimulus,
            &chromaticity,
            &spaces,
            &hue,
            &locus,
            &temperature,
            &differences,
        ] {
            worst.report();
        }
        println!("  {designs} designs, swatch channels differing: {swatch_misses}");
        assert!(designs >= 20);
        assert_eq!(swatch_misses, 0);
    }
}
