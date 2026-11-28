//! The coupled-cavity prototype: a strictly alternating quarter-wave list from the substrate out,
//! mirrors and spacers being only where the layer counts fall.
//!
//! Structure, substrate to incident: `M1 S1 M2 S2 ... SN M(N+1)`, N cavities with N spacers and
//! N+1 mirrors, both vectors indexed from the substrate. Counting positions from the substrate,
//! odd positions are H and even ones L. A spacer position carries 2k quarter waves, k its order.
//!
//! Sources: A. Thelen, Design of multilayer interference filters, in Physics of Thin Films
//! (1966); H. A. Macleod, Thin-Film Optical Filters, 5th ed., section 8.2; A. V. Tikhonravov and
//! M. K. Trubetskov, Appl. Opt. 41, 3176 (2002).

use crate::error::FilterError;
use crate::materials::Tag;

/// What a layer is in the structure.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    Mirror,
    Spacer,
    /// A layer of the coat that matches the filter to its incident medium.
    Ar,
}

/// One layer of a filter, with its material tag, the real index of that material at the
/// wavelength the quarter waves were laid at, and its thickness.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layer {
    pub tag: Tag,
    pub role: Role,
    /// The spacer order; 0 for any other layer.
    pub order: i64,
    /// Real index of the layer's material at the wavelength its quarter waves were laid at.
    pub n0: f64,
    /// Physical thickness, nm.
    pub d: f64,
}

/// Whether `a` is above `b`; false where either is not a number.
pub fn above(a: f64, b: f64) -> bool {
    a > b
}

/// `Math.round`: halves go up.
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// One position of the structure: its material, role, spacer order and quarter waves.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Position {
    pub tag: Tag,
    pub role: Role,
    pub order: i64,
    pub qw: i64,
}

/// The positions of the structure from the substrate outward.
pub fn positions(mirrors: &[i64], spacers: &[i64]) -> Vec<Position> {
    let mut out = Vec::new();
    let mut pos = 0_i64;
    for (i, &count) in mirrors.iter().enumerate() {
        for _ in 0..count.max(0) {
            pos += 1;
            out.push(Position {
                tag: tag_at(pos),
                role: Role::Mirror,
                order: 0,
                qw: 1,
            });
        }
        if let Some(&spacer) = spacers.get(i) {
            pos += 1;
            let order = spacer.max(1);
            out.push(Position {
                tag: tag_at(pos),
                role: Role::Spacer,
                order,
                qw: 2 * order,
            });
        }
    }
    out
}

fn tag_at(position: i64) -> Tag {
    if position % 2 == 1 { Tag::H } else { Tag::L }
}

/// Quarter-wave thickness, nm, at `lambda0_nm` for a real index `n`; 0 where there is none.
pub fn qw_thickness(n: f64, lambda0_nm: f64) -> f64 {
    if n > 0.0 { lambda0_nm / (4.0 * n) } else { 0.0 }
}

/// The prototype's layers from the incident side to the substrate, the quarter waves laid at
/// `lambda0_nm`, where H and L have real indices `n_h` and `n_l`.
///
/// # Errors
/// An index of 0 or below at `lambda0_nm`, or mirrors and spacers that are not N+1 and N.
pub fn build_layers(
    n_h: f64,
    n_l: f64,
    lambda0_nm: f64,
    mirrors: &[i64],
    spacers: &[i64],
) -> Result<Vec<Layer>, FilterError> {
    let (d_h, d_l) = (qw_thickness(n_h, lambda0_nm), qw_thickness(n_l, lambda0_nm));
    if !(d_h > 0.0 && d_l > 0.0) {
        return Err(FilterError::Setup(
            "filterDesign: index lookup failed at the design wavelength".into(),
        ));
    }
    if mirrors.len() != spacers.len() + 1 {
        return Err(FilterError::Setup(format!(
            "filterDesign: need N+1 mirrors for N spacers (got {} mirrors, {} spacers)",
            mirrors.len(),
            spacers.len()
        )));
    }
    let mut layers: Vec<Layer> = positions(mirrors, spacers)
        .into_iter()
        .map(|p| {
            let is_h = p.tag == Tag::H;
            let (n0, d) = if is_h { (n_h, d_h) } else { (n_l, d_l) };
            Layer {
                tag: p.tag,
                role: p.role,
                order: if p.role == Role::Spacer { p.order } else { 0 },
                n0,
                d: p.qw as f64 * d,
            }
        })
        .collect();
    layers.reverse();
    Ok(layers)
}

/// How many physical layers a structure has.
pub fn layer_count(mirrors: &[i64], spacers: &[i64]) -> usize {
    mirrors.iter().sum::<i64>().max(0) as usize + spacers.len()
}

/// A structure's total physical thickness, nm, with H and L quarter waves `d_h` and `d_l` thick.
pub fn structure_thickness(mirrors: &[i64], spacers: &[i64], d_h: f64, d_l: f64) -> f64 {
    positions(mirrors, spacers)
        .iter()
        .map(|p| p.qw as f64 * if p.tag == Tag::H { d_h } else { d_l })
        .sum()
}

/// The structure under the symmetry constraints: the later half of the mirrors and of the spacers
/// copies the earlier one, backwards.
pub fn apply_symmetry(
    mirrors: &[i64],
    spacers: &[i64],
    sym_mirrors: bool,
    sym_cavities: bool,
) -> (Vec<i64>, Vec<i64>) {
    let (mut m, mut s) = (mirrors.to_vec(), spacers.to_vec());
    if sym_mirrors {
        let n = m.len();
        for i in 0..n / 2 {
            m[n - 1 - i] = m[i];
        }
    }
    if sym_cavities {
        let n = s.len();
        for i in 0..n / 2 {
            s[n - 1 - i] = s[i];
        }
    }
    (m, s)
}

/// Thelen's coupling order `delta = round(ln(ns/nH) / ln(nL/nH))` (Macleod's Eq. 10 and
/// Tikhonravov 2002, Table 1: nH 2.1, nL 1.45, ns 1.52 gives 1), 1 for indices that do not order.
pub fn coupling_order(n_h: f64, n_l: f64, n_s: f64) -> i64 {
    if !(n_h > n_l && n_l > 0.0 && n_s > 0.0) {
        return 1;
    }
    (js_round((n_s / n_h).ln() / (n_l / n_h).ln()) as i64).max(0)
}

/// The coupled prototype's mirror vector for `n` cavities: outer mirrors of `m` layers, inner
/// ones of `2m + 2 delta - 1`.
pub fn coupled_mirrors(n: usize, m: f64, delta: i64) -> Vec<i64> {
    let go = (js_round(m) as i64).max(1);
    let gi = (2 * go + 2 * delta - 1).max(1);
    (0..=n)
        .map(|i| if i == 0 || i == n { go } else { gi })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_layers_alternate_from_the_substrate_and_spacers_carry_2k_quarter_waves() {
        // Mirrors of 3 and a spacer of order 2: positions 1,2,3 mirror (H L H), 4 spacer (L, 4 qw), 5,6,7 mirror (H L H).
        let layers = build_layers(2.0, 1.5, 600.0, &[3, 3], &[2]).unwrap();
        assert_eq!(layers.len(), 7);
        // Incident side first: the last position is H.
        let tags: Vec<Tag> = layers.iter().map(|l| l.tag).collect();
        assert_eq!(
            tags,
            [Tag::H, Tag::L, Tag::H, Tag::L, Tag::H, Tag::L, Tag::H]
        );
        let spacer = layers.iter().find(|l| l.role == Role::Spacer).unwrap();
        assert_eq!(spacer.order, 2);
        assert!((spacer.d - 4.0 * 600.0 / (4.0 * 1.5)).abs() < 1e-12);
        assert!(build_layers(2.0, 1.5, 600.0, &[3], &[2]).is_err());
    }

    #[test]
    fn an_even_mirror_ends_on_the_other_material_so_the_spacers_beside_it_differ() {
        let layers = build_layers(2.0, 1.5, 600.0, &[2, 2, 2], &[1, 1]).unwrap();
        let spacers: Vec<Tag> = layers
            .iter()
            .filter(|l| l.role == Role::Spacer)
            .map(|l| l.tag)
            .collect();
        assert_eq!(spacers.len(), 2);
        assert_ne!(spacers[0], spacers[1]);
    }

    #[test]
    fn the_coupling_order_matches_thelens_example() {
        // Tikhonravov and Trubetskov, Appl. Opt. 41, 3176 (2002), Table 1: delta 1, outer 17 gives inner 35.
        assert_eq!(coupling_order(2.1, 1.45, 1.52), 1);
        assert_eq!(coupled_mirrors(4, 17.0, 1), vec![17, 35, 35, 35, 17]);
    }
}
