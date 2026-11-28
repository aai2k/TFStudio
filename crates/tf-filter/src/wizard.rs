//! What the Filter Design wizard asks for, at the level of its JSON: the setup of the first four
//! steps, the curve drawn in any step, the structure of a prototype row, the finished filter, and
//! the integer search with its progress.
//!
//! The wizard's fields are angles at the finished filter, while steps 1 to 5 evaluate the filter
//! embedded in its substrate, so every angle is converted here (45 degrees in air is 27.8 degrees
//! in BK7).

use crate::adjust::{AdjustRequest, ArMode, adjust_to_incident_medium};
use crate::error::FilterError;
use crate::family::{
    FamilyRequest, MIRROR_MAX, MIRROR_MIN, ORDER_MAX, ORDER_MIN, build_prototype_family,
    recommend_cavities,
};
use crate::materials::{Materials, Tag};
use crate::prototype::{
    Layer, Role, build_layers, coupled_mirrors, coupling_order, js_round, layer_count, qw_thickness,
    structure_thickness,
};
use crate::reference::design_reference;
use crate::search::{Candidate, SearchRequest, global_integer_search};
use crate::spectrum::{embedded_t, incident_t};
use crate::target::{Band, Pol, Target, TargetRequest, build_target, ideal_curve};
use crate::tilt::embedded_angle_deg;
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use tf_design::Design;

/// The wizard's parameters that the engine reads.
#[derive(Clone, Debug)]
pub struct Params {
    pub mat_h: String,
    pub mat_l: String,
    pub substrate: String,
    pub incident: String,
    pub lambda0_nm: f64,
    pub pass_half_nm: f64,
    pub stop_half_nm: f64,
    /// Percent.
    pub pass_level: f64,
    /// Percent.
    pub stop_level: f64,
    /// The working angle in the incident medium, degrees; 0 for normal incidence.
    pub aoi_deg: f64,
    /// The largest angle the passband is held over, degrees in the incident medium.
    pub held_deg: f64,
    pub pol: Pol,
}

fn number(v: &Value, key: &str, default: f64) -> f64 {
    v.get(key).and_then(Value::as_f64).unwrap_or(default)
}

fn text(v: &Value, key: &str) -> Result<String, FilterError> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| FilterError::Request(format!("The request has no {key}.")))
}

impl Params {
    /// Reads `{ matH, matL, substrateMaterial, incidentMedium, lambda0_nm, passHalf_nm,
    /// stopHalf_nm, passLevel, stopLevel, aoi, heldAoi, pol }`.
    ///
    /// # Errors
    /// A missing material.
    pub fn from_json(v: &Value) -> Result<Params, FilterError> {
        let aoi = number(v, "aoi", 0.0);
        Ok(Params {
            mat_h: text(v, "matH")?,
            mat_l: text(v, "matL")?,
            substrate: text(v, "substrateMaterial")?,
            incident: text(v, "incidentMedium")?,
            lambda0_nm: number(v, "lambda0_nm", 600.0),
            pass_half_nm: number(v, "passHalf_nm", 1.5),
            stop_half_nm: number(v, "stopHalf_nm", 4.5),
            pass_level: number(v, "passLevel", 89.13),
            stop_level: number(v, "stopLevel", 0.1),
            aoi_deg: aoi,
            held_deg: number(v, "heldAoi", aoi).max(aoi),
            pol: Pol::parse(v.get("pol").and_then(Value::as_str).unwrap_or("avg")),
        })
    }

    fn materials(&self, design: &Design) -> Result<Materials, FilterError> {
        Materials::resolve(
            design,
            &self.mat_h,
            &self.mat_l,
            &self.substrate,
            &self.incident,
        )
    }

    fn shape_factor(&self) -> f64 {
        if self.pass_half_nm > 0.0 {
            self.stop_half_nm / self.pass_half_nm
        } else {
            0.0
        }
    }

    fn embedded_aoi(&self, m: &Materials, aoi_deg: f64) -> f64 {
        embedded_angle_deg(
            aoi_deg,
            m.incident(self.lambda0_nm).re,
            m.substrate(self.lambda0_nm).re,
        )
    }

    /// The target the step-5 search minimises, in the embedded frame.
    fn search_target(&self, m: &Materials) -> Target {
        let embedded = self.embedded_aoi(m, self.aoi_deg);
        build_target(&TargetRequest {
            lambda0_nm: self.lambda0_nm,
            half_pass_nm: self.pass_half_nm,
            half_stop_nm: self.stop_half_nm,
            pass_level: self.pass_level,
            aoi_deg: embedded,
            pol: self.pol,
            hold_aoi_deg: if self.held_deg > self.aoi_deg {
                self.embedded_aoi(m, self.held_deg)
            } else {
                0.0
            },
        })
    }

    /// The target points the merit scores, drawn over the previews.
    fn plain_target(&self) -> Target {
        build_target(&TargetRequest {
            pass_level: self.pass_level,
            ..TargetRequest::new(self.lambda0_nm, self.pass_half_nm, self.stop_half_nm)
        })
    }

    fn real_indices(&self, m: &Materials, wavelength_nm: f64) -> (f64, f64, f64) {
        (
            m.h(wavelength_nm).re,
            m.l(wavelength_nm).re,
            m.substrate(wavelength_nm).re,
        )
    }
}

fn points_json(target: &Target) -> Value {
    Value::Array(
        target
            .points
            .iter()
            .map(|p| json!({ "lambda": p.lambda_nm, "target": p.target, "band": if p.band == Band::Pass { "pass" } else { "stop" }, "sigma": p.sigma }))
            .collect(),
    )
}

fn tag_name(tag: Tag) -> &'static str {
    if tag == Tag::H { "H" } else { "L" }
}

fn layers_json(layers: &[Layer]) -> Value {
    Value::Array(
        layers
            .iter()
            .map(|l| json!({ "tag": tag_name(l.tag), "d": l.d }))
            .collect(),
    )
}

/// The layers of an embedded prototype with the part each plays: a mirror, a spacer of some
/// order, or a layer of the coat.
fn structured_layers_json(layers: &[Layer]) -> Value {
    Value::Array(
        layers
            .iter()
            .map(|l| {
                let role = match l.role {
                    Role::Mirror => "mirror",
                    Role::Spacer => "spacer",
                    Role::Ar => "ar",
                };
                json!({ "tag": tag_name(l.tag), "role": role, "order": l.order, "d": l.d })
            })
            .collect(),
    )
}

/// What the first four steps show: whether the materials absorb, the first material without an
/// index at lambda0, the substrate's index there, the range a mirror's layer count and a spacer's
/// order may take, the coupling order, the recommended cavities, the (m, k) table and the target
/// points. `cavities` is the count the user fixed; none takes the recommendation.
///
/// # Errors
/// A material that does not resolve.
pub fn setup(design: &Design, p: &Params, cavities: Option<f64>) -> Result<Value, FilterError> {
    let m = p.materials(design)?;
    let l0 = p.lambda0_nm;
    let (n_h, n_l, n_s) = p.real_indices(&m, l0);
    let recommended =
        recommend_cavities(p.shape_factor(), p.pass_level / 100.0, p.stop_level / 100.0);
    let n = cavities.unwrap_or(recommended.recommended as f64);
    let family = build_prototype_family(&FamilyRequest::new(
        n_h,
        n_l,
        n_s,
        l0,
        n,
        2.0 * p.pass_half_nm,
        p.pass_level / 100.0,
    ));
    Ok(json!({
        "lossless": m.lossless(l0),
        "withoutIndex": m.without_index(l0),
        "substrateIndex": n_s,
        "bounds": {
            "mirror": { "min": MIRROR_MIN, "max": MIRROR_MAX },
            "order": { "min": ORDER_MIN, "max": ORDER_MAX },
        },
        "couplingD": coupling_order(n_h, n_l, n_s),
        "shapeFactor": p.shape_factor(),
        "recommended": { "q": recommended.q, "recommended": recommended.recommended, "threshold": recommended.threshold },
        "cavities": n,
        "family": family.iter().map(|r| json!({ "notationM": r.mirror, "spacerOrder": r.spacer_order })).collect::<Vec<_>>(),
        "targetPoints": points_json(&p.plain_target()),
    }))
}

/// The step-4 prototype of `n` cavities with outer mirrors of `m` layers and spacers of order `k`,
/// as a selectable candidate: the design Finish builds when the integer search is never run.
///
/// # Errors
/// A material that does not resolve.
pub fn prototype_candidate(
    design: &Design,
    p: &Params,
    n: usize,
    m_outer: f64,
    k: f64,
) -> Result<Value, FilterError> {
    let m = p.materials(design)?;
    let l0 = p.lambda0_nm;
    let (n_h, n_l, n_s) = p.real_indices(&m, l0);
    let mirrors = coupled_mirrors(n, m_outer, coupling_order(n_h, n_l, n_s));
    let spacers = vec![(js_round(k) as i64).max(1); n];
    Ok(json!({
        "mirrors": mirrors,
        "spacers": spacers,
        "isSeed": true,
        "layers": layer_count(&mirrors, &spacers),
        "thicknessNm": structure_thickness(&mirrors, &spacers, qw_thickness(n_h, l0), qw_thickness(n_l, l0)),
    }))
}

/// The structure a curve is drawn for.
pub enum View {
    /// The schematic curve of the specification, no layers.
    Ideal,
    /// The coupled prototype of `n` cavities, outer mirrors `m`, spacer order `k`, embedded, at lambda0.
    Prototype { n: usize, m: f64, k: f64 },
    /// A search candidate or the seed, embedded, at the design reference.
    Selected {
        mirrors: Vec<i64>,
        spacers: Vec<i64>,
    },
    /// The finished filter with its coat, in the real incident medium.
    Built {
        mirrors: Vec<i64>,
        spacers: Vec<i64>,
        ar: ArMode,
    },
}

fn ints(v: Option<&Value>) -> Vec<i64> {
    v.and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_f64)
                .map(|x| x as i64)
                .collect()
        })
        .unwrap_or_default()
}

impl View {
    /// Reads `{ kind: 'ideal' | 'prototype' | 'selected' | 'built', ... }`.
    ///
    /// # Errors
    /// An unknown kind.
    pub fn from_json(v: &Value) -> Result<View, FilterError> {
        match v.get("kind").and_then(Value::as_str) {
            Some("ideal") => Ok(View::Ideal),
            Some("prototype") => Ok(View::Prototype {
                n: number(v, "cavities", 1.0).max(1.0) as usize,
                m: number(v, "mirror", 8.0),
                k: number(v, "spacer", 1.0),
            }),
            Some("selected") => Ok(View::Selected {
                mirrors: ints(v.get("mirrors")),
                spacers: ints(v.get("spacers")),
            }),
            Some("built") => Ok(View::Built {
                mirrors: ints(v.get("mirrors")),
                spacers: ints(v.get("spacers")),
                ar: ArMode::parse(v.get("arMode").and_then(Value::as_str).unwrap_or("vcoat")),
            }),
            other => Err(FilterError::Request(format!(
                "The view {other:?} is not known."
            ))),
        }
    }
}

/// The finished filter: layers incident side first, the reference its quarter waves were laid at,
/// the coat and the reflectance it leaves.
pub struct Built {
    pub layers: Vec<Layer>,
    pub reference_nm: f64,
    pub ar_layers: Vec<Layer>,
    pub residual_r: f64,
}

/// The finished filter of a structure: quarter waves laid at a reference, then the coat matched at
/// lambda0 and at the angle the filter is used at. Both the prototype and the coat move with the
/// reference, so the reference solve runs on the whole assembly, the coated filter in its own
/// medium.
///
/// # Errors
/// A material that does not resolve, an index of 0 at lambda0, or a stack the kernel refuses.
pub fn build_filter(
    design: &Design,
    p: &Params,
    mirrors: &[i64],
    spacers: &[i64],
    ar: ArMode,
) -> Result<Built, FilterError> {
    let m = p.materials(design)?;
    let l0 = p.lambda0_nm;
    let assemble = |reference: f64| -> Result<crate::adjust::Adjusted, FilterError> {
        let layers = build_layers(
            m.h(reference).re,
            m.l(reference).re,
            reference,
            mirrors,
            spacers,
        )?;
        adjust_to_incident_medium(&AdjustRequest {
            filter_layers: &layers,
            materials: &m,
            lambda0_nm: l0,
            mode: ar,
            aoi_deg: p.aoi_deg,
            pol: p.pol,
        })
    };
    let target = build_target(&TargetRequest {
        pol: p.pol,
        ..TargetRequest::new(l0, p.pass_half_nm, p.stop_half_nm)
    });
    let build_at = |reference: f64| Ok(assemble(reference)?.layers);
    let reference_nm = design_reference(&build_at, &target, &m, false, p.aoi_deg)?;
    let adjusted = assemble(reference_nm)?;
    Ok(Built {
        layers: adjusted.layers,
        reference_nm,
        ar_layers: adjusted.ar_layers,
        residual_r: adjusted.residual_r,
    })
}

/// The embedded layers of a structure laid at the design reference the search's target gives: the
/// search builds every candidate at lambda0 and moves the target onto its band, so a preview at the
/// working angle builds at the stretched reference the design will be deposited at.
fn selected_layers(
    m: &Materials,
    p: &Params,
    mirrors: &[i64],
    spacers: &[i64],
) -> Result<Vec<Layer>, FilterError> {
    let build_at = |reference: f64| {
        build_layers(
            m.h(reference).re,
            m.l(reference).re,
            reference,
            mirrors,
            spacers,
        )
    };
    let target = p.search_target(m);
    let reference = design_reference(&build_at, &target, m, true, target.aoi_deg)?;
    build_at(reference)
}

/// How a curve is drawn.
pub struct Plot {
    /// Half the window in nm; none takes the default from the specification.
    pub window_nm: Option<f64>,
    /// Whether the target points are drawn, which the window then has to reach.
    pub with_target: bool,
    /// The angle at the finished filter, degrees in its incident medium; the views embedded in the
    /// substrate are drawn at the angle that is inside the glass (45 degrees in air is 27.8 in BK7).
    pub aoi_deg: f64,
    pub pol: Pol,
}

impl Plot {
    pub fn from_json(v: &Value) -> Plot {
        Plot {
            window_nm: v
                .get("windowNm")
                .and_then(Value::as_f64)
                .filter(|w| *w != 0.0),
            with_target: v
                .get("withTarget")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            aoi_deg: number(v, "aoi", 0.0),
            pol: Pol::parse(v.get("pol").and_then(Value::as_str).unwrap_or("s")),
        }
    }
}

/// The wavelengths a curve is drawn at: a coarse grid over the window and a fine one over four
/// pass half-widths about lambda0, merged and sorted.
fn plot_grid(p: &Params, window_nm: Option<f64>, target_reach: f64) -> Vec<f64> {
    let width = window_nm.unwrap_or_else(|| {
        (p.stop_half_nm * 1.5)
            .max(p.pass_half_nm * 2.5)
            .max(target_reach)
            .max(5.0)
    });
    let (low, high) = (p.lambda0_nm - width, p.lambda0_nm + width);
    let mut xs: Vec<f64> = Vec::new();
    let round4 = |v: f64| (v * 1e4 + 0.5).floor() / 1e4;
    let coarse = ((high - low) / 500.0).max(0.02);
    let mut v = low;
    while v <= high {
        xs.push(round4(v));
        v += coarse;
    }
    let fine_width = (p.pass_half_nm * 4.0).max(1.0);
    let fine_step = (fine_width / 300.0).max(0.003);
    let mut v = p.lambda0_nm - fine_width;
    while v <= p.lambda0_nm + fine_width {
        xs.push(round4(v));
        v += fine_step;
    }
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    xs.dedup();
    xs
}

/// The curve of a view: `{ x, transmittance (percent), layers, layerCount, thicknessNm }`, or
/// `{ empty: true }` for a view without layers. The layers of an embedded view say whether each is
/// a mirror, a spacer (with its order) or a coat layer; those of the finished filter are the
/// design's layers, a material and a thickness.
///
/// # Errors
/// A material that does not resolve, or a stack the kernel refuses.
pub fn curve(design: &Design, p: &Params, view: &View, plot: &Plot) -> Result<Value, FilterError> {
    let m = p.materials(design)?;
    let target_reach = if plot.with_target {
        p.plain_target()
            .points
            .iter()
            .fold(0.0_f64, |w, pt| w.max((pt.lambda_nm - p.lambda0_nm).abs()))
    } else {
        0.0
    };
    let x = plot_grid(p, plot.window_nm, target_reach);
    let (layers, embedded): (Vec<Layer>, bool) = match view {
        View::Ideal => {
            let t = ideal_curve(
                p.lambda0_nm,
                p.pass_half_nm,
                p.stop_half_nm,
                p.pass_level / 100.0,
                p.stop_level / 100.0,
            );
            return Ok(
                json!({ "x": x, "transmittance": x.iter().map(|&v| t(v) * 100.0).collect::<Vec<_>>() }),
            );
        }
        View::Prototype { n, m: outer, k } => {
            let l0 = p.lambda0_nm;
            let (n_h, n_l, n_s) = p.real_indices(&m, l0);
            let mirrors = coupled_mirrors(*n, *outer, coupling_order(n_h, n_l, n_s));
            let spacers = vec![(js_round(*k) as i64).max(1); *n];
            (build_layers(n_h, n_l, l0, &mirrors, &spacers)?, true)
        }
        View::Selected { mirrors, spacers } => (selected_layers(&m, p, mirrors, spacers)?, true),
        View::Built {
            mirrors,
            spacers,
            ar,
        } => (
            build_filter(design, p, mirrors, spacers, *ar)?.layers,
            false,
        ),
    };
    if layers.is_empty() {
        return Ok(json!({ "empty": true }));
    }
    let inside = p.embedded_aoi(&m, plot.aoi_deg);
    let mut transmittance = Vec::with_capacity(x.len());
    for &lam in &x {
        let t = if embedded {
            embedded_t(&layers, lam, &m, inside, plot.pol)?
        } else {
            incident_t(&layers, lam, &m, plot.aoi_deg, plot.pol)?
        };
        transmittance.push(t * 100.0);
    }
    Ok(json!({
        "x": x,
        "transmittance": transmittance,
        "layers": if embedded { structured_layers_json(&layers) } else { layers_json(&layers) },
        "layerCount": layers.len(),
        "thicknessNm": layers.iter().map(|l| l.d).sum::<f64>(),
    }))
}

/// The finished filter of a structure for the wizard's Finish button.
///
/// # Errors
/// As [`build_filter`].
pub fn build(
    design: &Design,
    p: &Params,
    mirrors: &[i64],
    spacers: &[i64],
    ar: ArMode,
) -> Result<Value, FilterError> {
    let built = build_filter(design, p, mirrors, spacers, ar)?;
    Ok(json!({
        "layers": layers_json(&built.layers),
        "arLayers": layers_json(&built.ar_layers),
        "referenceNm": built.reference_nm,
        "residualR": built.residual_r,
    }))
}

/// A search's settings, from the wizard.
pub struct Search {
    pub cavities: usize,
    pub seed_mirror: f64,
    pub seed_spacer: f64,
    pub seed_mirrors: Option<Vec<i64>>,
    pub sym_mirrors: bool,
    pub sym_cavities: bool,
    pub restarts: usize,
    pub rng_seed: Option<u32>,
}

impl Search {
    pub fn from_json(v: &Value) -> Search {
        let seed_mirrors = ints(v.get("seedMirrors"));
        Search {
            cavities: number(v, "cavities", 1.0).max(1.0) as usize,
            seed_mirror: number(v, "seedMirror", 8.0),
            seed_spacer: number(v, "seedSpacer", 1.0),
            seed_mirrors: (!seed_mirrors.is_empty()).then_some(seed_mirrors),
            sym_mirrors: v
                .get("symMirrors")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            sym_cavities: v
                .get("symCavities")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            restarts: number(v, "restarts", 12.0).max(0.0) as usize,
            // The seed is a signed 32-bit integer in the window and an unsigned one here: the same bits.
            rng_seed: v
                .get("rngSeed")
                .and_then(Value::as_f64)
                .map(|s| (s as i64) as u32),
        }
    }
}

/// A candidate as the window lists it.
pub fn candidate_json(c: &Candidate) -> Value {
    json!({
        "mirrors": c.mirrors,
        "spacers": c.spacers,
        "mf": c.mf,
        "mf0": c.mf0,
        "mfTilt": c.mf_tilt,
        "layers": c.layers,
        "thicknessNm": c.thickness_nm,
        "isSeed": c.is_seed,
    })
}

/// Runs the integer search of step 5 on the target of the wizard's specification, from the coupled
/// prototype of the seed mirror unless the request names the seed mirrors; `on_progress` hears the
/// list so far and the restart reached; `stop` ends it early with what it has.
///
/// # Errors
/// A material that does not resolve, or a stack the kernel refuses.
pub fn search(
    design: &Design,
    p: &Params,
    s: &Search,
    stop: &AtomicBool,
    on_progress: &mut dyn FnMut(&[Candidate], usize),
) -> Result<Vec<Candidate>, FilterError> {
    let m = p.materials(design)?;
    let target = p.search_target(&m);
    let (n_h, n_l, n_s) = p.real_indices(&m, p.lambda0_nm);
    let seed_mirrors = s.seed_mirrors.clone().unwrap_or_else(|| {
        coupled_mirrors(s.cavities, s.seed_mirror, coupling_order(n_h, n_l, n_s))
    });
    global_integer_search(
        &SearchRequest {
            materials: &m,
            target: &target,
            cavities: s.cavities,
            seed_mirror: s.seed_mirror,
            seed_spacer: s.seed_spacer,
            seed_mirrors: Some(seed_mirrors),
            sym_mirrors: s.sym_mirrors,
            sym_cavities: s.sym_cavities,
            restarts: s.restarts,
            rng_seed: s.rng_seed,
        },
        stop,
        on_progress,
    )
}
