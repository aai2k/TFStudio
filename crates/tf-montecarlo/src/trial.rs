//! The draws of one trial and the design they make.
//!
//! A trial draws one error for each layer's thickness and, when the run has index errors, one for
//! each layer's Re(n) and Im(n) (or one pair for each material id). A layer whose index moves is
//! made of a material of its own, a definition that shifts the material it would have had, so two
//! layers of one material get their own draws. Every trial draws on both coatings from one stream
//! in a fixed order, so the stream does not depend on which coatings the run scores.

use crate::request::{Environment, Request};
use crate::sampling::sample_deviation;
use serde_json::{Value, json};
use tf_design::{Design, Layer};
use tf_optics::EvalMode;
use tf_refine::Rng;

/// The errors of one trial on the layers of each coating, as the design lists them.
#[derive(Clone, Debug, Default)]
pub struct Draws {
    pub thickness_front: Vec<f64>,
    pub thickness_back: Vec<f64>,
    pub n_front: Vec<f64>,
    pub k_front: Vec<f64>,
    pub n_back: Vec<f64>,
    pub k_back: Vec<f64>,
}

/// What a run reads of its request before the first trial.
pub struct Context {
    pub request: Request,
    pub lambdas_nm: Vec<f64>,
    pub uses_front: bool,
    pub uses_back: bool,
    pub has_index_errors: bool,
    /// n of each layer's material at the design's reference wavelength, none where the material
    /// does not resolve.
    nominal_n_front: Vec<Option<f64>>,
    nominal_n_back: Vec<Option<f64>>,
}

fn nominal_indices(design: &Design, layers: &[Layer], wavelength_nm: f64) -> Vec<Option<f64>> {
    layers
        .iter()
        .map(|layer| {
            let id = layer.material.as_deref().unwrap_or("");
            design
                .material(id)
                .ok()
                .map(|material| material.nk(wavelength_nm).n)
        })
        .collect()
}

impl Context {
    pub fn new(request: Request) -> Result<Context, crate::error::MonteCarloError> {
        let options = &request.options;
        let lambdas_nm = if options.samples_only {
            Vec::new()
        } else {
            request.params.grid()?
        };
        // Every side read by an environment whose spread is computed, or that judges an enabled
        // check, gets errors.
        let modes: Vec<EvalMode> = match &request.environments {
            None => vec![options.eval_mode],
            Some(environments) => {
                let judging = |id: &str| {
                    options.evaluate_spec
                        && options
                            .qualifiers
                            .iter()
                            .enumerate()
                            .any(|(index, qualifier)| {
                                qualifier
                                    .get("enabled")
                                    .and_then(Value::as_bool)
                                    .unwrap_or(false)
                                    && environments
                                        .qualifier_environments
                                        .get(index)
                                        .is_some_and(|ids| ids.iter().any(|i| i == id))
                            })
                };
                let mut modes: Vec<EvalMode> =
                    environments.spreads.iter().map(|e| e.eval_mode).collect();
                modes.extend(
                    environments
                        .judged
                        .iter()
                        .filter(|e| judging(&e.id))
                        .map(|e| e.eval_mode),
                );
                modes
            }
        };
        let uses_front = options.retain_all_sides
            || modes
                .iter()
                .any(|m| matches!(m, EvalMode::Front | EvalMode::Total));
        let uses_back = options.retain_all_sides
            || modes
                .iter()
                .any(|m| matches!(m, EvalMode::Back | EvalMode::Total));
        let design = &request.design;
        let reference = design
            .reference_wavelength_nm
            .filter(|w| *w != 0.0)
            .unwrap_or(550.0);
        Ok(Context {
            has_index_errors: options.rms_re_n != 0.0 || options.rms_im_n != 0.0,
            nominal_n_front: nominal_indices(design, &design.front_layers, reference),
            nominal_n_back: nominal_indices(design, &design.back_layers, reference),
            lambdas_nm,
            uses_front,
            uses_back,
            request,
        })
    }

    fn thickness_draws(&self, layers: &[Layer], rng: &mut Rng) -> Vec<f64> {
        let options = &self.request.options;
        layers
            .iter()
            .map(|layer| {
                let thickness = layer.thickness_nm();
                if thickness <= 0.0 {
                    return 0.0;
                }
                let level = options.rms_abs_nm + (options.rms_rel_pct / 100.0) * thickness;
                sample_deviation(level, options.distribution, rng)
            })
            .collect()
    }

    // One pair for each layer, a layer's two draws together.
    fn layer_index_draws(&self, count: usize, rng: &mut Rng) -> (Vec<f64>, Vec<f64>) {
        let options = &self.request.options;
        let (mut n, mut k) = (Vec::with_capacity(count), Vec::with_capacity(count));
        for _ in 0..count {
            n.push(sample_deviation(
                options.rms_re_n,
                options.distribution,
                rng,
            ));
            k.push(sample_deviation(
                options.rms_im_n,
                options.distribution,
                rng,
            ));
        }
        (n, k)
    }

    // One pair for each material id of the layers with a thickness, the front's first, then every
    // layer takes its material's pair.
    fn material_index_draws(&self, rng: &mut Rng) -> [Vec<f64>; 4] {
        let (design, options) = (&self.request.design, &self.request.options);
        let mut needed: Vec<&Option<String>> = Vec::new();
        for layer in design.front_layers.iter().chain(&design.back_layers) {
            if layer.thickness_nm() > 0.0 && !needed.contains(&&layer.material) {
                needed.push(&layer.material);
            }
        }
        let pairs: Vec<(&Option<String>, f64, f64)> = needed
            .into_iter()
            .map(|id| {
                let n = sample_deviation(options.rms_re_n, options.distribution, rng);
                let k = sample_deviation(options.rms_im_n, options.distribution, rng);
                (id, n, k)
            })
            .collect();
        let reuse = |layers: &[Layer]| -> (Vec<f64>, Vec<f64>) {
            layers
                .iter()
                .map(|layer| {
                    pairs
                        .iter()
                        .find(|(id, _, _)| **id == layer.material)
                        .map_or((0.0, 0.0), |(_, n, k)| (*n, *k))
                })
                .unzip()
        };
        let (n_front, k_front) = reuse(&design.front_layers);
        let (n_back, k_back) = reuse(&design.back_layers);
        [n_front, k_front, n_back, k_back]
    }

    // The thickness errors that keep each layer's optical thickness at the nominal one, given the
    // index errors: d goes to d n / (n + dn) where the new index is above 1e-3.
    fn link_optical_thickness(
        layers: &[Layer],
        nominal: &[Option<f64>],
        dn: &[f64],
        dd: &mut [f64],
    ) {
        for (i, layer) in layers.iter().enumerate() {
            let thickness = layer.thickness_nm();
            let Some(n_nom) = nominal[i].filter(|_| thickness > 0.0) else {
                continue;
            };
            let n_new = n_nom + dn[i];
            if n_new > 1e-3 {
                dd[i] = thickness * (n_nom / n_new - 1.0);
            }
        }
    }

    /// Draws the next trial from the run's stream.
    pub fn draw(&self, rng: &mut Rng) -> Draws {
        let (design, options) = (&self.request.design, &self.request.options);
        let mut thickness_front = self.thickness_draws(&design.front_layers, rng);
        let mut thickness_back = self.thickness_draws(&design.back_layers, rng);
        let [mut n_front, mut k_front, mut n_back, mut k_back] = if options.per_material_errors {
            self.material_index_draws(rng)
        } else {
            let (nf, kf) = self.layer_index_draws(design.front_layers.len(), rng);
            let (nb, kb) = self.layer_index_draws(design.back_layers.len(), rng);
            [nf, kf, nb, kb]
        };
        if options.keep_optical_thickness {
            Self::link_optical_thickness(
                &design.front_layers,
                &self.nominal_n_front,
                &n_front,
                &mut thickness_front,
            );
            Self::link_optical_thickness(
                &design.back_layers,
                &self.nominal_n_back,
                &n_back,
                &mut thickness_back,
            );
        }
        if !self.uses_front {
            for values in [&mut thickness_front, &mut n_front, &mut k_front] {
                values.fill(0.0);
            }
        }
        if !self.uses_back {
            for values in [&mut thickness_back, &mut n_back, &mut k_back] {
                values.fill(0.0);
            }
        }
        Draws {
            thickness_front,
            thickness_back,
            n_front,
            k_front,
            n_back,
            k_back,
        }
    }

    /// The draws a trial record holds, on the design's layers, none where the record has none.
    pub fn draws_from_record(&self, record: &Value) -> Draws {
        let design = &self.request.design;
        let on = |key: &str, count: usize| -> Vec<f64> {
            let held = record.get(key).and_then(Value::as_array);
            (0..count)
                .map(|i| {
                    held.and_then(|h| h.get(i))
                        .and_then(Value::as_f64)
                        .unwrap_or(0.0)
                })
                .collect()
        };
        let (front, back) = (design.front_layers.len(), design.back_layers.len());
        Draws {
            thickness_front: on("dThkF", front),
            thickness_back: on("dThkB", back),
            n_front: on("dnF", front),
            k_front: on("dkF", front),
            n_back: on("dnB", back),
            k_back: on("dkB", back),
        }
    }

    // The thickness of each layer of `layers` with its error, held at 0 or above.
    fn perturbed(layers: &[Layer], deviations: &[f64]) -> Vec<f64> {
        layers
            .iter()
            .zip(deviations)
            .map(|(layer, d)| (layer.thickness_nm() + d).max(0.0))
            .collect()
    }

    /// The design a trial makes as environment `environment` sees it (environment 1, the design
    /// itself, where none is given): that environment's layers, each `factor * (d + dd)` thick, and
    /// where the run has index errors a material of its own for each layer whose n or k moved. A
    /// symmetric design lists both coatings, since each draws its errors on its own.
    pub fn trial_design(&self, draws: &Draws, environment: Option<&Environment>) -> Design {
        let design = &self.request.design;
        let front_nm = Self::perturbed(&design.front_layers, &draws.thickness_front);
        let back_nm = Self::perturbed(&design.back_layers, &draws.thickness_back);
        let scaled = |nm: Vec<f64>, factors: &[Option<f64>]| -> Vec<f64> {
            nm.iter()
                .enumerate()
                .map(|(i, nm)| factors.get(i).copied().flatten().map_or(*nm, |f| nm * f))
                .collect()
        };
        let (mut seen, front_nm, back_nm) = match environment.and_then(|e| e.seen.as_ref()) {
            None => (design.clone(), front_nm, back_nm),
            Some(seen) => (
                seen.design.clone(),
                scaled(front_nm, &seen.front_factors),
                scaled(back_nm, &seen.back_factors),
            ),
        };
        for (layer, nm) in seen.front_layers.iter_mut().zip(front_nm) {
            layer.thickness_nm = Some(nm);
        }
        for (layer, nm) in seen.back_layers.iter_mut().zip(back_nm) {
            layer.thickness_nm = Some(nm);
        }
        if design.surface_mode() == "symmetric" {
            seen.surface_mode = Some("both_independent".to_string());
        }
        if self.has_index_errors {
            let mut shifted = serde_json::Map::new();
            let mut relabel = |layers: &mut Vec<Layer>, side: &str, dn: &[f64], dk: &[f64]| {
                for (index, layer) in layers.iter_mut().enumerate() {
                    let (dn, dk) = (
                        dn.get(index).copied().unwrap_or(0.0),
                        dk.get(index).copied().unwrap_or(0.0),
                    );
                    if dn == 0.0 && dk == 0.0 {
                        continue;
                    }
                    let label = format!("__mcTrial:{side}:{index}");
                    let base = layer.material.clone().unwrap_or_default();
                    shifted.insert(
                        label.clone(),
                        json!({ "id": label, "shiftOf": base, "dn": dn, "dk": dk }),
                    );
                    layer.material = Some(label);
                }
            };
            relabel(
                &mut seen.front_layers,
                "front",
                &draws.n_front,
                &draws.k_front,
            );
            relabel(&mut seen.back_layers, "back", &draws.n_back, &draws.k_back);
            let materials = seen.materials.get_or_insert_with(Default::default);
            materials.extend(shifted);
        }
        seen
    }
}

/// How the trial's draws are held in its record: the errors on each coating the run scores, null
/// on the others and for index errors the run has none of.
pub fn draws_record(context: &Context, draws: &Draws, number: usize, spec: Value) -> Value {
    let list = |used: bool, values: &[f64]| if used { json!(values) } else { Value::Null };
    let index = |used: bool, values: &[f64]| list(used && context.has_index_errors, values);
    json!({
        "i": number,
        "dThkF": list(context.uses_front, &draws.thickness_front),
        "dThkB": list(context.uses_back, &draws.thickness_back),
        "dnF": index(context.uses_front, &draws.n_front),
        "dkF": index(context.uses_front, &draws.k_front),
        "dnB": index(context.uses_back, &draws.n_back),
        "dkB": index(context.uses_back, &draws.k_back),
        "spec": spec,
    })
}
