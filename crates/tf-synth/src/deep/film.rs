//! The layers of a deep synthesis run and the operations on them. A stack is the layers of one
//! coating, index 0 facing the medium the light comes from, each a material and a thickness in nm.
//! Every function returns new stacks. After the lab's `design.c` with the same-design tests of
//! `ge.c` and `giga4.c`.

/// One layer: a material id and a thickness in nm.
#[derive(Clone, Debug, PartialEq)]
pub struct Film {
    pub material: String,
    pub thickness: f64,
}

impl Film {
    pub fn new(material: &str, thickness: f64) -> Film {
        Film {
            material: material.to_string(),
            thickness,
        }
    }
}

/// The layers of one coating.
pub type Stack = Vec<Film>;

/// A design a run holds: its layers and its merit.
#[derive(Clone, Debug, PartialEq)]
pub struct Held {
    pub layers: Stack,
    pub mf: f64,
}

/// The relative merit tolerance of the same-design test.
pub const SAME_MF: f64 = 1e-9;
/// The relative optical-thickness tolerance of the same-design test.
pub const SAME_OPT: f64 = 1e-6;

/// Whether `a` is not below `b`, a number that is not a number counting as not below.
pub fn not_below(a: f64, b: f64) -> bool {
    a.partial_cmp(&b) != Some(std::cmp::Ordering::Less)
}

/// Whether `a` is not above `b`, a number that is not a number counting as not above.
pub fn not_above(a: f64, b: f64) -> bool {
    a.partial_cmp(&b) != Some(std::cmp::Ordering::Greater)
}

/// The stack with a layer of `thickness` nm of `material` as layer `pos` (0 to the layer count).
pub fn insert_layer(layers: &[Film], pos: usize, material: &str, thickness: f64) -> Stack {
    let mut out = layers.to_vec();
    out.insert(pos.min(out.len()), Film::new(material, thickness));
    out
}

/// The stack without layer `k`.
pub fn remove_layer(layers: &[Film], k: usize) -> Stack {
    let mut out = layers.to_vec();
    if k < out.len() {
        out.remove(k);
    }
    out
}

/// Layer `k` cut at `frac` of its thickness from its incident side, with a layer of `material`
/// and `thickness` nm between the two parts.
pub fn split_layer(layers: &[Film], k: usize, frac: f64, material: &str, thickness: f64) -> Stack {
    let host = &layers[k];
    let mut out = layers.to_vec();
    out.splice(
        k..=k,
        [
            Film::new(&host.material, frac * host.thickness),
            Film::new(material, thickness),
            Film::new(&host.material, (1.0 - frac) * host.thickness),
        ],
    );
    out
}

/// Layers of no thickness go and neighbours of one material become one layer. A layer is dropped
/// before it can merge, so layers of zero or negative thickness go first; neighbours then merge
/// left to right, the thicknesses added in that order.
pub fn normalize(layers: &[Film]) -> Stack {
    let mut out: Stack = Vec::with_capacity(layers.len());
    for layer in layers.iter().filter(|l| l.thickness > 0.0) {
        match out.last_mut() {
            Some(last) if last.material == layer.material => last.thickness += layer.thickness,
            _ => out.push(layer.clone()),
        }
    }
    out
}

/// The layers thinner than `below_nm` set to zero and the stack normalized; unchanged when none
/// is that thin.
pub fn remove_thin(layers: &[Film], below_nm: f64) -> Stack {
    if !layers.iter().any(|l| l.thickness < below_nm) {
        return layers.to_vec();
    }
    let cleared: Stack = layers
        .iter()
        .map(|l| {
            if l.thickness < below_nm {
                Film::new(&l.material, 0.0)
            } else {
                l.clone()
            }
        })
        .collect();
    normalize(&cleared)
}

/// Layer `k` deleted and its neighbours merged when they share a material.
pub fn without_layer(layers: &[Film], k: usize) -> Stack {
    normalize(&remove_layer(layers, k))
}

/// The optical thickness of the stack at the reference wavelength, nm, `n_ref` giving the real
/// index of a material there.
pub fn optical_thickness(n_ref: &dyn Fn(&str) -> f64, layers: &[Film]) -> f64 {
    layers
        .iter()
        .map(|l| n_ref(&l.material) * l.thickness)
        .sum()
}

/// Whether two held designs are one design to within rounding: the same layer count, merit and
/// optical thickness.
pub fn same_design(n_ref: &dyn Fn(&str) -> f64, a: &Held, b: &Held) -> bool {
    let ta = optical_thickness(n_ref, &a.layers);
    let tb = optical_thickness(n_ref, &b.layers);
    a.layers.len() == b.layers.len()
        && (a.mf - b.mf).abs() <= SAME_MF * b.mf
        && (ta - tb).abs() <= SAME_OPT * tb
}

/// Whether two stacks are the same layers bit for bit.
pub fn same_bits(a: &[Film], b: &[Film]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|(x, y)| {
            x.material == y.material && x.thickness.to_bits() == y.thickness.to_bits()
        })
}

/// The layer count normalizing the stack would leave.
pub fn merged_count(layers: &[Film]) -> usize {
    let mut count = 0;
    let mut last: Option<&str> = None;
    for layer in layers {
        if not_above(layer.thickness, 0.0) {
            continue;
        }
        if last != Some(layer.material.as_str()) {
            count += 1;
        }
        last = Some(layer.material.as_str());
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stack(list: &[(&str, f64)]) -> Stack {
        list.iter().map(|(m, t)| Film::new(m, *t)).collect()
    }

    #[test]
    fn normalizing_drops_empty_layers_before_merging_neighbours() {
        let layers = stack(&[("A", 10.0), ("B", 0.0), ("A", 5.0), ("C", 7.0), ("C", 1.0)]);
        assert_eq!(normalize(&layers), stack(&[("A", 15.0), ("C", 8.0)]));
        assert_eq!(merged_count(&layers), 2);
    }

    #[test]
    fn thin_layers_go_and_the_neighbours_they_separated_merge() {
        let layers = stack(&[("A", 10.0), ("B", 1e-4), ("A", 5.0)]);
        assert_eq!(remove_thin(&layers, 1e-3), stack(&[("A", 15.0)]));
        assert_eq!(remove_thin(&layers, 1e-5), layers);
    }

    #[test]
    fn a_split_keeps_the_host_material_on_both_sides() {
        let layers = stack(&[("A", 100.0), ("B", 50.0)]);
        let out = split_layer(&layers, 0, 0.25, "B", 2.0);
        assert_eq!(
            out,
            stack(&[("A", 25.0), ("B", 2.0), ("A", 75.0), ("B", 50.0)])
        );
    }

    #[test]
    fn the_same_design_test_reads_count_merit_and_optical_thickness() {
        let n = |m: &str| if m == "A" { 2.0 } else { 1.5 };
        let a = Held {
            layers: stack(&[("A", 100.0), ("B", 50.0)]),
            mf: 0.1,
        };
        let mut b = a.clone();
        assert!(same_design(&n, &a, &b));
        b.layers[0].thickness += 1.0;
        assert!(!same_design(&n, &a, &b));
        assert!(same_bits(&a.layers, &a.layers.clone()));
        assert!(!same_bits(&a.layers, &b.layers));
    }
}
