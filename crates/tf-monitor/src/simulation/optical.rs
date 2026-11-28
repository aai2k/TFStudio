use crate::{MonitorError, Polarization, Quantity};
use tf_materials::Material;
use tf_optics::{ChipReading, ChipSignal, GrowingChip};
use tmmcore::{GridValues, Layer, MonitorSample, Stack};

pub(super) struct Optics<'a> {
    pub ambient: &'a Material,
    pub glass: &'a Material,
    pub glass_id: &'a str,
    pub thickness_mm: f64,
    pub angle_deg: f64,
    pub quantity: Quantity,
    pub polarization: Polarization,
}

#[derive(Clone, Copy)]
pub(super) struct Film<'a> {
    pub material: &'a Material,
    pub id: &'a str,
}

impl Film<'_> {
    fn check(self, lambda: f64) -> Result<(), MonitorError> {
        if self.material.has_index_at(lambda) {
            Ok(())
        } else {
            Err(MonitorError::NoIndex {
                material_id: self.id.into(),
                lambda_nm: lambda,
            })
        }
    }
}

pub(super) struct Sampler {
    chip: GrowingChip,
    scratch: Vec<MonitorSample>,
    selection: (Quantity, Polarization),
}

impl Optics<'_> {
    pub fn build(
        &self,
        waves: &[f64],
        films: &[Film<'_>],
        below: &[f64],
    ) -> Result<Sampler, MonitorError> {
        let glass = Film {
            material: self.glass,
            id: self.glass_id,
        };
        for &lambda in waves {
            glass.check(lambda)?;
            films[0].check(lambda)?;
            for (film, _) in films[1..].iter().zip(below).filter(|(_, d)| **d > 0.0) {
                film.check(lambda)?;
            }
        }
        let indices = |m: &Material| {
            waves
                .iter()
                .map(|&lambda| m.nk(lambda).complex())
                .collect::<Vec<_>>()
        };
        let ambient = indices(self.ambient);
        let glass = indices(self.glass);
        let top = indices(films[0].material);
        let finished = films[1..]
            .iter()
            .zip(below)
            .filter(|(_, d)| **d > 0.0)
            .map(|(film, &d)| (indices(film.material), d))
            .collect::<Vec<_>>();
        let layers = finished
            .iter()
            .map(|(index, d)| Layer {
                index: GridValues::Samples(index),
                thickness_nm: *d,
            })
            .collect::<Vec<_>>();
        let stack = Stack {
            incident: GridValues::Samples(&ambient),
            substrate: GridValues::Samples(&glass),
            layers: &layers,
        };
        let chip = GrowingChip::new(
            &stack,
            waves,
            self.angle_deg,
            self.thickness_mm,
            GridValues::Samples(&top),
        )?;
        Ok(Sampler {
            chip,
            scratch: Vec::new(),
            selection: (self.quantity, self.polarization),
        })
    }
}

impl Sampler {
    pub fn sample(&mut self, d: f64, out: &mut Vec<f64>) -> Result<(), MonitorError> {
        let (quantity, polarization) = self.selection;
        let readings = self.chip.sample(d, &mut self.scratch)?;
        out.clear();
        out.extend(readings.map(|reading| select(reading, quantity, polarization)));
        Ok(())
    }
}

pub(super) fn select(reading: ChipSignal, quantity: Quantity, polarization: Polarization) -> f64 {
    let selected: ChipReading = match polarization {
        Polarization::S => reading.s,
        Polarization::P => reading.p,
        Polarization::Average => reading.average(),
    };
    match quantity {
        Quantity::R => selected.reflectance,
        Quantity::T => selected.transmittance,
        Quantity::A => selected.absorptance,
    }
}
