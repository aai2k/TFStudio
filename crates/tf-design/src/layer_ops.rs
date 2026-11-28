//! Layer-geometry operations of a synthesis: a needle put between two layers or inside one,
//! the coating cleaned of thin layers and of neighbours of one material, and the back coating of
//! a symmetric design as the mirror of the front. The operations only move layers about; they evaluate nothing.

use crate::design::{Design, Layer, new_layer_id};
use crate::edit::Side;

/// The thinnest part of a host a needle may split it into, nm.
const HOST_FLOOR_NM: f64 = 1e-3;

/// The back coating that mirrors `front`: the same layers in the reverse order, as a symmetric
/// design stores it (the front runs from the incident medium to the substrate, the back from the
/// substrate to the exit medium). The ids of the copies are prefixed `b-`.
pub fn mirror_layers(front: &[Layer]) -> Vec<Layer> {
    front
        .iter()
        .rev()
        .map(|layer| {
            let mut copy = layer.clone();
            copy.id = layer.id.as_ref().map(|id| format!("b-{id}"));
            copy
        })
        .collect()
}

/// The layers with unlocked neighbours of one material merged and the unlocked layers thinner
/// than `prune_nm` taken out, until a pass changes nothing: taking out a thin layer can bring
/// two layers of one material together.
pub fn cleanup_layers(layers: &[Layer], prune_nm: f64) -> Vec<Layer> {
    let mut current = layers.to_vec();
    for _ in 0..100 {
        let before = current.len();
        let mut merged: Vec<Layer> = Vec::with_capacity(before);
        for layer in &current {
            match merged.last_mut() {
                Some(previous)
                    if previous.locked != Some(true)
                        && layer.locked != Some(true)
                        && previous.material == layer.material =>
                {
                    previous.thickness_nm = Some(previous.thickness_nm() + layer.thickness_nm());
                }
                _ => merged.push(layer.clone()),
            }
        }
        current = merged
            .into_iter()
            .filter(|layer| layer.locked == Some(true) || layer.thickness_nm() >= prune_nm)
            .collect();
        if current.len() == before {
            break;
        }
    }
    current
}

impl Design {
    /// The layers of one side, as the design lists them.
    fn side_layers_mut(&mut self, side: Side) -> &mut Vec<Layer> {
        match side {
            Side::Front => &mut self.front_layers,
            Side::Back => &mut self.back_layers,
        }
    }

    /// A symmetric design keeps its back coating the mirror of its front: restore it after the
    /// front changed.
    fn mirror_if_symmetric(&mut self, side: Side) {
        if side == Side::Front && self.surface_mode.as_deref() == Some("symmetric") {
            self.back_layers = mirror_layers(&self.front_layers);
        }
    }

    /// The design with a layer of `material` and `thickness_nm` put in at gap `position` of
    /// `side`: before the layer listed at `position`, so 0 is the first gap and the number of
    /// layers the last.
    pub fn with_needle(
        &self,
        side: Side,
        position: usize,
        material: &str,
        thickness_nm: f64,
    ) -> Design {
        let mut out = self.clone();
        let layers = out.side_layers_mut(side);
        let at = position.min(layers.len());
        layers.insert(at, Layer::new(material, thickness_nm));
        out.mirror_if_symmetric(side);
        out
    }

    /// The design with layer `layer` of `side` split at `fraction` of its thickness and a layer
    /// of `material` and `thickness_nm` put between the halves. Each half is at least
    /// [`HOST_FLOOR_NM`] thick and keeps the host's material and lock. The design as it was
    /// where there is no such layer.
    pub fn with_needle_inside(
        &self,
        side: Side,
        layer: usize,
        fraction: f64,
        material: &str,
        thickness_nm: f64,
    ) -> Design {
        let mut out = self.clone();
        let layers = out.side_layers_mut(side);
        let Some(host) = layers.get(layer).cloned() else {
            return out;
        };
        let thickness = host.thickness_nm();
        let mut first = host.clone();
        first.id = Some(new_layer_id());
        first.thickness_nm = Some((fraction * thickness).max(HOST_FLOOR_NM));
        let mut second = host;
        second.id = Some(new_layer_id());
        second.thickness_nm = Some(((1.0 - fraction) * thickness).max(HOST_FLOOR_NM));
        let needle = Layer::new(material, thickness_nm);
        layers.splice(layer..=layer, [first, needle, second]);
        out.mirror_if_symmetric(side);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layer(material: &str, thickness: f64, locked: bool) -> Layer {
        let mut l = Layer::new(material, thickness);
        l.locked = Some(locked);
        l
    }

    fn design(layers: Vec<Layer>) -> Design {
        let mut d = Design::new("d");
        d.front_layers = layers;
        d
    }

    fn stack(layers: &[Layer]) -> Vec<(String, f64)> {
        layers
            .iter()
            .map(|l| (l.material.clone().unwrap(), l.thickness_nm()))
            .collect()
    }

    #[test]
    fn a_needle_goes_into_the_gap_and_a_symmetric_back_follows() {
        let d = design(vec![layer("A", 10.0, false), layer("B", 20.0, false)]);
        let out = d.with_needle(Side::Front, 1, "C", 0.5);
        assert_eq!(
            stack(&out.front_layers),
            [("A".into(), 10.0), ("C".into(), 0.5), ("B".into(), 20.0)]
        );
        assert!(out.back_layers.is_empty());
        let mut symmetric = d.clone();
        symmetric.surface_mode = Some("symmetric".into());
        let out = symmetric.with_needle(Side::Front, 0, "C", 1.0);
        assert_eq!(
            stack(&out.back_layers),
            [("B".into(), 20.0), ("A".into(), 10.0), ("C".into(), 1.0)]
        );
        assert!(
            out.back_layers[0]
                .id
                .as_ref()
                .unwrap()
                .starts_with("b-")
        );
    }

    #[test]
    fn a_needle_inside_a_layer_splits_it_and_keeps_its_lock() {
        let d = design(vec![layer("A", 100.0, true), layer("B", 20.0, false)]);
        let out = d.with_needle_inside(Side::Front, 0, 0.25, "C", 2.0);
        assert_eq!(
            stack(&out.front_layers),
            [
                ("A".into(), 25.0),
                ("C".into(), 2.0),
                ("A".into(), 75.0),
                ("B".into(), 20.0)
            ]
        );
        assert_eq!(out.front_layers[0].locked, Some(true));
        assert_eq!(out.front_layers[1].locked, Some(false));
        // No such layer: the design as it was.
        assert_eq!(d.with_needle_inside(Side::Front, 9, 0.5, "C", 2.0), d);
    }

    #[test]
    fn cleanup_merges_neighbours_and_prunes_until_nothing_changes() {
        let layers = vec![
            layer("H", 100.0, false),
            layer("L", 3.0, false),
            layer("H", 100.0, false),
            layer("L", 50.0, true),
            layer("L", 2.0, false),
        ];
        // The thin L goes, which brings the two H together; the locked L stays, and the thin
        // unlocked L beside it is not merged into it and is pruned.
        let out = cleanup_layers(&layers, 5.0);
        assert_eq!(stack(&out), [("H".into(), 200.0), ("L".into(), 50.0)]);
        // A threshold of 0 only merges.
        let merged = cleanup_layers(&layers[..3], 0.0);
        assert_eq!(stack(&merged), [("H".into(), 100.0), ("L".into(), 3.0), ("H".into(), 100.0)]);
    }
}
