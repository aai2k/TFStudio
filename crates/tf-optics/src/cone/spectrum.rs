//! R, T and A of a design averaged over its cone of incidence angles.
//!
//! Full spectra and merit rows use the same cone averaging rule ([`super::resolve_cone`]).
//! For a full spectrum, the node count is checked against all nine curves (R, T and A in natural light, s and p).

use super::average::{CONE_AVERAGE_TOLERANCE, ResolvedCone, resolve_cone, resolve_cone_nodes};
use super::nodes::{ConeNode, cone_nodes};
use super::spec::ConeSpec;
use crate::error::OpticsError;
use crate::mode::EvalMode;
use crate::spectrum::Stacks;
use std::collections::HashMap;
use std::sync::Arc;
use tf_design::Design;
use tmmcore::PolarizedSpectrum;

/// R, T and A over a wavelength grid in natural light and in s and p, averaged over a cone.
#[derive(Clone, Debug, PartialEq)]
pub struct ConeSpectrum {
    /// Natural light: the mean of s and p at each ray, then averaged over the cone.
    pub average: PolarizedSpectrum,
    pub s: PolarizedSpectrum,
    pub p: PolarizedSpectrum,
    /// How many rays the average is over.
    pub rays: usize,
}

impl ConeSpectrum {
    fn arrays(&self) -> [&Vec<f64>; 9] {
        let [a, s, p] = [&self.average, &self.s, &self.p];
        [
            &a.reflectance,
            &a.transmittance,
            &a.absorptance,
            &s.reflectance,
            &s.transmittance,
            &s.absorptance,
            &p.reflectance,
            &p.transmittance,
            &p.absorptance,
        ]
    }

    fn arrays_mut(&mut self) -> [&mut Vec<f64>; 9] {
        let [a, s, p] = [&mut self.average, &mut self.s, &mut self.p];
        [
            &mut a.reflectance,
            &mut a.transmittance,
            &mut a.absorptance,
            &mut s.reflectance,
            &mut s.transmittance,
            &mut s.absorptance,
            &mut p.reflectance,
            &mut p.transmittance,
            &mut p.absorptance,
        ]
    }

    /// The largest absolute difference between two results over all nine curves.
    fn difference(&self, other: &ConeSpectrum) -> f64 {
        let mut largest = 0.0_f64;
        for (a, b) in self.arrays().into_iter().zip(other.arrays()) {
            for (x, y) in a.iter().zip(b) {
                largest = largest.max((x - y).abs());
            }
        }
        largest
    }

    fn scaled(&self, weight: f64) -> ConeSpectrum {
        let mut out = self.clone();
        for array in out.arrays_mut() {
            for value in array.iter_mut() {
                *value *= weight;
            }
        }
        out
    }

    fn add_scaled(&mut self, ray: &ConeSpectrum, weight: f64) {
        for (total, one) in self.arrays_mut().into_iter().zip(ray.arrays()) {
            for (t, v) in total.iter_mut().zip(one) {
                *t += v * weight;
            }
        }
    }
}

/// The rays of a design computed so far, each angle once however many node sets use it.
struct Rays<'a> {
    design: &'a Design,
    wavelengths_nm: &'a [f64],
    mode: EvalMode,
    stacks: Stacks,
    held: HashMap<u64, ConeSpectrum>,
}

impl Rays<'_> {
    fn at(&mut self, angle_deg: f64) -> Result<&ConeSpectrum, OpticsError> {
        let key = angle_deg.to_bits();
        if !self.held.contains_key(&key) {
            let result = self
                .stacks
                .at(self.design, self.wavelengths_nm, angle_deg, self.mode)?;
            self.held.insert(
                key,
                ConeSpectrum {
                    average: result.average(),
                    s: result.s,
                    p: result.p,
                    rays: 1,
                },
            );
        }
        Ok(&self.held[&key])
    }

    /// The average over `nodes`, each ray weighted, in the order of the nodes.
    fn average_over(
        &mut self,
        nodes: &[ConeNode],
        axis_deg: f64,
    ) -> Result<ConeSpectrum, OpticsError> {
        if nodes.len() <= 1 {
            return Ok(self.at(axis_deg)?.clone());
        }
        let mut total: Option<ConeSpectrum> = None;
        for node in nodes {
            let ray = self.at(node.aoi_deg)?;
            match &mut total {
                None => total = Some(ray.scaled(node.weight)),
                Some(sum) => sum.add_scaled(ray, node.weight),
            }
        }
        let mut total = total.expect("a cone has at least two nodes here");
        total.rays = nodes.len();
        Ok(total)
    }
}

/// R, T and A of `design` at every wavelength of `wavelengths_nm`, averaged over the cone of
/// the design's `cone` field about an axis at `axis_deg` from the normal, for one of the three
/// evaluations of [`EvalMode`].
///
/// A design with no cone, or one that does not spread the beam, gives the single-angle
/// [`crate::spectrum`] result unchanged.
pub fn spectrum_in_cone(
    design: &Design,
    wavelengths_nm: &[f64],
    axis_deg: f64,
    mode: EvalMode,
) -> Result<ConeSpectrum, OpticsError> {
    let spec = ConeSpec::from_json(design.other.get("cone"));
    let mut rays = Rays {
        design,
        wavelengths_nm,
        mode,
        stacks: Stacks::new(design, wavelengths_nm)?,
        held: HashMap::new(),
    };
    if !spec.is_active() {
        return Ok(rays.at(axis_deg)?.clone());
    }
    let ResolvedCone { average, .. } = resolve_cone(
        &spec,
        axis_deg,
        |nodes| rays.average_over(nodes, axis_deg),
        ConeSpectrum::difference,
    )?;
    Ok(average)
}

/// A merit row's one channel over ascending wavelengths under a cone of incidence.
/// The node count settles on that channel at each distinct wavelength and is
/// raised to the larger of its neighbouring counts.
pub fn merit_channel_in_cone(
    design: &Design,
    wavelengths_nm: &[f64],
    axis_deg: f64,
    mode: EvalMode,
    channel: impl Fn(&ConeSpectrum) -> &[f64],
) -> Result<Vec<f64>, OpticsError> {
    let spec = ConeSpec::from_json(design.other.get("cone"));
    if !spec.is_active() {
        return Ok(channel(&spectrum_in_cone(design, wavelengths_nm, axis_deg, mode)?).to_vec());
    }
    MeritConeGrid::new(design, axis_deg, mode).seed(wavelengths_nm, channel)
}

/// A merit row's settled cone counts, reused for its off-grid extremum probes.
pub struct MeritConeGrid<'a> {
    design: &'a Design,
    axis_deg: f64,
    mode: EvalMode,
    spec: ConeSpec,
    nodes: HashMap<usize, Arc<[ConeNode]>>,
    counts: Vec<(f64, usize)>,
}

impl<'a> MeritConeGrid<'a> {
    pub fn new(design: &'a Design, axis_deg: f64, mode: EvalMode) -> Self {
        Self {
            design,
            axis_deg,
            mode,
            spec: ConeSpec::from_json(design.other.get("cone")),
            nodes: HashMap::new(),
            counts: Vec::new(),
        }
    }

    /// The rays held at a seeded wavelength. Wavelengths with the same count share a node set.
    pub fn nodes_at(&self, wavelength_nm: f64) -> Option<Arc<[ConeNode]>> {
        let index = self
            .counts
            .binary_search_by(|(lambda, _)| lambda.total_cmp(&wavelength_nm))
            .ok()?;
        self.nodes.get(&self.counts[index].1).cloned()
    }

    /// Read a wavelength on rays held by the original merit evaluation.
    pub fn sample_on_nodes(
        &self,
        wavelength_nm: f64,
        nodes: &[ConeNode],
        channel: impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<f64, OpticsError> {
        let grid = [wavelength_nm];
        let mut rays = one_wavelength(self.design, self.mode, &grid)?;
        Ok(channel(&rays.average_over(nodes, self.axis_deg)?)[0])
    }

    /// Settle each distinct wavelength independently before applying the common neighbour rule.
    pub fn seed_with_workers(
        &mut self,
        wavelengths: &[f64],
        channel: impl Fn(&ConeSpectrum) -> &[f64] + Sync,
        workers: &crate::Workers,
    ) -> Result<Vec<f64>, OpticsError> {
        let mut unique = wavelengths.to_vec();
        unique.dedup();
        let blocks = workers.map(unique.len().div_ceil(4), 1, |i| {
            let start = i * 4;
            let mut local = Self::new(self.design, self.axis_deg, self.mode);
            unique[start..(start + 4).min(unique.len())]
                .iter()
                .map(|&nm| local.settle(nm, &channel))
                .collect::<Result<Vec<_>, _>>()
        });
        let Some(blocks) = blocks else {
            return self.seed(wavelengths, channel);
        };
        let mut settled = Vec::with_capacity(unique.len());
        for block in blocks {
            settled.extend(block?);
        }
        self.finish_seed(wavelengths, unique, &settled, channel)
    }

    /// Settle the starting grid and raise each sample to its nearest neighbours' node count.
    /// Wavelengths are in ascending order.
    pub fn seed(
        &mut self,
        wavelengths_nm: &[f64],
        channel: impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<Vec<f64>, OpticsError> {
        let mut unique = wavelengths_nm.to_vec();
        unique.dedup();
        let settled = unique
            .iter()
            .map(|&wavelength| self.settle(wavelength, &channel))
            .collect::<Result<Vec<_>, _>>()?;
        self.finish_seed(wavelengths_nm, unique, &settled, channel)
    }

    fn finish_seed(
        &mut self,
        wavelengths_nm: &[f64],
        unique: Vec<f64>,
        settled: &[(usize, f64)],
        channel: impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<Vec<f64>, OpticsError> {
        self.counts.clear();
        let mut values = Vec::with_capacity(unique.len());
        for (i, (&wavelength, &(own, average))) in unique.iter().zip(settled).enumerate() {
            let lower = settled.get(i.wrapping_sub(1)).map_or(0, |r| r.0);
            let upper = settled.get(i + 1).map_or(0, |r| r.0);
            let count = own.max(lower).max(upper);
            self.nodes
                .entry(count)
                .or_insert_with(|| cone_nodes(&self.spec, self.axis_deg, Some(count)).into());
            self.counts.push((wavelength, count));
            values.push(if count > own {
                self.at_count(wavelength, count, &channel)?
            } else {
                average
            });
        }
        let mut values = unique.into_iter().zip(values).peekable();
        Ok(wavelengths_nm
            .iter()
            .map(|wavelength| {
                if values
                    .peek()
                    .is_some_and(|(first, _)| first.total_cmp(wavelength).is_ne())
                {
                    values.next();
                }
                values.peek().expect("a seeded wavelength has a result").1
            })
            .collect())
    }

    /// Read an existing sample or settle a probe against the neighbouring samples.
    pub fn sample(
        &mut self,
        wavelength_nm: f64,
        channel: impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<f64, OpticsError> {
        let count = match self
            .counts
            .binary_search_by(|(lambda, _)| lambda.total_cmp(&wavelength_nm))
        {
            Ok(index) => self.counts[index].1,
            Err(index) => {
                let (own, average) = self.settle(wavelength_nm, &channel)?;
                let lower = self
                    .counts
                    .get(index.wrapping_sub(1))
                    .map_or(0, |entry| entry.1);
                let upper = self.counts.get(index).map_or(0, |entry| entry.1);
                let count = own.max(lower).max(upper);
                self.counts.insert(index, (wavelength_nm, count));
                if count == own {
                    return Ok(average);
                }
                count
            }
        };
        self.at_count(wavelength_nm, count, &channel)
    }

    fn settle(
        &mut self,
        wavelength_nm: f64,
        channel: &impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<(usize, f64), OpticsError> {
        let axis = self.axis_deg;
        let spec = &self.spec;
        let cache = &mut self.nodes;
        let grid = [wavelength_nm];
        let mut rays = one_wavelength(self.design, self.mode, &grid)?;
        let resolved = resolve_cone_nodes(
            spec,
            |count| {
                cache
                    .entry(count)
                    .or_insert_with(|| cone_nodes(spec, axis, Some(count)).into())
                    .to_vec()
            },
            |nodes| Ok::<_, OpticsError>(channel(&rays.average_over(nodes, axis)?)[0]),
            |a, b| (a - b).abs(),
            CONE_AVERAGE_TOLERANCE,
        )?;
        Ok((resolved.count, resolved.average))
    }

    fn at_count(
        &mut self,
        wavelength_nm: f64,
        count: usize,
        channel: &impl Fn(&ConeSpectrum) -> &[f64],
    ) -> Result<f64, OpticsError> {
        let nodes = self
            .nodes
            .entry(count)
            .or_insert_with(|| cone_nodes(&self.spec, self.axis_deg, Some(count)).into())
            .clone();
        self.sample_on_nodes(wavelength_nm, &nodes, channel)
    }
}

fn one_wavelength<'a>(
    design: &'a Design,
    mode: EvalMode,
    wavelengths_nm: &'a [f64; 1],
) -> Result<Rays<'a>, OpticsError> {
    Ok(Rays {
        design,
        wavelengths_nm,
        mode,
        stacks: Stacks::new(design, wavelengths_nm)?,
        held: HashMap::new(),
    })
}
