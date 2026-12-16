// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::OnceLock;

use crate::document::UnitDefinitionDocument;

/// Dimension and scale relative to coherent SI base units.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Unit {
    dimensions: BTreeMap<String, i32>,
    pub(crate) scale: f64,
}

impl Unit {
    pub(crate) fn dimensionless() -> Self {
        Self {
            dimensions: BTreeMap::new(),
            scale: 1.0,
        }
    }
    pub(crate) fn compatible_with(&self, other: &Self) -> bool {
        self.dimensions == other.dimensions
    }
    pub(crate) fn is_dimensionless(&self) -> bool {
        self.dimensions.is_empty()
    }
    pub(crate) fn multiply(&self, other: &Self) -> Self {
        self.combine(other, 1)
    }
    pub(crate) fn divide(&self, other: &Self) -> Self {
        self.combine(other, -1)
    }
    pub(crate) fn pow(&self, exponent: i32) -> Self {
        Self {
            dimensions: self
                .dimensions
                .iter()
                .filter_map(|(name, power)| {
                    let power = power * exponent;
                    (power != 0).then(|| (name.clone(), power))
                })
                .collect(),
            scale: self.scale.powi(exponent),
        }
    }
    pub(crate) fn sqrt(&self) -> Option<Self> {
        let mut dimensions = BTreeMap::new();
        for (name, power) in &self.dimensions {
            if power % 2 != 0 {
                return None;
            }
            dimensions.insert(name.clone(), power / 2);
        }
        Some(Self {
            dimensions,
            scale: self.scale.sqrt(),
        })
    }
    fn combine(&self, other: &Self, sign: i32) -> Self {
        let mut dimensions = self.dimensions.clone();
        for (name, power) in &other.dimensions {
            let next = dimensions.get(name).copied().unwrap_or(0) + sign * power;
            if next == 0 {
                dimensions.remove(name);
            } else {
                dimensions.insert(name.clone(), next);
            }
        }
        Self {
            dimensions,
            scale: self.scale * other.scale.powi(sign),
        }
    }
    pub(crate) fn coherent(&self) -> Self {
        Self {
            dimensions: self.dimensions.clone(),
            scale: 1.0,
        }
    }
}

#[allow(dead_code)]
pub(crate) fn empty_units() -> &'static HashMap<String, Unit> {
    static EMPTY: OnceLock<HashMap<String, Unit>> = OnceLock::new();
    EMPTY.get_or_init(HashMap::new)
}

#[allow(dead_code)]
pub(crate) fn dimensionless_ref() -> &'static Unit {
    static UNIT: OnceLock<Unit> = OnceLock::new();
    UNIT.get_or_init(Unit::dimensionless)
}

pub(crate) fn parse_definitions(entries: &[UnitDefinitionDocument]) -> HashMap<String, String> {
    let mut definitions = HashMap::from([
        ("Hz".to_string(), "1/s".to_string()),
        ("N".to_string(), "kg*m/s^2".to_string()),
        ("Pa".to_string(), "N/m^2".to_string()),
        ("J".to_string(), "N*m".to_string()),
        ("W".to_string(), "J/s".to_string()),
        ("C".to_string(), "A*s".to_string()),
        ("V".to_string(), "W/A".to_string()),
        ("ohm".to_string(), "V/A".to_string()),
    ]);
    for entry in entries {
        let symbol = entry.symbol.trim();
        let expression = entry.expression.trim();
        if !symbol.is_empty() && !expression.is_empty() {
            definitions.insert(symbol.to_string(), expression.to_string());
        }
    }
    definitions
}

pub(crate) fn parse(source: &str, definitions: &HashMap<String, String>) -> Result<Unit, String> {
    parse_inner(source.trim(), definitions, &mut HashSet::new())
}

fn parse_inner(
    source: &str,
    definitions: &HashMap<String, String>,
    resolving: &mut HashSet<String>,
) -> Result<Unit, String> {
    if source.is_empty() || source == "1" {
        return Ok(Unit::dimensionless());
    }
    let compact = source.replace(char::is_whitespace, "");
    let mut unit = Unit::dimensionless();
    let mut division = false;
    for token in compact.split_inclusive(['*', '/']) {
        let (part, operator) = match token.chars().last() {
            Some('*' | '/') => (&token[..token.len() - 1], token.chars().last()),
            _ => (token, None),
        };
        if part.is_empty() {
            return Err(format!("invalid unit '{source}'"));
        }
        let sign = if division { -1 } else { 1 };
        let (symbol, power) = match part.split_once('^') {
            Some((name, exponent)) => (
                name,
                exponent
                    .parse::<i32>()
                    .map_err(|_| format!("invalid unit '{source}'"))?,
            ),
            None => (part, 1),
        };
        let component = resolve_symbol(symbol, definitions, resolving)?;
        unit = unit.combine(&component.pow(power * sign), 1);
        division = matches!(operator, Some('/'));
    }
    Ok(unit)
}

fn resolve_symbol(
    symbol: &str,
    definitions: &HashMap<String, String>,
    resolving: &mut HashSet<String>,
) -> Result<Unit, String> {
    if let Ok(scale) = symbol.parse::<f64>() {
        return Ok(Unit {
            dimensions: BTreeMap::new(),
            scale,
        });
    }
    let base = |name: &str, scale: f64| Unit {
        dimensions: BTreeMap::from([(name.to_string(), 1)]),
        scale,
    };
    match symbol {
        "m" | "s" | "A" | "K" | "mol" | "cd" | "rad" => return Ok(base(symbol, 1.0)),
        "kg" => return Ok(base("kg", 1.0)),
        "g" => return Ok(base("kg", 1e-3)),
        _ => {}
    }
    if let Some(expression) = definitions.get(symbol) {
        if !resolving.insert(symbol.to_string()) {
            return Err(format!("cyclic unit definition '{symbol}'"));
        }
        let result = parse_inner(expression, definitions, resolving);
        resolving.remove(symbol);
        return result;
    }
    const PREFIXES: [(&str, f64); 12] = [
        ("da", 1e1),
        ("Y", 1e24),
        ("M", 1e6),
        ("k", 1e3),
        ("h", 1e2),
        ("d", 1e-1),
        ("c", 1e-2),
        ("m", 1e-3),
        ("u", 1e-6),
        ("µ", 1e-6),
        ("n", 1e-9),
        ("p", 1e-12),
    ];
    for (prefix, factor) in PREFIXES {
        if let Some(rest) = symbol.strip_prefix(prefix).filter(|rest| !rest.is_empty()) {
            // Do not turn arbitrary user dimensions into prefixed units.  For
            // example, `mese` is a time dimension in several models, not
            // `m` multiplied by an unknown `ese`.  A prefix is meaningful
            // only when its remainder is a known SI symbol or a declared
            // model unit.
            if is_known_symbol(rest, definitions) {
                let mut resolved = resolve_symbol(rest, definitions, resolving)?;
                resolved.scale *= factor;
                return Ok(resolved);
            }
        }
    }
    // User-defined primitive dimensions (currency, pieces, etc.).
    Ok(base(symbol, 1.0))
}

fn is_known_symbol(symbol: &str, definitions: &HashMap<String, String>) -> bool {
    matches!(
        symbol,
        "m" | "s" | "A" | "K" | "mol" | "cd" | "rad" | "kg" | "g"
    ) || definitions.contains_key(symbol)
}
