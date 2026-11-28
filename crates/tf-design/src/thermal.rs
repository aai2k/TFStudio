//! Thermal changes of a film and its substrate. The film model is from
//! H. Takahashi, Appl. Opt. 34, 667-675 (1995), Eqs. (14), (15), and (18),
//! p. 670. The design uses the model for each film with unit packing density
//! at the reference temperature and a wavelength-independent dn/dT.

use crate::Design;
use serde_json::Value;
use std::borrow::Cow;
use std::collections::HashMap;

#[derive(Clone, Copy)]
pub struct ThermalChange {
    pub thickness_factor: f64,
    n_scale: f64,
    n_offset: f64,
}

impl ThermalChange {
    /// The id carrying the real-index transform for both native and renderer lookups.
    pub fn material_id(self, base: &str) -> Cow<'_, str> {
        if self.n_scale == 1.0 && self.n_offset == 0.0 {
            return Cow::Borrowed(base);
        }
        Cow::Owned(format!("thermal:{}:{}:{base}", self.n_scale, self.n_offset))
    }
}

pub(crate) fn parse_thermal_id(id: &str) -> Option<(f64, f64, &str)> {
    let (scale, tail) = id.strip_prefix("thermal:")?.split_once(':')?;
    let (offset, base) = tail.split_once(':')?;
    if base.is_empty() {
        return None;
    }
    Some((scale.parse().ok()?, offset.parse().ok()?, base))
}

/// The material id as named in the recipe, before applying its thermal transform.
pub fn thermal_base_id(id: &str) -> &str {
    parse_thermal_id(id).map_or(id, |(_, _, base)| base)
}

struct Constants {
    expansion_per_k: Option<f64>,
    poissons_ratio: Option<f64>,
    dn_dt_per_k: Option<f64>,
}

impl Constants {
    fn of(design: &Design, id: &str) -> Self {
        let material = design.material(id).ok();
        let mechanical = material
            .as_ref()
            .and_then(|m| m.record().mechanical.as_ref());
        let value = |key| {
            mechanical
                .and_then(|fields| fields.get(key))
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite())
        };
        Self {
            expansion_per_k: value("linearExpansionPerK"),
            poissons_ratio: value("poissonsRatio"),
            dn_dt_per_k: value("dnDtPerK"),
        }
    }

    fn film(&self, substrate_expansion_per_k: Option<f64>, delta_k: f64) -> ThermalChange {
        let (Some(alpha), Some(beta), Some(nu)) = (
            substrate_expansion_per_k,
            self.expansion_per_k,
            self.poissons_ratio,
        ) else {
            return self.free_expansion(delta_k);
        };
        let strain = alpha - beta;
        let a = 2.0 * strain * (1.0 - 2.0 * nu) / (1.0 - nu) * delta_k;
        let b = 2.0 * nu * strain / (1.0 - nu) * delta_k;
        let expanded = 1.0 + 3.0 * beta * delta_k;
        let packing = expanded / (expanded + a);
        ThermalChange {
            thickness_factor: 1.0 - b + beta * delta_k,
            n_scale: packing,
            n_offset: packing * self.dn_dt_per_k.unwrap_or(0.0) * delta_k + 1.0 - packing,
        }
    }

    // The substrate and a film with unknown strain follow their own expansion and dn/dT.
    fn free_expansion(&self, delta_k: f64) -> ThermalChange {
        ThermalChange {
            thickness_factor: 1.0 + self.expansion_per_k.unwrap_or(0.0) * delta_k,
            n_scale: 1.0,
            n_offset: self.dn_dt_per_k.unwrap_or(0.0) * delta_k,
        }
    }
}

/// The temperature change of the selected substrate and the films deposited on it.
pub struct TemperatureEffects<'a> {
    design: &'a Design,
    delta_k: f64,
    substrate: Constants,
    films: HashMap<String, ThermalChange>,
}

impl<'a> TemperatureEffects<'a> {
    pub fn new(design: &'a Design, substrate: &str, delta_k: f64) -> Self {
        Self {
            design,
            delta_k,
            substrate: Constants::of(design, substrate),
            films: HashMap::new(),
        }
    }

    pub fn substrate(&self) -> ThermalChange {
        self.substrate.free_expansion(self.delta_k)
    }

    /// The film's constants belong to the material after any environment swap.
    pub fn film(&mut self, id: &str) -> ThermalChange {
        if let Some(change) = self.films.get(id) {
            return *change;
        }
        let change =
            Constants::of(self.design, id).film(self.substrate.expansion_per_k, self.delta_k);
        self.films.insert(id.to_string(), change);
        change
    }
}
