// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use std::collections::HashMap;

use serde::Deserialize;

fn default_model_version() -> u32 {
    1
}

fn default_time_step() -> f64 {
    1.0
}

fn default_end_time() -> f64 {
    10.0
}

fn default_integrator() -> String {
    "euler".to_string()
}

const fn default_check_units() -> bool {
    true
}

const fn default_strict_definitions() -> bool {
    false
}

/// Time configuration read from an STGraphX model document.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionDocument {
    #[serde(default)]
    pub t0: f64,
    #[serde(default = "default_time_step")]
    pub dt: f64,
    #[serde(default = "default_end_time")]
    pub t1: f64,
    #[serde(default = "default_integrator")]
    pub integrator: String,
    #[serde(default)]
    pub random_seed: Option<f64>,
    #[serde(default, rename = "timeUnit")]
    pub time_unit: String,
    /// Runtime-only execution option supplied by the frontend. It is not
    /// required in persisted model documents, where unit checks are enabled
    /// by default.
    #[serde(default = "default_check_units", rename = "checkUnits")]
    pub check_units: bool,
    #[serde(default = "default_strict_definitions", rename = "strictDefinitions")]
    pub strict_definitions: bool,
}

impl Default for ExecutionDocument {
    fn default() -> Self {
        Self {
            t0: 0.0,
            dt: default_time_step(),
            t1: default_end_time(),
            integrator: default_integrator(),
            random_seed: None,
            time_unit: String::new(),
            check_units: default_check_units(),
            strict_definitions: default_strict_definitions(),
        }
    }
}

/// Minimal part of an STGraphX model document needed by the first engine slice.
#[derive(Debug, Clone, Deserialize)]
pub struct ModelDocument {
    #[serde(default = "default_model_version")]
    pub version: u32,
    #[serde(default)]
    pub nodes: Vec<NodeDocument>,
    #[serde(default)]
    pub edges: Vec<EdgeDocument>,
    #[serde(default, rename = "localFunctions")]
    pub local_functions: Vec<LocalFunctionDocument>,
    #[serde(default)]
    pub execution: ExecutionDocument,
    #[serde(default, rename = "unitDefinitions")]
    pub unit_definitions: Vec<UnitDefinitionDocument>,
    /// Documents of submodels already resolved by the caller. Keys are model
    /// paths relative to the root model. Keeping resolution outside the core
    /// preserves its platform independence.
    #[serde(default)]
    pub submodels: HashMap<String, ModelDocument>,
    /// Numeric workbook cells resolved by the caller. The core deliberately
    /// receives no paths or XLSX bytes and therefore remains platform-neutral.
    #[serde(default, rename = "readDataCache")]
    pub read_data_cache: HashMap<String, HashMap<String, HashMap<String, f64>>>,
}

/// Named unit equation declared by a model.
#[derive(Debug, Clone, Deserialize)]
pub struct UnitDefinitionDocument {
    #[serde(default)]
    pub symbol: String,
    #[serde(default)]
    pub expression: String,
}

/// Reusable expression function stored at model level.
#[derive(Debug, Clone, Deserialize)]
pub struct LocalFunctionDocument {
    pub name: String,
    #[serde(default)]
    pub params: Vec<String>,
    #[serde(default)]
    pub expression: String,
    #[serde(default)]
    pub description: String,
}

/// Node data read from the current STGraphX JSON format.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeDocument {
    pub id: i64,
    pub name: String,
    #[serde(rename = "type")]
    pub node_type: String,
    #[serde(default)]
    pub global: bool,
    #[serde(default)]
    pub input: bool,
    #[serde(default)]
    pub output: bool,
    #[serde(default)]
    pub value_expression: String,
    #[serde(default)]
    pub initial_state: String,
    #[serde(default)]
    pub state_transition: String,
    #[serde(default)]
    pub model_path: String,
    #[serde(default)]
    pub input_bindings: HashMap<String, String>,
    #[serde(default)]
    pub unit: String,
    /// Internal marker used after flattening a submodel bundle. It is not part
    /// of the persisted STGraphX document format.
    #[serde(skip)]
    pub hidden: bool,
    /// Marks an input parameter replaced by a binding from its parent model.
    /// The marker is internal to the flattened document and is propagated by
    /// the compiler to parameter expressions that depend on that binding.
    #[serde(skip)]
    pub dynamic_parameter: bool,
}

/// Directed dependency stored in an STGraphX model document.
#[derive(Debug, Clone, Deserialize)]
pub struct EdgeDocument {
    #[serde(default)]
    pub id: i64,
    pub from: i64,
    pub to: i64,
}
