use std::collections::HashMap;

use super::{
    FLOAT32_TOLERANCE, Index, Layer, MicRow, MicTables, NOT_MUL, ParseResult, Stack, file_number,
    replace_exact, shortest_near, significant, tokens::lines,
};

type MulResult<T> = Result<T, &'static str>;

struct Reader<'a, T>(T)
where
    T: Iterator<Item = &'a str>;

impl<'a, T: Iterator<Item = &'a str>> Reader<'a, T> {
    fn line(&mut self) -> MulResult<&'a str> {
        self.0.next().ok_or(NOT_MUL)
    }

    fn block<V>(&mut self, count: usize, parse: impl Fn(&str) -> Option<V>) -> MulResult<Vec<V>> {
        let mut values = Vec::new();
        while values.len() < count {
            let entry = self.line()?.split_whitespace();
            let previous = values.len();
            for field in entry {
                values.push(parse(field).ok_or(NOT_MUL)?);
            }
            if values.len() == previous || values.len() > count {
                return Err(NOT_MUL);
            }
        }
        Ok(values)
    }

    fn ints(&mut self, count: usize) -> MulResult<Vec<i32>> {
        self.block(count, |s| s.parse().ok())
    }

    fn reals(&mut self, count: usize) -> MulResult<Vec<f64>> {
        self.block(count, fortran_real)
    }

    fn labels(&mut self) -> MulResult<Vec<String>> {
        let line = self.line()?;
        let mut rest = line.get(10..).ok_or(NOT_MUL)?;
        let count = line[..10].trim().parse::<usize>().map_err(|_| NOT_MUL)?;
        let mut labels = Vec::new();
        while labels.len() < count {
            if rest.trim().is_empty() {
                rest = self.line()?.get(10..).ok_or(NOT_MUL)?;
            }
            let field = rest.get(..rest.len().min(10)).ok_or(NOT_MUL)?;
            labels.push(field.trim().to_owned());
            rest = rest.get(field.len()..).ok_or(NOT_MUL)?;
        }
        Ok(labels)
    }
}

fn fortran_real(token: &str) -> Option<f64> {
    // A three-digit Fortran G exponent can use the space otherwise occupied by E.
    let normalized = token.replace(['D', 'd'], "e");
    let normal = normalized.parse::<f64>().ok();
    normal
        .or_else(|| {
            let at = normalized.get(1..)?.find(['+', '-'])? + 1;
            format!("{}e{}", &normalized[..at], &normalized[at..])
                .parse()
                .ok()
        })
        .filter(|value| value.is_finite())
}

struct Header {
    title: String,
    media: usize,
    wavelengths: usize,
    mic_len: usize,
    settings: usize,
    angles: usize,
    sampled_start: usize,
}

impl Header {
    fn read<'a, T: Iterator<Item = &'a str>>(reader: &mut Reader<'a, T>) -> MulResult<Self> {
        let fields: Vec<_> = reader.line()?.split_whitespace().collect();
        let [format @ ("5" | "6"), _] = fields.as_slice() else {
            return Err(NOT_MUL);
        };
        let title = reader.line()?.trim_end().to_owned();
        reader.line()?;
        reader.ints(5)?;
        let counts = reader.ints(45)?;
        reader.ints(12)?;
        Self::counts(title, format, &counts)
    }

    fn counts(title: String, format: &str, counts: &[i32]) -> MulResult<Self> {
        // Fields of the 45-integer header. Format 5 repeats its WL and ANG counts.
        let get = |at: usize| usize::try_from(counts[at]).map_err(|_| NOT_MUL);
        let header = Self {
            title,
            media: get(16)?,
            wavelengths: get(17)?,
            mic_len: get(18)?,
            settings: get(22)?,
            angles: get(28)?,
            sampled_start: get(35)?,
        };
        let required_counts = [
            header.wavelengths,
            header.mic_len,
            header.sampled_start,
            header.angles,
        ];
        if required_counts.contains(&0)
            || header.media < 3
            || get(26)? != header.media - 1
            || header.angles > header.settings.saturating_sub(20)
        {
            return Err(NOT_MUL);
        }
        if format == "5" && [get(4)?, get(42)?] != [header.wavelengths, header.angles] {
            return Err(NOT_MUL);
        }
        Ok(header)
    }
}

struct Record {
    header: Header,
    codes: Vec<i32>,
    pointers: Vec<i32>,
    mic_links: Vec<i32>,
    settings: Vec<f64>,
    wavelengths: Vec<f64>,
    waves: Vec<f64>,
    extinction: Vec<f64>,
    indices: Vec<f64>,
    labels: Vec<String>,
    mic: Vec<f64>,
}

impl Record {
    fn read(text: &str) -> MulResult<Self> {
        let mut reader = Reader(lines(text));
        let header = Header::read(&mut reader)?;
        let codes = reader.ints(header.media)?;
        let pointers = reader.ints(header.media)?;
        let mic_links = reader.ints(header.mic_len)?;
        let settings = reader.reals(header.settings)?;
        let wavelengths = reader.reals(header.wavelengths)?;
        for _ in 0..4 {
            reader.reals(header.wavelengths)?;
        }
        let waves = reader.reals(header.media)?;
        let extinction = reader.reals(header.media)?;
        let indices = reader.reals(header.media)?;
        let labels = reader.labels()?;
        let mic = reader.reals(header.mic_len)?;
        Ok(Self {
            header,
            codes,
            pointers,
            mic_links,
            settings,
            wavelengths,
            waves,
            extinction,
            indices,
            labels,
            mic,
        })
    }

    fn index(&self, at: usize, labels: &HashMap<usize, String>) -> MulResult<Index> {
        if let Ok(pointer) = usize::try_from(self.pointers[at]) {
            let label = labels.get(&pointer).ok_or(NOT_MUL)?;
            Ok(Index::Label(label.clone()))
        } else {
            Ok(Index::Constant {
                n: file_number(self.indices[at]),
                k: file_number(self.extinction[at]),
            })
        }
    }

    fn layer(
        &self,
        at: usize,
        reference: f64,
        labels: &HashMap<usize, String>,
    ) -> MulResult<Layer> {
        let index = self.index(at, labels)?;
        let n = match &index {
            Index::Constant { n, .. } => *n,
            Index::Label(_) => self.indices[at],
        };
        // SAV stores a layer's optical thickness in waves with n at REF.
        let thickness = self.waves[at] * reference / n;
        if n <= 0.0 || !thickness.is_finite() {
            return Err(NOT_MUL);
        }
        Ok(Layer {
            index,
            thickness,
            code: f64::from(self.codes[at]),
        })
    }

    fn finish(self) -> MulResult<Stack> {
        let (mic, labels) = self.mic_tables()?;
        let reference = file_number(self.settings[6] * 1000.0);
        let last = self.header.media - 1;
        let incident = self.index(0, &labels)?;
        let substrate = self.index(last, &labels)?;
        let layers = (1..last)
            .map(|i| self.layer(i, reference, &labels))
            .collect::<MulResult<_>>()?;
        let angles = self.settings[20..20 + self.header.angles]
            .iter()
            .map(|rad| shortest_near(rad.to_degrees(), 2.0 * FLOAT32_TOLERANCE))
            .collect();
        let wavelengths = self
            .wavelengths
            .into_iter()
            .map(|um| file_number(um * 1000.0))
            .collect();
        Ok(Stack {
            title: self.header.title,
            reference,
            wavelengths,
            angles,
            incident,
            substrate,
            layers,
            mic,
            warnings: Vec::new(),
        })
    }

    // For the 1-based MIC positions, each group starts with its wavelengths.
    // The following label word points to this material's n and k at those
    // wavelengths. Later blocks hold each material at the analysis wavelengths.
    fn mic_tables(&self) -> MulResult<(MicTables, HashMap<usize, String>)> {
        let sampled_start = self.header.sampled_start;
        let mut rows = Vec::new();
        let mut start = if sampled_start > 1 { 1 } else { 0 };
        while start > 0 {
            start = self.read_group(start, &mut rows)?;
        }
        let stride = 2 * self.header.wavelengths + 1;
        let remaining = self.mic.len().checked_sub(sampled_start).ok_or(NOT_MUL)?;
        let blocks = remaining / stride;
        if remaining % stride != 0 || self.labels.len() != rows.len() + blocks {
            return Err(NOT_MUL);
        }
        let table_count = rows.len();
        let mut tables = Vec::with_capacity(table_count);
        for (label, rows) in self.labels.iter().zip(rows) {
            replace_exact(&mut tables, label.clone(), rows);
        }
        let mut labels = HashMap::new();
        for (at, label) in self.labels[table_count..].iter().enumerate() {
            if !tables.iter().any(|(name, _)| name == label) {
                return Err(NOT_MUL);
            }
            labels.insert(sampled_start + at * stride, label.clone());
        }
        Ok((tables, labels))
    }

    fn read_group(&self, start: usize, rows: &mut Vec<Vec<MicRow>>) -> MulResult<usize> {
        let count = self.link(start)?;
        let mut word = self.link(start + 1)?;
        if count == 0 || word != start + count {
            return Err(NOT_MUL);
        }
        let wavelengths = self.span(start, count)?;
        loop {
            let n = self.span(word + 1, count)?;
            let k = self.span(word + 1 + count, count)?;
            rows.push(
                wavelengths
                    .iter()
                    .zip(n)
                    .zip(k)
                    .map(|((&um, &n), &k)| [significant(um * 1000.0, 12), n, k])
                    .collect(),
            );
            let next = self.link(word + 1)?;
            let end = if next == 0 {
                self.header.sampled_start
            } else {
                next
            };
            if end != word + 2 * count + 1 || end > self.header.sampled_start {
                return Err(NOT_MUL);
            }
            word = next;
            if word == 0 || self.link(word)? > 0 {
                return Ok(word);
            }
        }
    }

    fn link(&self, at: usize) -> MulResult<usize> {
        let index = at.checked_sub(1).ok_or(NOT_MUL)?;
        usize::try_from(*self.mic_links.get(index).ok_or(NOT_MUL)?).map_err(|_| NOT_MUL)
    }

    fn span(&self, at: usize, count: usize) -> MulResult<&[f64]> {
        let index = at.checked_sub(1).ok_or(NOT_MUL)?;
        self.mic.get(index..index + count).ok_or(NOT_MUL)
    }
}

pub(super) fn parse(text: &str) -> ParseResult<Stack> {
    Record::read(text)
        .and_then(Record::finish)
        .map_err(str::to_owned)
}
