//! The admittance loci of the open design as the Admittance Diagram window asks for
//! them and gets them. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::view::{MaterialRef, material_ref};
use num_complex::Complex64;
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_optics::{
    AdmittanceSide, Locus, LocusPlane, LocusPolarization, admittance_loci, reflection_coefficient,
};
use tmmcore::Polarization;
use ts_rs::TS;

/// The first angle of incidence that has no result, as for a spectrum.
const GRAZING_DEG: f64 = 90.0;

/// Which coating the diagram shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum AdmittanceSideChoice {
    Front,
    Back,
}

/// Natural light is the loci of s and of p.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum AdmittancePolarizationChoice {
    Avg,
    S,
    P,
}

/// What the loci are drawn as: the admittance Y, or the reflection coefficient.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum AdmittancePlane {
    Admittance,
    Reflection,
}

/// What the Admittance Diagram window asks for.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AdmittanceRequest {
    pub side: AdmittanceSideChoice,
    pub polarization: AdmittancePolarizationChoice,
    pub plane: AdmittancePlane,
    pub wavelength_nm: f64,
    /// Angle from the normal in the medium the light arrives from, in degrees.
    pub angle_deg: f64,
}

/// A point of the diagram: the real and the imaginary part.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct AdmittancePoint {
    pub re: f64,
    pub im: f64,
}

/// The polarization of one locus.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum LocusPolarizationView {
    S,
    P,
}

/// The arc of one layer, from the admittance on its substrate side to the one on its
/// outer side. The points are in the plane asked for; one that is not a finite number
/// is left out.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ArcView {
    /// The number the Design Editor gives the layer: 1 is the layer on the substrate.
    pub layer_number: u32,
    pub material: MaterialRef,
    pub re: Vec<f64>,
    pub im: Vec<f64>,
}

/// The three points the diagram marks, in the plane drawn: the substrate's admittance
/// `eta_s`, the whole coating's `Y_0`, and the incident medium's `eta_0`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LocusMarksView {
    pub substrate: AdmittancePoint,
    pub front: AdmittancePoint,
    pub incident: AdmittancePoint,
}

/// The loci of one polarization.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct LocusView {
    pub polarization: LocusPolarizationView,
    pub marks: LocusMarksView,
    /// From the layer on the substrate outward.
    pub arcs: Vec<ArcView>,
}

/// Which boundary a row of the table is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum BoundaryKind {
    Substrate,
    Layer,
    Incident,
}

/// One boundary of the stack and the admittance there, with its reflection coefficient:
/// `|Gamma|^2` is the reflectance the stack would have if it stopped there.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct BoundaryRow {
    pub polarization: LocusPolarizationView,
    pub kind: BoundaryKind,
    /// The layer's number, for a layer.
    pub layer_number: Option<u32>,
    pub material: String,
    pub admittance: AdmittancePoint,
    pub gamma: AdmittancePoint,
}

/// The loci of one coating, and the table of their boundaries.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AdmittanceView {
    pub plane: AdmittancePlane,
    /// One locus, or s and then p.
    pub loci: Vec<LocusView>,
    /// Per polarization: the substrate, each layer from the substrate outward, then the
    /// incident medium.
    pub rows: Vec<BoundaryRow>,
}

impl From<AdmittanceSideChoice> for AdmittanceSide {
    fn from(side: AdmittanceSideChoice) -> AdmittanceSide {
        match side {
            AdmittanceSideChoice::Front => AdmittanceSide::Front,
            AdmittanceSideChoice::Back => AdmittanceSide::Back,
        }
    }
}

impl From<AdmittancePolarizationChoice> for LocusPolarization {
    fn from(polarization: AdmittancePolarizationChoice) -> LocusPolarization {
        match polarization {
            AdmittancePolarizationChoice::Avg => LocusPolarization::Both,
            AdmittancePolarizationChoice::S => LocusPolarization::S,
            AdmittancePolarizationChoice::P => LocusPolarization::P,
        }
    }
}

impl From<AdmittancePlane> for LocusPlane {
    fn from(plane: AdmittancePlane) -> LocusPlane {
        match plane {
            AdmittancePlane::Admittance => LocusPlane::Admittance,
            AdmittancePlane::Reflection => LocusPlane::Reflection,
        }
    }
}

fn point(z: Complex64) -> AdmittancePoint {
    AdmittancePoint { re: z.re, im: z.im }
}

fn polarization(pol: Polarization) -> LocusPolarizationView {
    match pol {
        Polarization::S => LocusPolarizationView::S,
        Polarization::P => LocusPolarizationView::P,
    }
}

/// The points of an arc that are finite numbers.
fn finite_points(re: &[f64], im: &[f64]) -> (Vec<f64>, Vec<f64>) {
    re.iter()
        .zip(im)
        .filter(|(re, im)| re.is_finite() && im.is_finite())
        .map(|(re, im)| (*re, *im))
        .unzip()
}

fn locus_view(design: &Design, locus: &Locus, outer_id: &str) -> (LocusView, Vec<BoundaryRow>) {
    let pol = polarization(locus.polarization);
    let arcs: Vec<ArcView> = locus
        .arcs
        .iter()
        .map(|arc| {
            let (re, im) = finite_points(&arc.re, &arc.im);
            ArcView {
                layer_number: arc.layer_number as u32,
                material: material_ref(design, &arc.material_id),
                re,
                im,
            }
        })
        .collect();

    let row = |kind, layer_number, material: String, y: Complex64| BoundaryRow {
        polarization: pol,
        kind,
        layer_number,
        material,
        admittance: point(y),
        gamma: point(reflection_coefficient(y, locus.incident)),
    };
    let mut rows = vec![row(
        BoundaryKind::Substrate,
        None,
        material_ref(design, &design.substrate.material).name,
        locus.substrate,
    )];
    for (arc, view) in locus.arcs.iter().zip(&arcs) {
        rows.push(row(
            BoundaryKind::Layer,
            Some(view.layer_number),
            view.material.name.clone(),
            locus.interfaces[arc.position],
        ));
    }
    rows.push(row(
        BoundaryKind::Incident,
        None,
        material_ref(design, outer_id).name,
        locus.incident,
    ));

    let view = LocusView {
        polarization: pol,
        marks: LocusMarksView {
            substrate: point(locus.marks.substrate),
            front: point(locus.marks.front),
            incident: point(locus.marks.incident),
        },
        arcs,
    };
    (view, rows)
}

impl AdmittanceView {
    /// The loci of `design` for `request`; none where the side has no layer.
    pub fn compute(
        design: &Design,
        request: &AdmittanceRequest,
    ) -> Result<Option<AdmittanceView>, AppError> {
        if !(0.0..GRAZING_DEG).contains(&request.angle_deg) {
            return Err(AppError::Angle {
                angle_deg: request.angle_deg,
            });
        }
        let Some(loci) = admittance_loci(
            design,
            request.side.into(),
            request.wavelength_nm,
            request.angle_deg,
            request.polarization.into(),
            request.plane.into(),
        )?
        else {
            return Ok(None);
        };
        let outer_id = match request.side {
            AdmittanceSideChoice::Front => design.incident_medium(),
            AdmittanceSideChoice::Back => design.exit_medium(),
        };
        let mut views = Vec::new();
        let mut rows = Vec::new();
        for locus in &loci {
            let (view, locus_rows) = locus_view(design, locus, outer_id);
            views.push(view);
            rows.extend(locus_rows);
        }
        Ok(Some(AdmittanceView {
            plane: request.plane,
            loci: views,
            rows,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tf_design::Layer;

    fn request(
        side: AdmittanceSideChoice,
        polarization: AdmittancePolarizationChoice,
        plane: AdmittancePlane,
    ) -> AdmittanceRequest {
        AdmittanceRequest {
            side,
            polarization,
            plane,
            wavelength_nm: 550.0,
            angle_deg: 0.0,
        }
    }

    /// Two layers on BK7 with a thin one on the back.
    fn coated() -> Design {
        let mut design = Design::new("AR");
        design.front_layers = vec![
            Layer::new("builtin:SiO2", 92.0),
            Layer::new("builtin:TiO2", 55.0),
        ];
        design.back_layers = vec![Layer::new("builtin:MgF2", 99.0)];
        design
    }

    fn compute(
        side: AdmittanceSideChoice,
        pol: AdmittancePolarizationChoice,
        plane: AdmittancePlane,
    ) -> AdmittanceView {
        AdmittanceView::compute(&coated(), &request(side, pol, plane))
            .unwrap()
            .unwrap()
    }

    #[test]
    fn natural_light_is_s_then_p_and_a_single_polarization_is_one_locus() {
        use AdmittancePolarizationChoice::{Avg, P, S};
        let both = compute(
            AdmittanceSideChoice::Front,
            Avg,
            AdmittancePlane::Admittance,
        );
        assert_eq!(
            both.loci.iter().map(|l| l.polarization).collect::<Vec<_>>(),
            vec![LocusPolarizationView::S, LocusPolarizationView::P]
        );
        assert_eq!(
            compute(AdmittanceSideChoice::Front, S, AdmittancePlane::Admittance)
                .loci
                .len(),
            1
        );
        assert_eq!(
            compute(AdmittanceSideChoice::Front, P, AdmittancePlane::Admittance).loci[0]
                .polarization,
            LocusPolarizationView::P
        );
    }

    #[test]
    fn the_arcs_run_from_the_substrate_outward_with_their_materials() {
        let view = compute(
            AdmittanceSideChoice::Front,
            AdmittancePolarizationChoice::S,
            AdmittancePlane::Admittance,
        );
        let arcs = &view.loci[0].arcs;
        assert_eq!(
            arcs.iter().map(|a| a.layer_number).collect::<Vec<_>>(),
            vec![1, 2]
        );
        assert_eq!(arcs[0].material.id, "builtin:TiO2");
        assert_eq!(arcs[1].material.id, "builtin:SiO2");
        assert!(
            arcs.iter()
                .all(|a| a.re.len() == a.im.len() && a.re.len() > 24)
        );
    }

    #[test]
    fn the_table_follows_the_diagram_from_the_substrate_to_the_incident_medium() {
        let view = compute(
            AdmittanceSideChoice::Front,
            AdmittancePolarizationChoice::Avg,
            AdmittancePlane::Admittance,
        );
        // Per polarization: the substrate, two layers, the incident medium.
        assert_eq!(view.rows.len(), 8);
        let s: Vec<&BoundaryRow> = view
            .rows
            .iter()
            .filter(|r| r.polarization == LocusPolarizationView::S)
            .collect();
        assert_eq!(
            s.iter().map(|r| r.kind).collect::<Vec<_>>(),
            vec![
                BoundaryKind::Substrate,
                BoundaryKind::Layer,
                BoundaryKind::Layer,
                BoundaryKind::Incident
            ]
        );
        assert_eq!(s[1].layer_number, Some(1));
        assert_eq!(s[0].material, "BK7 (Schott)");
        assert_eq!(s[3].material, "Air");
        // The substrate's admittance is its index, the incident medium's is 1, and the
        // incident medium reflects nothing against itself.
        assert_eq!(s[0].admittance, view.loci[0].marks.substrate);
        assert!((s[3].admittance.re - 1.0).abs() < 1e-15 && s[3].admittance.im == 0.0);
        assert_eq!(s[3].gamma, AdmittancePoint { re: 0.0, im: 0.0 });
    }

    #[test]
    fn the_reflection_of_the_last_boundary_squares_to_the_reflectance_of_the_coating() {
        let design = coated();
        let view = AdmittanceView::compute(
            &design,
            &request(
                AdmittanceSideChoice::Front,
                AdmittancePolarizationChoice::S,
                AdmittancePlane::Admittance,
            ),
        )
        .unwrap()
        .unwrap();
        let last_layer = view
            .rows
            .iter()
            .rfind(|r| r.kind == BoundaryKind::Layer)
            .unwrap();
        let reflectance = last_layer.gamma.re.powi(2) + last_layer.gamma.im.powi(2);
        let spectrum =
            tf_optics::spectrum(&design, &[550.0], 0.0, tf_optics::EvalMode::Front).unwrap();
        assert!(
            (reflectance - spectrum.s.reflectance[0]).abs() < 1e-12,
            "{reflectance}"
        );
    }

    #[test]
    fn a_side_with_no_layer_has_no_diagram() {
        let mut design = coated();
        design.back_layers.clear();
        let none = AdmittanceView::compute(
            &design,
            &request(
                AdmittanceSideChoice::Back,
                AdmittancePolarizationChoice::S,
                AdmittancePlane::Admittance,
            ),
        )
        .unwrap();
        assert!(none.is_none());
    }

    #[test]
    fn the_back_coating_is_seen_from_the_exit_medium() {
        let view = compute(
            AdmittanceSideChoice::Back,
            AdmittancePolarizationChoice::S,
            AdmittancePlane::Reflection,
        );
        assert_eq!(view.plane, AdmittancePlane::Reflection);
        assert_eq!(view.loci[0].arcs.len(), 1);
        assert_eq!(view.loci[0].arcs[0].material.id, "builtin:MgF2");
        // In the reflection plane a lossless coating stays in the unit circle.
        let arc = &view.loci[0].arcs[0];
        assert!(
            arc.re
                .iter()
                .zip(&arc.im)
                .all(|(re, im)| re.hypot(*im) <= 1.0 + 1e-12)
        );
    }

    #[test]
    fn an_angle_that_has_no_result_is_refused() {
        for angle in [-1.0, 90.0, f64::NAN] {
            let mut r = request(
                AdmittanceSideChoice::Front,
                AdmittancePolarizationChoice::S,
                AdmittancePlane::Admittance,
            );
            r.angle_deg = angle;
            assert!(
                matches!(
                    AdmittanceView::compute(&coated(), &r),
                    Err(AppError::Angle { .. })
                ),
                "{angle}"
            );
        }
    }

    #[test]
    fn a_material_the_design_cannot_resolve_is_the_reason() {
        let mut design = coated();
        design.front_layers.push(Layer::new("user:Gone", 40.0));
        let error = AdmittanceView::compute(
            &design,
            &request(
                AdmittanceSideChoice::Front,
                AdmittancePolarizationChoice::S,
                AdmittancePlane::Admittance,
            ),
        )
        .unwrap_err();
        assert!(error.to_string().contains("user:Gone"), "{error}");
    }

    #[test]
    fn a_wavelength_that_is_not_positive_is_refused() {
        let mut r = request(
            AdmittanceSideChoice::Front,
            AdmittancePolarizationChoice::S,
            AdmittancePlane::Admittance,
        );
        r.wavelength_nm = 0.0;
        assert!(AdmittanceView::compute(&coated(), &r).is_err());
    }

    #[test]
    fn a_request_is_read_from_the_json_the_ui_sends() {
        let request: AdmittanceRequest = serde_json::from_str(
            r#"{"side":"back","polarization":"avg","plane":"reflection","wavelengthNm":632.8,"angleDeg":30}"#,
        )
        .unwrap();
        assert_eq!(request.side, AdmittanceSideChoice::Back);
        assert_eq!(request.polarization, AdmittancePolarizationChoice::Avg);
        assert_eq!(request.plane, AdmittancePlane::Reflection);
        assert_eq!(request.wavelength_nm, 632.8);
    }

    #[test]
    fn the_view_is_written_in_the_names_the_ui_reads() {
        let view = compute(
            AdmittanceSideChoice::Front,
            AdmittancePolarizationChoice::S,
            AdmittancePlane::Admittance,
        );
        let json = serde_json::to_value(&view).unwrap();
        for key in ["plane", "loci", "rows"] {
            assert!(json.get(key).is_some(), "{key}");
        }
        let locus = &json["loci"][0];
        for key in ["polarization", "marks", "arcs"] {
            assert!(locus.get(key).is_some(), "{key}");
        }
        for key in ["layerNumber", "material", "re", "im"] {
            assert!(locus["arcs"][0].get(key).is_some(), "{key}");
        }
        for key in [
            "polarization",
            "kind",
            "layerNumber",
            "material",
            "admittance",
            "gamma",
        ] {
            assert!(json["rows"][0].get(key).is_some(), "{key}");
        }
    }
}
