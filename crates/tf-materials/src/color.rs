//! The colour a material is shown in. An explicit colour wins, and a material with none, or with the
//! sentinel `auto`, takes one from its refractive index, low index blue and high index
//! red, the convention of thin-film design.

use crate::material::Material;
use std::f64::consts::PI;

/// The wavelength, in nm, at which a material with no stored `nd` is given its colour.
const AUTO_COLOR_WAVELENGTH_NM: f64 = 550.0;

/// The colour of a material whose index is unknown.
const UNKNOWN: &str = "#aaa";

/// Lightness in percent that makes a fully saturated hue carry the same visual weight as
/// any other. HSL brightness is strongly hue-dependent, yellows near 60 degrees reading
/// far lighter than blues near 240 at equal lightness, so one flat lightness gives a
/// ramp washed out at one end and muddy at the other.
fn lightness_for_hue(hue: f64) -> f64 {
    50.0 - 9.0 * ((hue - 55.0) * PI / 180.0).cos()
}

/// The colour for an index: `nd` from 1.3 to 3.5 runs the hue from 220 (blue) to 0 (red),
/// with a saturation that rises with it. A CSS `hsl()` string, or grey for no index.
pub fn nd_color(nd: Option<f64>) -> String {
    let Some(nd) = nd.filter(|nd| *nd > 0.0) else {
        return UNKNOWN.to_string();
    };
    let t = ((nd - 1.3) / (3.5 - 1.3)).clamp(0.0, 1.0);
    let hue = (220.0 * (1.0 - t)).round();
    let saturation = 88.0 + (7.0 * t).round();
    format!("hsl({hue}, {saturation}%, {:.1}%)", lightness_for_hue(hue))
}

impl Material {
    /// The colour the material is drawn in: the one its record gives, unless it gives none
    /// or `auto`, and then one derived from its index (`nd` where the record has it, else n
    /// at 550 nm).
    pub fn display_color(&self) -> String {
        let record = self.record();
        if let Some(color) = record
            .color
            .as_deref()
            .filter(|c| !c.is_empty() && *c != "auto")
        {
            return color.to_string();
        }
        let n = self.nk(AUTO_COLOR_WAVELENGTH_NM).n;
        let nd = record
            .nd
            .filter(|nd| *nd > 0.0)
            .or(n.is_finite().then_some(n));
        nd_color(nd)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::MaterialRecord;

    /// The colour assigned to these refractive indices.
    #[test]
    fn the_index_gives_the_colour_the_javascript_gives() {
        for (nd, want) in [
            (1.0, "hsl(220, 88%, 58.7%)"),
            (1.3, "hsl(220, 88%, 58.7%)"),
            (1.46, "hsl(204, 89%, 57.7%)"),
            (1.5, "hsl(200, 89%, 57.4%)"),
            (1.9, "hsl(160, 90%, 52.3%)"),
            (2.0, "hsl(150, 90%, 50.8%)"),
            (2.35, "hsl(115, 91%, 45.5%)"),
            (2.4, "hsl(110, 91%, 44.8%)"),
            (3.0, "hsl(50, 93%, 41.0%)"),
            (3.5, "hsl(0, 95%, 44.8%)"),
            (4.2, "hsl(0, 95%, 44.8%)"),
        ] {
            assert_eq!(nd_color(Some(nd)), want, "nd {nd}");
        }
    }

    #[test]
    fn no_index_is_grey() {
        assert_eq!(nd_color(None), "#aaa");
        assert_eq!(nd_color(Some(0.0)), "#aaa");
        assert_eq!(nd_color(Some(-1.0)), "#aaa");
    }

    fn material(json: &str) -> Material {
        let record: MaterialRecord = serde_json::from_str(json).unwrap();
        Material::from_record(record).unwrap()
    }

    #[test]
    fn an_explicit_colour_wins_and_auto_or_none_takes_one_from_the_index() {
        let explicit =
            material(r##"{"id":"a","formulaNum":102,"coefficients":[1.5],"color":"#112233"}"##);
        assert_eq!(explicit.display_color(), "#112233");
        // n = 1.5 at 550 nm.
        let derived = "hsl(200, 89%, 57.4%)";
        for extra in ["", r#","color":"auto""#, r#","color":"""#] {
            let m = material(&format!(
                r#"{{"id":"b","formulaNum":102,"coefficients":[1.5]{extra}}}"#
            ));
            assert_eq!(m.display_color(), derived, "{extra}");
        }
    }

    #[test]
    fn a_stored_nd_is_used_before_the_index_at_550_nm() {
        let m = material(r#"{"id":"c","formulaNum":102,"coefficients":[1.5],"nd":2.0}"#);
        assert_eq!(m.display_color(), "hsl(150, 90%, 50.8%)");
    }

    #[test]
    fn a_material_with_no_index_at_550_nm_is_grey() {
        // n^2 = 1 + 4 l^2 / (l^2 - 1) is negative below the pole at 1 um.
        let m = material(r#"{"id":"d","formulaNum":2,"coefficients":[4.0,1.0]}"#);
        assert_eq!(m.display_color(), "#aaa");
    }
}
