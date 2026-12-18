//! What the rows of a merit function read: the design as the merit scores it, and its
//! spectra, kept for the length of one evaluation.

use crate::Workers;
use crate::error::{MeritError, RowError};
use crate::needle_scan::{NeedleScanSpec, NeedleSite};
use crate::operand::{Channel, Pol};
use num_complex::Complex64;
use serde_json::Value;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tf_design::Design;
use tf_materials::Material;
use tf_optics::cone::{ConeNode, ConeSpectrum, MeritConeGrid};
use tf_optics::{
    EvalMode, NeedleSites, PointStacks, Polarization, PolarizedSpectrum, Spectrum, StackLayer,
    ThicknessJacobian, needle_scan_at, resolve_eval_mode, thickness_jacobian_at,
};
use tmmcore::{Stack, thickness_hessian};

mod band;
mod ellipsometry;
mod finite;
mod trials;

/// Step of the central difference of the group index, as a fraction of the wavelength.
const DN_DLAMBDA_REL_STEP: f64 = 1e-3;

/// A material the design names, resolved once and shared by every layer that uses it.
type Held = Arc<Cow<'static, Material>>;

fn material(held: &Held) -> &Material {
    held
}

/// A design, as the merit function scores it.
pub struct Context {
    pub(crate) workers: Workers,
    /// The design with the back coating the merit reads: for a symmetric design the front
    /// coating mirrored, whatever the file holds under `backLayers`.
    design: Design,
    mode: EvalMode,
    surface_mode: String,
    full_system: bool,
    cone_active: bool,
    incident: Held,
    substrate: Held,
    exit: Held,
    front: Vec<Layer>,
    back: Vec<Layer>,
    trial_bands: trials::TrialBands,
    ellipsometry: Mutex<ellipsometry::Bands>,
    spectra: Mutex<HashMap<SpectrumKey, Arc<Spectrum>>>,
    points: Mutex<HashMap<PointKey, Arc<PolarizedPoint>>>,
    cone_grids: Mutex<HashMap<ConeReadKey, ConeRays>>,
    /// Set where the variables are the needles of a scan, not the layer thicknesses.
    needles: Option<Arc<Needles>>,
}

/// A needle scan the derivatives of a context are taken for: its places and the materials, which
/// resolve once.
struct Needles {
    spec: NeedleScanSpec,
    materials: Vec<Held>,
}

/// The angle and the wavelengths of a spectrum, as the bits of their numbers.
type SpectrumKey = (u64, Vec<u64>);

/// The wavelength, the angle and the polarization (true for p) of a point.
type PointKey = (u64, u64, bool);

/// Axis, polarization, channel and wavelength grid of a photometric read.
type ConeReadKey = (u64, u8, u8, Vec<u64>);
type ConeRays = Arc<[Arc<[ConeNode]>]>;

/// The wavelengths of a photometric read, with their cone rays when the cone is active.
pub(crate) struct SpectralPoints<'a> {
    context: &'a Context,
    lambdas_nm: &'a [f64],
    axis_deg: f64,
    pol: Pol,
    channel: Channel,
    rays: Option<ConeRays>,
}

/// R, T and A at one wavelength, angle and polarization with their derivatives in each
/// variable of the design, indexed by [`Channel`] as `T`, `R`, `A`.
struct PolarizedPoint {
    values: [f64; 3],
    derivatives: [Vec<f64>; 3],
}

fn polarization_weights(pol: Pol) -> &'static [(bool, f64)] {
    match pol {
        Pol::S => &[(false, 1.0)],
        Pol::P => &[(true, 1.0)],
        Pol::Average => &[(false, 0.5), (true, 0.5)],
    }
}

fn add_point(total: &mut (f64, Vec<f64>), point: &PolarizedPoint, channel: usize, weight: f64) {
    total.0 += weight * point.values[channel];
    let slopes = &point.derivatives[channel];
    total.1.resize(slopes.len(), 0.0);
    for (sum, slope) in total.1.iter_mut().zip(slopes) {
        *sum += weight * slope;
    }
}

fn channel_index(channel: Channel) -> usize {
    match channel {
        Channel::T => 0,
        Channel::R => 1,
        Channel::A => 2,
    }
}

/// R, T or A at a point with its derivatives in each variable: the first ones, and the second
/// ones as an `n x n` matrix, row-major.
pub(crate) struct Second {
    pub value: f64,
    pub first: Vec<f64>,
    pub second: Vec<f64>,
}

/// The indices of the media and of the layers at one wavelength.
struct Indices {
    incident: Complex64,
    substrate: Complex64,
    exit: Complex64,
    front: Vec<StackLayer>,
    back: Vec<StackLayer>,
}

fn polarization(p_polarized: bool) -> Polarization {
    if p_polarized {
        Polarization::P
    } else {
        Polarization::S
    }
}

/// One layer of a coating as the merit reads it.
#[derive(Clone)]
struct Layer {
    material: Held,
    thickness_nm: f64,
    locked: bool,
}

/// The coating a row reads on its own: the media around it and its layers.
pub(crate) struct ScoredSide<'a> {
    /// Whether it is the back coating, which light meets from the exit medium in the reverse of
    /// the order the design lists its layers.
    pub back: bool,
    pub incident: &'a Material,
    pub substrate: &'a Material,
    /// Material and thickness of each layer, in the order the design lists them.
    pub layers: Vec<(&'a Material, f64)>,
}

/// Which coating a variable of the design belongs to, and its position in that coating.
enum Variable {
    Front(usize),
    Back(usize),
}

impl Context {
    /// The context of `design`. Every material it names must resolve, as for a spectrum.
    pub fn new(design: &Design) -> Result<Context, MeritError> {
        Self::with_workers(design, Workers::default())
    }

    /// Build a context using the workers owned by this run.
    pub fn with_workers(design: &Design, workers: Workers) -> Result<Context, MeritError> {
        let surface_mode = design.surface_mode().to_string();
        let mut design = design.clone();
        if surface_mode == "symmetric" {
            design.back_layers = design.front_layers.iter().rev().cloned().collect();
        }
        let mut resolved: HashMap<String, Held> = HashMap::new();
        let mut medium = |id: &str| -> Result<Held, MeritError> {
            if let Some(held) = resolved.get(id) {
                return Ok(held.clone());
            }
            let held = Arc::new(
                design
                    .material(id)
                    .map_err(|e| MeritError::from(tf_optics::OpticsError::from(e)))?,
            );
            resolved.insert(id.to_string(), held.clone());
            Ok(held)
        };
        let mut layers = |list: &[tf_design::Layer]| -> Result<Vec<Layer>, MeritError> {
            list.iter()
                .map(|layer| {
                    Ok(Layer {
                        material: medium(layer.material.as_deref().unwrap_or(""))?,
                        thickness_nm: layer.thickness_nm(),
                        locked: layer.locked == Some(true),
                    })
                })
                .collect()
        };
        let front = layers(&design.front_layers)?;
        let back = layers(&design.back_layers)?;
        let incident = medium(design.incident_medium())?;
        let substrate = medium(&design.substrate.material)?;
        let exit = medium(design.exit_medium())?;
        let mode = resolve_eval_mode(&design);
        let full_system = mode == EvalMode::Total;
        Ok(Context {
            workers,
            incident,
            substrate,
            exit,
            front,
            back,
            cone_active: cone_is_active(design.other.get("cone")),
            mode,
            surface_mode,
            full_system,
            design,
            trial_bands: Default::default(),
            ellipsometry: Default::default(),
            spectra: Mutex::new(HashMap::new()),
            points: Mutex::new(HashMap::new()),
            cone_grids: Mutex::new(HashMap::new()),
            needles: None,
        })
    }

    /// Workers shared by the independent optical batches in this run.
    pub fn workers(&self) -> &Workers {
        &self.workers
    }

    /// The same design with its derivatives taken in the thickness of the needles of `spec`, at
    /// every place and in every material it lists, in the order of its descriptors, in place of
    /// those in the thicknesses of the layers. The materials of the candidates must resolve.
    pub fn with_needles(&self, spec: NeedleScanSpec) -> Result<Context, MeritError> {
        let materials = spec
            .candidates
            .iter()
            .map(|id| {
                self.design
                    .material(id)
                    .map(Arc::new)
                    .map_err(|e| MeritError::from(tf_optics::OpticsError::from(e)))
            })
            .collect::<Result<Vec<Held>, MeritError>>()?;
        let mut next = self.with_thicknesses(&self.thicknesses_nm());
        next.hold_cone_grids_from(self);
        next.needles = Some(Arc::new(Needles { spec, materials }));
        Ok(next)
    }

    /// Whether the variables of the derivatives are the needles of a scan.
    pub(crate) fn is_scanning_needles(&self) -> bool {
        self.needles.is_some()
    }

    /// The same design with the layers the thickness rows act on set to `thicknesses_nm`, in
    /// the order [`Context::thicknesses_nm`] lists them. A symmetric design's back coating
    /// follows its front. The materials are not resolved again.
    pub fn with_thicknesses(&self, thicknesses_nm: &[f64]) -> Context {
        let mut next = Context {
            workers: self.workers.clone(),
            design: self.design.clone(),
            mode: self.mode,
            surface_mode: self.surface_mode.clone(),
            full_system: self.full_system,
            cone_active: self.cone_active,
            incident: self.incident.clone(),
            substrate: self.substrate.clone(),
            exit: self.exit.clone(),
            front: self.front.clone(),
            back: self.back.clone(),
            trial_bands: self.trial_bands.share(),
            ellipsometry: Default::default(),
            spectra: Mutex::new(HashMap::new()),
            points: Mutex::new(HashMap::new()),
            cone_grids: Mutex::new(HashMap::new()),
            needles: None,
        };
        for (k, &thickness_nm) in thicknesses_nm.iter().enumerate() {
            match self.variable(k) {
                Some(Variable::Front(i)) => {
                    next.set_thickness(true, i, thickness_nm);
                    if self.surface_mode == "symmetric" && i < self.front.len() {
                        next.set_thickness(false, self.front.len() - 1 - i, thickness_nm);
                    }
                }
                Some(Variable::Back(i)) => next.set_thickness(false, i, thickness_nm),
                None => {}
            }
        }
        next
    }

    fn set_thickness(&mut self, front: bool, index: usize, thickness_nm: f64) {
        let (layers, listed) = if front {
            (&mut self.front, &mut self.design.front_layers)
        } else {
            (&mut self.back, &mut self.design.back_layers)
        };
        if let Some(layer) = layers.get_mut(index) {
            layer.thickness_nm = thickness_nm;
        }
        if let Some(layer) = listed.get_mut(index) {
            layer.thickness_nm = Some(thickness_nm);
        }
    }

    /// The layer variable `k` of the vector [`Context::thicknesses_nm`] stands for.
    fn variable(&self, k: usize) -> Option<Variable> {
        match self.surface_mode.as_str() {
            "back_only" => (k < self.back.len()).then_some(Variable::Back(k)),
            "both_independent" => {
                if k < self.front.len() {
                    Some(Variable::Front(k))
                } else {
                    (k - self.front.len() < self.back.len())
                        .then(|| Variable::Back(k - self.front.len()))
                }
            }
            _ => (k < self.front.len()).then_some(Variable::Front(k)),
        }
    }

    /// The design as the merit scores it: a symmetric design with its front coating
    /// mirrored at the back.
    pub fn design(&self) -> &Design {
        &self.design
    }

    /// The coated side the phase and ellipsometric rows read: the back coating on a
    /// back-only design, lit from the exit medium, and the front coating otherwise. Every
    /// layer is listed, in the order the design lists them.
    pub(crate) fn scored_side(&self) -> ScoredSide<'_> {
        self.coating(self.surface_mode == "back_only")
    }

    pub(crate) fn coating(&self, back: bool) -> ScoredSide<'_> {
        let (incident, layers) = if back {
            (&self.exit, &self.back)
        } else {
            (&self.incident, &self.front)
        };
        ScoredSide {
            back,
            incident: material(incident),
            substrate: material(&self.substrate),
            layers: layers
                .iter()
                .map(|layer| (material(&layer.material), layer.thickness_nm))
                .collect(),
        }
    }

    /// The surface mode of the design, `front_only` where the file gives none.
    pub fn surface_mode(&self) -> &str {
        &self.surface_mode
    }

    /// Whether the merit scores the whole part, front coating, substrate and back coating,
    /// and not one surface of it.
    pub fn is_full_system(&self) -> bool {
        self.full_system
    }

    /// Whether the design is lit by a cone of angles.
    pub fn cone_active(&self) -> bool {
        self.cone_active
    }

    /// Which side of the part a single-surface merit is lit from, as a measurement names it.
    pub fn evaluated_side(&self) -> &'static str {
        if !self.full_system && self.surface_mode == "back_only" {
            "back"
        } else {
            "front"
        }
    }

    pub(crate) fn assert_measurement_side(&self, requested: Option<&str>) -> Result<(), RowError> {
        let evaluated = self.evaluated_side();
        if let Some(requested) = requested.filter(|side| !side.is_empty() && *side != evaluated) {
            return Err(RowError::MeasurementSide {
                requested: requested.to_owned(),
                evaluated,
            });
        }
        Ok(())
    }

    /// Thicknesses in nm of the layers the thickness rows act on, in the order of the
    /// design's lists: the front coating, the back coating of a back-only design, and the
    /// front followed by the back when both are independent.
    pub fn thicknesses_nm(&self) -> Vec<f64> {
        self.acted_on().map(|layer| layer.thickness_nm).collect()
    }

    /// Whether each of those layers is locked.
    pub fn locked(&self) -> Vec<bool> {
        self.acted_on().map(|layer| layer.locked).collect()
    }

    /// The material of each of those layers.
    pub fn variable_materials(&self) -> Vec<&Material> {
        self.acted_on()
            .map(|layer| material(&layer.material))
            .collect()
    }

    pub(crate) fn stress_row(&self) -> Result<crate::stress_rows::StressRow, RowError> {
        crate::stress_rows::StressRow::new(
            self.design(),
            &self.variable_materials(),
            self.front_layer_count(),
            self.is_full_system(),
        )
        .map_err(|error| RowError::Optics(error.to_string()))
    }

    /// How many layers of the front coating there are.
    pub fn front_layer_count(&self) -> usize {
        self.front.len()
    }

    fn acted_on(&self) -> impl Iterator<Item = &Layer> {
        let (front, back): (&[Layer], &[Layer]) = match self.surface_mode.as_str() {
            "both_independent" => (&self.front, &self.back),
            "back_only" => (&self.back, &[]),
            _ => (&self.front, &[]),
        };
        front.iter().chain(back)
    }

    /// The materials whose absorption an A row counts: the layers the light crosses and
    /// the medium it comes from on a single surface, everything for a merit of the whole
    /// part.
    pub fn absorbing_candidates(&self) -> Vec<&Material> {
        fn layers(list: &[Layer]) -> Vec<&Material> {
            list.iter().map(|l| material(&l.material)).collect()
        }
        let sm = self.surface_mode.as_str();
        if self.full_system || sm == "symmetric" || sm == "both_independent" {
            let mut all = layers(&self.front);
            all.extend(layers(&self.back));
            all.extend([
                material(&self.incident),
                material(&self.substrate),
                material(&self.exit),
            ]);
            all
        } else if sm == "back_only" {
            let mut all = layers(&self.back);
            all.push(material(&self.exit));
            all
        } else {
            let mut all = layers(&self.front);
            all.push(material(&self.incident));
            all
        }
    }

    /// Group optical thickness `G = sum of d n_g`, nm, at `lambda_nm` of the coating the
    /// merit scores: the front coating, the back coating, or both summed for a merit of the
    /// whole part. The group index `n_g = n - lambda dn/dlambda` is never taken below the
    /// phase index.
    pub fn group_thickness_nm(&self, lambda_nm: f64) -> f64 {
        let mut memo: HashMap<*const Material, f64> = HashMap::new();
        let mut stack = |layers: &[Layer]| -> f64 {
            layers
                .iter()
                .filter(|layer| layer.thickness_nm > 0.0)
                .map(|layer| {
                    let key: *const Material = material(&layer.material);
                    let index = *memo
                        .entry(key)
                        .or_insert_with(|| group_index(material(&layer.material), lambda_nm));
                    layer.thickness_nm * index
                })
                .sum()
        };
        let sm = self.surface_mode.as_str();
        if self.full_system || sm == "symmetric" || sm == "both_independent" {
            stack(&self.front) + stack(&self.back)
        } else if sm == "back_only" {
            stack(&self.back)
        } else {
            stack(&self.front)
        }
    }

    /// The spectrum of the design at the wavelengths and the angle, in the mode the design
    /// is scored in.
    fn spectrum(&self, lambdas_nm: &[f64], aoi_deg: f64) -> Result<Arc<Spectrum>, RowError> {
        let key = (
            aoi_deg.to_bits(),
            lambdas_nm.iter().map(|l| l.to_bits()).collect::<Vec<_>>(),
        );
        if let Some(held) = self.spectra.lock().unwrap().get(&key) {
            return Ok(held.clone());
        }
        let compute = |wavelengths: &[f64]| self.band_spectrum(wavelengths, aoi_deg);
        let computed = self.workers.map(lambdas_nm.len().div_ceil(64), 1, |i| {
            let start = i * 64;
            compute(&lambdas_nm[start..(start + 64).min(lambdas_nm.len())])
        });
        let computed = match computed {
            Some(parts) => join_spectra(parts),
            None => compute(lambdas_nm),
        }
        .map_err(|e| RowError::Optics(e.to_string()))?;
        let computed = Arc::new(computed);
        self.spectra.lock().unwrap().insert(key, computed.clone());
        Ok(computed)
    }

    /// T, R or A at each wavelength, with the angle giving the cone axis when enabled.
    /// Natural light reads the mean of s and p.
    pub fn property(
        &self,
        lambdas_nm: &[f64],
        aoi_deg: f64,
        pol: Pol,
        channel: Channel,
    ) -> Result<Vec<f64>, RowError> {
        if self.cone_active() {
            return self.cone_property(lambdas_nm, aoi_deg, pol, channel);
        }
        let spectrum = self.spectrum(lambdas_nm, aoi_deg)?;
        let pick = |p: &PolarizedSpectrum| match channel {
            Channel::T => p.transmittance.clone(),
            Channel::R => p.reflectance.clone(),
            Channel::A => p.absorptance.clone(),
        };
        Ok(match pol {
            Pol::S => pick(&spectrum.s),
            Pol::P => pick(&spectrum.p),
            Pol::Average => pick(&spectrum.s)
                .iter()
                .zip(pick(&spectrum.p))
                .map(|(s, p)| (s + p) * 0.5)
                .collect(),
        })
    }

    fn cone_property(
        &self,
        lambdas_nm: &[f64],
        axis_deg: f64,
        pol: Pol,
        channel: Channel,
    ) -> Result<Vec<f64>, RowError> {
        if lambdas_nm
            .iter()
            .any(|&lambda| !lambda.is_finite() || lambda <= 0.0)
        {
            return Err(RowError::Optics(
                "Wavelengths must be finite and above zero.".into(),
            ));
        }
        let axis_deg = cone_axis(axis_deg);
        let key = cone_read_key(lambdas_nm, axis_deg, pol, channel);
        let mut grid = MeritConeGrid::new(&self.design, axis_deg, self.mode);
        let read = cone_read(pol, channel);
        let error = |error: tf_optics::OpticsError| RowError::Optics(error.to_string());
        let held = self.cone_grids.lock().unwrap().get(&key).cloned();
        if let Some(rays) = held {
            return lambdas_nm
                .iter()
                .zip(rays.iter())
                .map(|(&lambda, rays)| grid.sample_on_nodes(lambda, rays, &read).map_err(error))
                .collect();
        }
        // A saved measured curve can carry its source order rather than wavelength order.
        let mut indices: Vec<_> = (0..lambdas_nm.len()).collect();
        if !lambdas_nm.is_sorted() {
            indices.sort_by(|&left, &right| lambdas_nm[left].total_cmp(&lambdas_nm[right]));
        }
        let sorted: Vec<_> = indices.iter().map(|&i| lambdas_nm[i]).collect();
        let sorted_values = grid
            .seed_with_workers(&sorted, read, &self.workers)
            .map_err(error)?;
        let mut values = vec![0.0; sorted_values.len()];
        for (i, value) in indices.into_iter().zip(sorted_values) {
            values[i] = value;
        }
        let rays = lambdas_nm
            .iter()
            .map(|&lambda| {
                grid.nodes_at(lambda)
                    .expect("a seeded wavelength holds rays")
            })
            .collect();
        self.cone_grids.lock().unwrap().insert(key, rays);
        Ok(values)
    }

    /// Retain the base read's quadrature when differentiating a perturbed design.
    pub(crate) fn hold_cone_grids_from(&self, base: &Self) {
        self.cone_grids
            .lock()
            .unwrap()
            .clone_from(&base.cone_grids.lock().unwrap());
    }

    pub(crate) fn spectral_points<'a>(
        &'a self,
        lambdas_nm: &'a [f64],
        axis_deg: f64,
        pol: Pol,
        channel: Channel,
    ) -> Result<SpectralPoints<'a>, RowError> {
        let axis_deg = if self.cone_active() {
            cone_axis(axis_deg)
        } else {
            axis_deg
        };
        let rays = if self.cone_active() {
            let key = cone_read_key(lambdas_nm, axis_deg, pol, channel);
            if !self.cone_grids.lock().unwrap().contains_key(&key) {
                self.cone_property(lambdas_nm, axis_deg, pol, channel)?;
            }
            Some(self.cone_grids.lock().unwrap()[&key].clone())
        } else {
            None
        };
        Ok(SpectralPoints {
            context: self,
            lambdas_nm,
            axis_deg,
            pol,
            channel,
            rays,
        })
    }
}

fn join_spectra(
    parts: Vec<Result<Spectrum, tf_optics::OpticsError>>,
) -> Result<Spectrum, tf_optics::OpticsError> {
    fn append(to: &mut PolarizedSpectrum, part: PolarizedSpectrum) {
        to.reflectance.extend(part.reflectance);
        to.transmittance.extend(part.transmittance);
        to.absorptance.extend(part.absorptance);
    }
    let mut parts = parts.into_iter();
    let mut result = parts.next().expect("nonempty spectrum grid")?;
    for part in parts {
        let part = part?;
        append(&mut result.s, part.s);
        append(&mut result.p, part.p);
    }
    Ok(result)
}

fn cone_axis(axis_deg: f64) -> f64 {
    if axis_deg.is_nan() || axis_deg == 0.0 {
        0.0
    } else {
        axis_deg
    }
}

fn cone_read_key(lambdas_nm: &[f64], axis_deg: f64, pol: Pol, channel: Channel) -> ConeReadKey {
    (
        axis_deg.to_bits(),
        pol as u8,
        channel as u8,
        lambdas_nm.iter().map(|lambda| lambda.to_bits()).collect(),
    )
}

fn cone_read(pol: Pol, channel: Channel) -> impl Fn(&ConeSpectrum) -> &[f64] {
    move |spectrum| cone_channel(spectrum, pol, channel)
}

impl SpectralPoints<'_> {
    pub(crate) fn point(&self, index: usize) -> Result<(f64, Vec<f64>), RowError> {
        let lambda = self.lambdas_nm[index];
        match &self.rays {
            Some(rays) if rays[index].len() > 1 => {
                self.context
                    .cone_point(lambda, self.pol, self.channel, &rays[index])
            }
            _ => self
                .context
                .point(lambda, self.axis_deg, self.pol, self.channel),
        }
    }
}

pub(crate) fn cone_channel(spectrum: &ConeSpectrum, pol: Pol, channel: Channel) -> &[f64] {
    let polarized = match pol {
        Pol::Average => &spectrum.average,
        Pol::S => &spectrum.s,
        Pol::P => &spectrum.p,
    };
    match channel {
        Channel::R => &polarized.reflectance,
        Channel::T => &polarized.transmittance,
        Channel::A => &polarized.absorptance,
    }
}

impl Context {
    /// T, R or A at one wavelength and angle in one polarization, natural light the mean of s
    /// and p, with its derivative in the thickness of each layer or needle, per nm.
    pub(crate) fn point(
        &self,
        lambda_nm: f64,
        aoi_deg: f64,
        pol: Pol,
        channel: Channel,
    ) -> Result<(f64, Vec<f64>), RowError> {
        let c = channel_index(channel);
        let mut total = (0.0, Vec::new());
        for &(p_polarized, weight) in polarization_weights(pol) {
            let point = self.polarized_point(lambda_nm, aoi_deg, p_polarized)?;
            add_point(&mut total, &point, c, weight);
        }
        Ok(total)
    }

    fn cone_point(
        &self,
        lambda_nm: f64,
        pol: Pol,
        channel: Channel,
        rays: &[ConeNode],
    ) -> Result<(f64, Vec<f64>), RowError> {
        let at = self.indices_at(lambda_nm);
        let c = channel_index(channel);
        let mut total = (0.0, Vec::new());
        for ray in rays {
            // A needle scan can have thousands of slopes per ray. Keep only the running sum.
            let mut sample = (0.0, Vec::new());
            for &(p_polarized, weight) in polarization_weights(pol) {
                let point = self.compute_point(lambda_nm, ray.aoi_deg, p_polarized, &at)?;
                add_point(&mut sample, &point, c, weight);
            }
            total.0 += ray.weight * sample.0;
            total.1.resize(sample.1.len(), 0.0);
            for (sum, slope) in total.1.iter_mut().zip(sample.1) {
                *sum += ray.weight * slope;
            }
        }
        Ok(total)
    }

    fn polarized_point(
        &self,
        lambda_nm: f64,
        aoi_deg: f64,
        p_polarized: bool,
    ) -> Result<Arc<PolarizedPoint>, RowError> {
        // At normal incidence the two admittances coincide (Macleod, 5th ed.,
        // Eqs. 10.1-10.4, p. 379). Share the derivatives but keep both half-weights.
        let p_polarized = p_polarized && aoi_deg != 0.0;
        let key = (lambda_nm.to_bits(), aoi_deg.to_bits(), p_polarized);
        if let Some(held) = self.points.lock().unwrap().get(&key) {
            return Ok(held.clone());
        }
        let point = Arc::new(self.compute_point(
            lambda_nm,
            aoi_deg,
            p_polarized,
            &self.indices_at(lambda_nm),
        )?);
        self.points.lock().unwrap().insert(key, point.clone());
        Ok(point)
    }

    fn compute_point(
        &self,
        lambda_nm: f64,
        aoi_deg: f64,
        p_polarized: bool,
        at: &Indices,
    ) -> Result<PolarizedPoint, RowError> {
        if let Some(needles) = &self.needles {
            return self.needle_point(needles, lambda_nm, aoi_deg, p_polarized, at);
        }
        let jacobian = thickness_jacobian_at(
            self.mode,
            lambda_nm,
            aoi_deg,
            polarization(p_polarized),
            &PointStacks {
                incident: at.incident,
                substrate: at.substrate,
                exit: at.exit,
                front: &at.front,
                back: &at.back,
                substrate_thickness_mm: self.design.substrate_thickness_mm(),
            },
        )
        .map_err(|e| RowError::Optics(e.to_string()))?;
        Ok(PolarizedPoint {
            values: [
                jacobian.transmittance,
                jacobian.reflectance,
                jacobian.absorptance,
            ],
            derivatives: self.onto_variables(&jacobian),
        })
    }

    /// R, T and A at one point with their derivatives in the thickness of each needle of the
    /// scan.
    fn needle_point(
        &self,
        needles: &Needles,
        lambda_nm: f64,
        aoi_deg: f64,
        p_polarized: bool,
        at: &Indices,
    ) -> Result<PolarizedPoint, RowError> {
        let candidates: Vec<Complex64> = needles
            .materials
            .iter()
            .map(|m| material(m).nk(lambda_nm).complex())
            .collect();
        let scan = needle_scan_at(
            self.mode,
            lambda_nm,
            aoi_deg,
            polarization(p_polarized),
            &PointStacks {
                incident: at.incident,
                substrate: at.substrate,
                exit: at.exit,
                front: &at.front,
                back: &at.back,
                substrate_thickness_mm: self.design.substrate_thickness_mm(),
            },
            &NeedleSites {
                side: needles.spec.side,
                symmetric: self.surface_mode == "symmetric",
                candidates: &candidates,
                fractions: &needles.spec.fractions,
            },
        )
        .map_err(|e| RowError::Optics(e.to_string()))?;
        let read = |d: &crate::needle_scan::NeedleDescriptor| match d.site {
            NeedleSite::Gap(position) => scan.gaps[position][d.candidate],
            NeedleSite::Inside { layer, fraction } => scan.intra[layer][fraction][d.candidate],
        };
        let derivatives = &needles.spec.descriptors;
        Ok(PolarizedPoint {
            values: [scan.transmittance, scan.reflectance, scan.absorptance],
            derivatives: [
                derivatives
                    .iter()
                    .map(|d| read(d).d_transmittance)
                    .collect(),
                derivatives.iter().map(|d| read(d).d_reflectance).collect(),
                derivatives.iter().map(|d| read(d).d_absorptance).collect(),
            ],
        })
    }

    /// The refractive index of every medium and layer at one wavelength.
    fn indices_at(&self, lambda_nm: f64) -> Indices {
        let mut indices: HashMap<*const Material, Complex64> = HashMap::new();
        let mut index_of = |held: &Held| {
            *indices
                .entry(material(held) as *const Material)
                .or_insert_with(|| material(held).nk(lambda_nm).complex())
        };
        let mut stack = |list: &[Layer]| -> Vec<StackLayer> {
            list.iter()
                .map(|layer| StackLayer {
                    index: index_of(&layer.material),
                    thickness_nm: layer.thickness_nm,
                })
                .collect()
        };
        let front = stack(&self.front);
        let back = stack(&self.back);
        Indices {
            incident: index_of(&self.incident),
            substrate: index_of(&self.substrate),
            exit: index_of(&self.exit),
            front,
            back,
        }
    }

    /// T, R or A at one wavelength and angle in one polarization, natural light the mean of s
    /// and p, with its first and second derivatives in the thickness of each variable, for a
    /// merit that scores one coating: the front coating, or the back coating lit from the exit
    /// medium. The second derivatives are tmmcore's analytic Hessian (Tikhonov, Tikhonravov and
    /// Trubetskov, Comput. Math. Math. Phys. 33, 1339 (1993)). A merit of the whole part has
    /// none here.
    pub(crate) fn point_second(
        &self,
        lambda_nm: f64,
        aoi_deg: f64,
        pol: Pol,
        channel: Channel,
    ) -> Result<Second, RowError> {
        let n = self.thicknesses_nm().len();
        let mut out = Second {
            value: 0.0,
            first: vec![0.0; n],
            second: vec![0.0; n * n],
        };
        let polarizations: &[(bool, f64)] = match pol {
            Pol::S => &[(false, 1.0)],
            Pol::P => &[(true, 1.0)],
            Pol::Average => &[(false, 0.5), (true, 0.5)],
        };
        for &(p_polarized, weight) in polarizations {
            let one = self.second_of(lambda_nm, aoi_deg, p_polarized, channel, n)?;
            out.value += weight * one.value;
            for (sum, d) in out.first.iter_mut().zip(&one.first) {
                *sum += weight * d;
            }
            for (sum, d) in out.second.iter_mut().zip(&one.second) {
                *sum += weight * d;
            }
        }
        Ok(out)
    }

    fn second_of(
        &self,
        lambda_nm: f64,
        aoi_deg: f64,
        p_polarized: bool,
        channel: Channel,
        n: usize,
    ) -> Result<Second, RowError> {
        let back = match self.mode {
            EvalMode::Front => false,
            EvalMode::Back => true,
            EvalMode::Total => {
                return Err(RowError::Optics(
                    "the second derivatives of a merit of the whole part are not worked out".into(),
                ));
            }
        };
        let at = self.indices_at(lambda_nm);
        let reversed: Vec<StackLayer> = at.back.iter().rev().copied().collect();
        let stack = if back {
            Stack {
                incident: at.exit,
                substrate: at.substrate,
                layers: &reversed,
            }
        } else {
            Stack {
                incident: at.incident,
                substrate: at.substrate,
                layers: &at.front,
            }
        };
        let hessian = thickness_hessian(lambda_nm, aoi_deg, polarization(p_polarized), &stack)
            .map_err(|e| RowError::Optics(e.to_string()))?;
        let (value, first, second) = match channel {
            Channel::T => (
                hessian.jacobian.rta.transmittance,
                &hessian.jacobian.d_transmittance,
                &hessian.d2_transmittance,
            ),
            Channel::R => (
                hessian.jacobian.rta.reflectance,
                &hessian.jacobian.d_reflectance,
                &hessian.d2_reflectance,
            ),
            Channel::A => (
                hessian.jacobian.rta.absorptance,
                &hessian.jacobian.d_absorptance,
                &hessian.d2_absorptance,
            ),
        };
        // The back coating was lit in the reverse of the order the design lists it.
        let place = |i: usize| if back { n - 1 - i } else { i };
        Ok(Second {
            value,
            first: (0..n).map(|i| first[place(i)]).collect(),
            second: (0..n * n)
                .map(|at| second[place(at / n) * n + place(at % n)])
                .collect(),
        })
    }

    /// The derivatives of a coating or of the whole part, laid out over the variables of the
    /// design. A symmetric
    /// design's layer is one variable for the two layers that mirror each other, so their
    /// derivatives add.
    fn onto_variables(&self, j: &ThicknessJacobian) -> [Vec<f64>; 3] {
        let channels = |d: &tf_optics::Derivatives| {
            [
                d.d_transmittance.clone(),
                d.d_reflectance.clone(),
                d.d_absorptance.clone(),
            ]
        };
        if self.mode != EvalMode::Total {
            return channels(if self.mode == EvalMode::Back {
                &j.back
            } else {
                &j.front
            });
        }
        let (front, back) = (channels(&j.front), channels(&j.back));
        std::array::from_fn(|c| match self.surface_mode.as_str() {
            "symmetric" => {
                let n = front[c].len();
                (0..n).map(|i| front[c][i] + back[c][n - 1 - i]).collect()
            }
            "both_independent" => front[c].iter().chain(&back[c]).copied().collect(),
            "back_only" => back[c].clone(),
            _ => front[c].clone(),
        })
    }
}

/// Group index of a material at `lambda_nm`, never below its phase index.
fn group_index(material: &Material, lambda_nm: f64) -> f64 {
    let h = lambda_nm * DN_DLAMBDA_REL_STEP;
    let n = material.nk(lambda_nm).n;
    let dn_dlambda = (material.nk(lambda_nm + h).n - material.nk(lambda_nm - h).n) / (2.0 * h);
    n.max(n - lambda_nm * dn_dlambda)
}

/// Whether a design's `cone` spreads the beam: it is enabled and its half angle, given
/// directly or by numerical aperture or f-number, is above zero.
fn cone_is_active(cone: Option<&Value>) -> bool {
    let Some(cone) = cone.filter(|c| c.is_object()) else {
        return false;
    };
    let number = |name: &str| cone.get(name).and_then(Value::as_f64);
    let enabled = match cone.get("enabled") {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        _ => false,
    };
    let n0 = number("n0").unwrap_or(1.0);
    let half_angle_from_na = |na: f64| (na / n0).clamp(-1.0, 1.0).asin().to_degrees();
    let half_angle_deg = if let Some(degrees) = number("halfAngleDeg") {
        degrees
    } else if let Some(na) = number("na") {
        half_angle_from_na(na)
    } else if let Some(f_number) = number("fNumber") {
        half_angle_from_na(if f_number > 0.0 {
            1.0 / (2.0 * f_number)
        } else {
            0.0
        })
    } else {
        0.0
    };
    enabled && half_angle_deg > 0.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_cone_is_active_when_enabled_and_wider_than_nothing() {
        let active = |cone: Value| cone_is_active(Some(&cone));
        assert!(active(json!({ "enabled": true, "halfAngleDeg": 5 })));
        assert!(!active(json!({ "enabled": false, "halfAngleDeg": 5 })));
        assert!(!active(json!({ "enabled": true, "halfAngleDeg": 0 })));
        assert!(!active(json!({ "enabled": true })));
        assert!(active(json!({ "enabled": true, "na": 0.1 })));
        assert!(!active(json!({ "enabled": true, "na": 0 })));
        assert!(active(json!({ "enabled": true, "fNumber": 4 })));
        assert!(!active(json!({ "enabled": true, "fNumber": 0 })));
        // The half angle named directly wins over an aperture.
        assert!(!active(
            json!({ "enabled": true, "halfAngleDeg": 0, "na": 0.3 })
        ));
        assert!(!cone_is_active(None));
        assert!(!cone_is_active(Some(&json!(null))));
    }

    #[test]
    fn a_symmetric_design_is_read_with_its_front_coating_mirrored_at_the_back() {
        let mut design = Design::new("s");
        design.set_surface_mode(tf_design::SurfaceMode::Symmetric);
        design.front_layers = vec![
            tf_design::Layer::new("builtin:TiO2", 50.0),
            tf_design::Layer::new("builtin:SiO2", 90.0),
        ];
        design.back_layers = vec![tf_design::Layer::new("builtin:MgF2", 10.0)];
        let context = Context::new(&design).unwrap();
        assert!(context.is_full_system());
        // The mirror: the layer on the substrate is the same on both faces.
        assert_eq!(context.back.len(), 2);
        assert_eq!(context.back[0].thickness_nm, 90.0);
        assert_eq!(context.back[1].thickness_nm, 50.0);
        // The thickness rows act on the front coating alone.
        assert_eq!(context.thicknesses_nm(), [50.0, 90.0]);
    }

    #[test]
    fn the_thickness_rows_act_on_the_coatings_the_surface_mode_optimizes() {
        let mut design = Design::new("d");
        design.front_layers = vec![tf_design::Layer::new("builtin:TiO2", 50.0)];
        design.back_layers = vec![
            tf_design::Layer::new("builtin:SiO2", 90.0),
            tf_design::Layer::new("builtin:SiO2", 80.0),
        ];
        let mut acted = |mode| {
            design.set_surface_mode(mode);
            Context::new(&design).unwrap().thicknesses_nm()
        };
        assert_eq!(acted(tf_design::SurfaceMode::FrontOnly), [50.0]);
        assert_eq!(acted(tf_design::SurfaceMode::BackOnly), [90.0, 80.0]);
        assert_eq!(
            acted(tf_design::SurfaceMode::BothIndependent),
            [50.0, 90.0, 80.0]
        );
    }

    #[test]
    fn a_material_that_does_not_resolve_stops_the_evaluation() {
        let mut design = Design::new("d");
        design.front_layers = vec![tf_design::Layer::new("user:Gone", 50.0)];
        assert!(Context::new(&design).is_err());
    }

    #[test]
    fn the_group_thickness_exceeds_the_optical_thickness_of_a_dispersive_film() {
        let mut design = Design::new("d");
        design.front_layers = vec![tf_design::Layer::new("builtin:TiO2", 100.0)];
        let context = Context::new(&design).unwrap();
        let n = design.material("builtin:TiO2").unwrap().nk(400.0).n;
        let g = context.group_thickness_nm(400.0);
        assert!(g > 100.0 * n, "{g} against {}", 100.0 * n);
        // The back coating does not count for a front-only merit scored per surface.
        design.back_layers = vec![tf_design::Layer::new("builtin:TiO2", 100.0)];
        assert_eq!(Context::new(&design).unwrap().group_thickness_nm(400.0), g);
    }
}
