// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

#![forbid(unsafe_code)]
#![doc = "Platform-independent execution engine for STGraphX."]

mod document;
mod error;
mod expression;
mod functions;
mod model;
mod random;
mod unit;
mod value;

pub use document::{
    EdgeDocument, ExecutionDocument, LocalFunctionDocument, ModelDocument, NodeDocument,
};
pub use error::EngineError;
pub use model::{
    check_compatibility_json, compile_json, CompatibilityIssue, CompiledModel, Evaluation,
    ExecutionConfig, Integrator, NodeKind, NodeValue, Simulation, SimulationSnapshot,
};
pub use value::{Tensor, Value};

/// Information exposed by the engine before model execution is implemented.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineInfo {
    pub name: &'static str,
    pub version: &'static str,
    pub api_version: u32,
    pub capabilities: &'static [&'static str],
}

/// Returns the identity and currently implemented capabilities of the engine.
pub const fn engine_info() -> EngineInfo {
    EngineInfo {
        name: "STGraphX Rust engine",
        version: env!("CARGO_PKG_VERSION"),
        api_version: 1,
        capabilities: &[
            "scalar-parameters",
            "scalar-algebraic-nodes",
            "arithmetic-expressions",
            "scalar-state-nodes",
            "discrete-state-transitions",
            "euler-integration",
            "time-series-simulation",
            "numeric-tensors",
            "vector-matrix-arithmetic",
            "comparisons-and-logic",
            "expression-pipelines",
            "vectorized-conditionals",
            "built-in-numeric-functions",
            "tensor-reducers",
            "tensor-indexing-and-slicing",
            "generated-arrays",
            "numeric-range",
            "seeded-random",
            "random-collection-functions",
            "uniform-distribution",
            "exponential-distribution",
            "bernoulli-distribution",
            "binomial-distribution",
            "poisson-distribution",
            "gaussian-distribution",
            "vector-set-functions",
            "array-set-at",
            "array-remove-at",
            "tensor-append",
            "tensor-remove",
            "tensor-transpose",
            "matrix-structure-functions",
            "matrix-coordinate-functions",
            "matrix-neighborhood-functions",
            "coordinate-grid-functions",
            "polynomial-regression",
            "tensor-resize",
            "frequency-tables",
            "vector-sort",
            "tensor-extremum-indices",
            "statistical-reducers",
            "vector-correlation",
            "extended-math-functions",
            "piecewise-signals",
            "spline-signals",
            "array-iterations",
            "global-parameters",
            "model-local-functions",
            "rk4-pure-integral",
            "hierarchical-submodels",
            "unit-aware-arithmetic",
            "numeric-read-data",
            "nullable-conditional-results",
            "record-arrays",
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_exposes_identity_and_first_capabilities() {
        let info = engine_info();

        assert_eq!(info.name, "STGraphX Rust engine");
        assert_eq!(info.api_version, 1);
        assert!(info.capabilities.contains(&"scalar-algebraic-nodes"));
        assert!(info.capabilities.contains(&"scalar-state-nodes"));
        assert!(info.capabilities.contains(&"generated-arrays"));
        assert!(info.capabilities.contains(&"numeric-range"));
        assert!(info.capabilities.contains(&"seeded-random"));
        assert!(info.capabilities.contains(&"random-collection-functions"));
        assert!(info.capabilities.contains(&"uniform-distribution"));
        assert!(info.capabilities.contains(&"exponential-distribution"));
        assert!(info.capabilities.contains(&"bernoulli-distribution"));
        assert!(info.capabilities.contains(&"binomial-distribution"));
        assert!(info.capabilities.contains(&"poisson-distribution"));
        assert!(info.capabilities.contains(&"gaussian-distribution"));
        assert!(info.capabilities.contains(&"vector-set-functions"));
        assert!(info.capabilities.contains(&"array-set-at"));
        assert!(info.capabilities.contains(&"array-remove-at"));
        assert!(info.capabilities.contains(&"array-iterations"));
        assert!(info.capabilities.contains(&"matrix-structure-functions"));
        assert!(info.capabilities.contains(&"matrix-coordinate-functions"));
        assert!(info.capabilities.contains(&"matrix-neighborhood-functions"));
        assert!(info.capabilities.contains(&"coordinate-grid-functions"));
        assert!(info.capabilities.contains(&"polynomial-regression"));
        assert!(info.capabilities.contains(&"tensor-resize"));
        assert!(info.capabilities.contains(&"frequency-tables"));
        assert!(info.capabilities.contains(&"vector-sort"));
        assert!(info.capabilities.contains(&"tensor-extremum-indices"));
        assert!(info.capabilities.contains(&"statistical-reducers"));
        assert!(info.capabilities.contains(&"vector-correlation"));
        assert!(info.capabilities.contains(&"extended-math-functions"));
        assert!(info.capabilities.contains(&"piecewise-signals"));
        assert!(info.capabilities.contains(&"spline-signals"));
        assert!(info.capabilities.contains(&"expression-pipelines"));
        assert!(info.capabilities.contains(&"global-parameters"));
        assert!(info.capabilities.contains(&"hierarchical-submodels"));
        assert!(info.capabilities.contains(&"unit-aware-arithmetic"));
        assert!(info.capabilities.contains(&"numeric-read-data"));
        assert!(info.capabilities.contains(&"nullable-conditional-results"));
    }
}
