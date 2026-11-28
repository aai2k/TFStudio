use std::collections::HashSet;

use super::{
    Index, Layer, MAX_LAYERS, MicTables, NO_STACK, ParseResult, Stack, label_position,
    mic::Curve,
    replace_exact,
    tokens::{Token, commands},
    unknown_material,
};

mod values;
use values::{bad_number, decimal_comma, index, kept_values, number, numbers, wavelength_range};

#[derive(Clone)]
struct EnteredLayer {
    thickness: f64,
    code: f64,
    index: Index,
    line: usize,
}

struct MicEntry {
    wavelengths: Vec<f64>,
    n: Vec<f64>,
    k: Option<(usize, Vec<f64>)>,
    line: usize,
}

struct EnteredStack {
    title: String,
    physical: bool,
    wavelengths: Vec<f64>,
    reference: Option<f64>,
    angles: Vec<f64>,
    incident: Index,
    substrate: Option<Index>,
    layers: Vec<EnteredLayer>,
    groups: Vec<(String, Vec<EnteredLayer>)>,
    open_group: Option<usize>,
    mic_open: bool,
    mwl: Vec<f64>,
    mic: Vec<(String, MicEntry)>,
}

impl Default for EnteredStack {
    fn default() -> Self {
        Self {
            title: String::new(),
            physical: false,
            wavelengths: Vec::new(),
            reference: None,
            angles: Vec::new(),
            incident: Index::AIR,
            substrate: None,
            layers: Vec::new(),
            groups: Vec::new(),
            open_group: None,
            mic_open: false,
            mwl: Vec::new(),
            mic: Vec::new(),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Outside,
    Mul,
    Mda,
    Other,
}

fn next_mode(mode: Mode, command: &str) -> Option<Mode> {
    match (mode, command) {
        (_, "MUL") => Some(Mode::Mul),
        (Mode::Outside, _) | (_, "MEX") => Some(Mode::Outside),
        (_, "MDA") => Some(Mode::Mda),
        (_, "MAN" | "MAU" | "MTO" | "MPL" | "MPR" | "MLI" | "MCH") => Some(Mode::Other),
        _ => None,
    }
}

pub(super) fn parse(text: &str) -> ParseResult<Stack> {
    let mut mode = Mode::Outside;
    let mut stack = None;
    let mut warnings = Vec::new();
    let mut saw_decimal_comma = false;
    for command in commands(text) {
        let Some((head, args)) = command.tokens.split_first() else {
            continue;
        };
        let name = head.name();
        if let Some(next) = next_mode(mode, &name) {
            if next == Mode::Mda {
                stack = Some(EnteredStack::default());
            }
            if name == "MCH" && next == Mode::Other {
                warnings.push(unknown_command(head.text, command.line));
            }
            mode = next;
        } else if mode == Mode::Mda
            && let Some(stack) = &mut stack
        {
            if !saw_decimal_comma && name != "TIT" && command.tokens.iter().any(decimal_comma) {
                saw_decimal_comma = true;
                let line = command.line;
                warnings.push(format!("Line {line} is the first with a decimal comma. TFStudio reads a comma between two digits as a decimal point, but CODE V does not read such a number, so this file does not run in CODE V as it is."));
            }
            stack.receive(head, args, command.line, &mut warnings)?;
        }
    }
    stack.ok_or_else(|| NO_STACK.to_owned())?.finish(warnings)
}

impl EnteredStack {
    fn receive(
        &mut self,
        head: &Token<'_>,
        args: &[Token<'_>],
        line: usize,
        warnings: &mut Vec<String>,
    ) -> ParseResult<()> {
        if self.mic_open {
            self.receive_mic(head, args, line, warnings)
        } else {
            self.receive_mda(head, args, line, warnings)
        }
    }

    fn receive_mda(
        &mut self,
        head: &Token<'_>,
        args: &[Token<'_>],
        line: usize,
        warnings: &mut Vec<String>,
    ) -> ParseResult<()> {
        let first = args.first().map_or("", |token| token.text);
        match head.name().as_str() {
            "PHT" => match first.as_bytes().first().map(u8::to_ascii_uppercase) {
                Some(b'Y') => self.physical = true,
                Some(b'N') => self.physical = false,
                _ => {}
            },
            "TIT" => {
                self.title = args
                    .iter()
                    .map(|token| token.text)
                    .collect::<Vec<_>>()
                    .join(" ")
            }
            "WL" => self
                .wavelengths
                .extend(kept_values(args, "WL", line, warnings)?),
            "WLG" => self.wavelengths.extend(wavelength_range(args, line)?),
            "REF" => self.reference = Some(number(args.first(), line)?),
            "ANG" => self.angles = numbers(args, line)?,
            "INC" => self.incident = index(args, line, false)?,
            "SUB" => self.substrate = Some(index(args, line, false)?),
            "COA" => self.coating(args, line)?,
            "GRO" => {
                replace_exact(&mut self.groups, first.to_owned(), Vec::new());
                self.open_group = self.groups.iter().position(|(name, _)| name == first);
            }
            "END" => self.open_group = None,
            "MIC" => {
                self.mic_open = true;
                self.mwl.clear();
            }
            "GO" | "SAV" | "SVE" | "RES" | "CSA" | "OUT" | "TRN" | "RFL" | "AVE" | "SPL"
            | "PPL" | "ALL" | "RAN" | "SPA" | "STL" | "RPT" | "RST" | "TRT" | "WTW" | "WTA"
            | "MNT" | "MXT" | "MNC" | "MXC" | "IMP" | "DLT" | "DLN" | "DIR" | "DEL" | "COP"
            | "REN" => {}
            _ => warnings.push(unknown_command(head.text, line)),
        }
        Ok(())
    }

    fn coating(&mut self, args: &[Token<'_>], line: usize) -> ParseResult<()> {
        if let [Token { text, quoted: true }] = args {
            let group = label_position(&self.groups, text).ok_or_else(|| {
                format!("COA calls group '{text}', which no GRO before it defines.")
            })?;
            let layers = self.groups[group].1.clone();
            for layer in layers {
                self.push_layer(layer)?;
            }
        } else {
            self.push_layer(EnteredLayer {
                thickness: number(args.first(), line)?,
                code: number(args.get(1), line)?,
                index: index(args.get(2..).unwrap_or_default(), line, true)?,
                line,
            })?;
        }
        Ok(())
    }

    fn push_layer(&mut self, layer: EnteredLayer) -> ParseResult<()> {
        if self.layers.len() >= MAX_LAYERS {
            return Err(format!("More than {MAX_LAYERS} layers in the MDA stack."));
        }
        if let Some(group) = self.open_group {
            self.groups[group].1.push(layer.clone());
        }
        self.layers.push(layer);
        Ok(())
    }

    fn receive_mic(
        &mut self,
        head: &Token<'_>,
        args: &[Token<'_>],
        line: usize,
        warnings: &mut Vec<String>,
    ) -> ParseResult<()> {
        if head.quoted {
            let n = kept_values(args, head.text, line, warnings)?;
            let entry = MicEntry {
                wavelengths: self.mwl.clone(),
                n,
                k: None,
                line,
            };
            replace_exact(&mut self.mic, head.text.to_owned(), entry);
            return Ok(());
        }
        match head.name().as_str() {
            "MWL" => self.mwl = kept_values(args, "MWL", line, warnings)?,
            "END" => self.mic_open = false,
            "EXT" => {
                let label = args.first().map_or("", |token| token.text);
                let entry =
                    label_position(&self.mic, label).ok_or_else(|| unknown_material(label))?;
                let k = kept_values(&args[1..], "EXT", line, warnings)?;
                self.mic[entry].1.k = Some((line, k));
            }
            _ => warnings.push(unknown_command(head.text, line)),
        }
        Ok(())
    }

    fn finish(self, mut warnings: Vec<String>) -> ParseResult<Stack> {
        if self.layers.is_empty() {
            return Err(NO_STACK.to_owned());
        }
        let substrate = self.substrate.ok_or_else(|| missing_command("SUB"))?;
        let Some(center) = self.wavelengths.len().checked_sub(1).map(|last| last / 2) else {
            return Err(missing_command("WL"));
        };
        let reference = self.reference.unwrap_or(self.wavelengths[center]);
        let mic = mic_tables(self.mic)?;
        let incident = resolve(self.incident, &mic)?;
        let substrate = resolve(substrate, &mic)?;
        let mut outside = HashSet::new();
        let mut layers = Vec::with_capacity(self.layers.len());
        for entered in self.layers {
            let index = resolve(entered.index, &mic)?;
            let thickness = if self.physical {
                entered.thickness
            } else {
                let n = real_at_reference(&index, &mic, reference, &mut outside, &mut warnings)?;
                let thickness = entered.thickness * reference / n;
                if !(n > 0.0 && thickness.is_finite()) {
                    return Err(bad_number(entered.line, &n.to_string()));
                }
                thickness
            };
            layers.push(Layer {
                index,
                thickness,
                code: entered.code,
            });
        }
        let angles = if self.angles.is_empty() {
            vec![0.0]
        } else {
            self.angles
        };
        Ok(Stack {
            title: self.title,
            reference,
            wavelengths: self.wavelengths,
            angles,
            incident,
            substrate,
            layers,
            mic,
            warnings,
        })
    }
}

fn mic_tables(entries: Vec<(String, MicEntry)>) -> ParseResult<MicTables> {
    entries
        .into_iter()
        .map(|(label, entry)| {
            let count = entry.wavelengths.len();
            if count == 0 || entry.n.len() != count {
                return Err(mic_mismatch(&label, entry.line));
            }
            let k = if let Some((line, k)) = entry.k {
                if k.len() != count {
                    return Err(mic_mismatch(&label, line));
                }
                k
            } else {
                vec![0.0; count]
            };
            let rows = entry
                .wavelengths
                .into_iter()
                .zip(entry.n)
                .zip(k)
                .map(|((wavelength, n), k)| [wavelength, n, k])
                .collect();
            Ok((label, rows))
        })
        .collect()
}

fn resolve(index: Index, mic: &MicTables) -> ParseResult<Index> {
    if let Index::Label(label) = index {
        let at = label_position(mic, &label).ok_or_else(|| unknown_material(&label))?;
        Ok(Index::Label(mic[at].0.clone()))
    } else {
        Ok(index)
    }
}

fn real_at_reference(
    index: &Index,
    mic: &MicTables,
    reference: f64,
    outside: &mut HashSet<String>,
    warnings: &mut Vec<String>,
) -> ParseResult<f64> {
    match index {
        Index::Constant { n, .. } => Ok(*n),
        Index::Label(label) => {
            let at = label_position(mic, label).ok_or_else(|| unknown_material(label))?;
            let curve = Curve::new(&mic[at].1)
                .ok_or_else(|| format!("MIC entry '{label}' has repeated wavelengths."))?;
            if curve.outside(reference) && outside.insert(label.clone()) {
                warnings.push(format!("REF is outside the MWL range of '{label}', so thicknesses in waves were converted with its n at REF extrapolated from the table, the way CODE V extrapolates it."));
            }
            Ok(curve.n(reference))
        }
    }
}

fn missing_command(name: &str) -> String {
    format!("The file has no {name}, which CODE V needs to define the stack.")
}

fn mic_mismatch(label: &str, line: usize) -> String {
    format!("Line {line}: MIC entry '{label}' does not have one value for each MWL wavelength.")
}

fn unknown_command(command: &str, line: usize) -> String {
    format!("Line {line}: {command} is not a command TFStudio reads, so it was skipped.")
}
