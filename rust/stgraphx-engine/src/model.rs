// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use std::collections::{HashMap, HashSet};

use crate::document::{ExecutionDocument, LocalFunctionDocument, ModelDocument, NodeDocument};
use crate::error::EngineError;
use crate::expression::{self, EvaluationContext, Expression, LocalFunction};
use crate::functions;
use crate::random::{normalize_seed, RandomGenerator};
use crate::unit::{self, Unit};
use crate::value::Value;

const MAX_SIMULATION_STEPS: usize = 100_000;

type EvaluatedValues = (HashMap<String, Value>, Vec<Option<Value>>);

struct InitializedValues {
    states: Vec<Option<Value>>,
    parameters: Vec<Option<Value>>,
}

enum ExpressionMode<'a> {
    Regular,
    State {
        value: &'a Value,
        allow_integral: bool,
    },
}

/// Node kinds supported by the current executable slice of the Rust engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeKind {
    Parameter,
    Algebraic,
    State,
}

/// Numerical integration method selected by the model document.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Integrator {
    Euler,
    Rk4,
}

/// Validated time configuration used by a compiled model.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ExecutionConfig {
    pub t0: f64,
    pub dt: f64,
    pub t1: f64,
    pub integrator: Integrator,
    pub random_seed: Option<u32>,
    pub check_units: bool,
    pub strict_definitions: bool,
}

impl From<&ExecutionDocument> for ExecutionConfig {
    fn from(document: &ExecutionDocument) -> Self {
        Self {
            t0: document.t0,
            dt: document.dt,
            t1: document.t1,
            integrator: if document.integrator.eq_ignore_ascii_case("rk4") {
                Integrator::Rk4
            } else {
                Integrator::Euler
            },
            random_seed: normalize_seed(document.random_seed),
            check_units: document.check_units,
            strict_definitions: document.strict_definitions,
        }
    }
}

#[derive(Debug, Clone)]
struct CompiledNode {
    id: i64,
    name: String,
    visible: bool,
    unit: Unit,
    unit_declared: bool,
    kind: NodeKind,
    expression: Expression,
    integral_derivative: Option<Expression>,
    initial_expression: Option<Expression>,
    initial_dependencies: Vec<usize>,
    predecessors: Vec<usize>,
}

/// Immutable, validated plan that can be evaluated without reparsing expressions.
#[derive(Debug, Clone)]
pub struct CompiledModel {
    nodes: Vec<CompiledNode>,
    local_functions: HashMap<String, LocalFunction>,
    evaluation_order: Vec<usize>,
    initialization_order: Vec<usize>,
    state_indices: Vec<usize>,
    rk4_state_indices: Vec<usize>,
    execution: ExecutionConfig,
    units: HashMap<String, Unit>,
    time_unit: Unit,
    read_data_cache: HashMap<String, HashMap<String, HashMap<String, f64>>>,
}

/// Numeric value produced for one node.
#[derive(Debug, Clone, PartialEq)]
pub struct NodeValue {
    pub id: i64,
    pub name: String,
    pub value: Value,
}

/// Values produced by one evaluation of a compiled model.
#[derive(Debug, Clone, PartialEq)]
pub struct Evaluation {
    values: Vec<NodeValue>,
}

impl Evaluation {
    pub fn values(&self) -> &[NodeValue] {
        &self.values
    }

    pub fn value(&self, name: &str) -> Option<&Value> {
        self.values
            .iter()
            .find(|node| node.name == name)
            .map(|node| &node.value)
    }

    pub fn scalar(&self, name: &str) -> Option<f64> {
        self.value(name).and_then(Value::as_scalar)
    }
}

/// One time-stamped model evaluation in a simulation.
#[derive(Debug, Clone, PartialEq)]
pub struct SimulationSnapshot {
    time: f64,
    evaluation: Evaluation,
}

impl SimulationSnapshot {
    pub fn time(&self) -> f64 {
        self.time
    }

    pub fn evaluation(&self) -> &Evaluation {
        &self.evaluation
    }

    pub fn value(&self, name: &str) -> Option<&Value> {
        self.evaluation.value(name)
    }

    pub fn scalar(&self, name: &str) -> Option<f64> {
        self.evaluation.scalar(name)
    }
}

/// Complete sequence of snapshots produced by one simulation run.
#[derive(Debug, Clone, PartialEq)]
pub struct Simulation {
    snapshots: Vec<SimulationSnapshot>,
}

impl Simulation {
    pub fn snapshots(&self) -> &[SimulationSnapshot] {
        &self.snapshots
    }

    pub fn final_snapshot(&self) -> Option<&SimulationSnapshot> {
        self.snapshots.last()
    }
}

/// Loads and compiles a model from the current STGraphX JSON representation.
pub fn compile_json(source: &str) -> Result<CompiledModel, EngineError> {
    let document: ModelDocument = serde_json::from_str(source)
        .map_err(|error| EngineError::InvalidJson(error.to_string()))?;
    CompiledModel::compile(flatten_submodels(document)?)
}

/// A statically identifiable incompatibility, not a guarantee of runtime validity.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CompatibilityIssue {
    pub subject: String,
    pub field: &'static str,
    pub code: &'static str,
    pub detail: String,
}

/// Checks expressions in a resolved model bundle without evaluating the model.
pub fn check_compatibility_json(source: &str) -> Result<Vec<CompatibilityIssue>, EngineError> {
    let document: ModelDocument = serde_json::from_str(source)
        .map_err(|error| EngineError::InvalidJson(error.to_string()))?;
    let document = flatten_submodels(document)?;
    let local_names = document
        .local_functions
        .iter()
        .map(|f| f.name.as_str())
        .collect::<HashSet<_>>();
    let mut issues = Vec::new();
    let mut inspect = |subject: &str, field: &'static str, source: &str| {
        if source.trim().is_empty() {
            return;
        }
        match expression::parse(source) {
            Ok(expression) => {
                for call in expression.calls() {
                    if call != "if"
                        && !functions::is_supported(&call)
                        && !local_names.contains(call.as_str())
                    {
                        issues.push(CompatibilityIssue {
                            subject: subject.to_string(),
                            field,
                            code: "unsupportedFunction",
                            detail: call,
                        });
                    }
                }
                if field == "stateTransition"
                    && document.execution.integrator.eq_ignore_ascii_case("rk4")
                    && expression.integral_count() > 1
                {
                    issues.push(CompatibilityIssue {
                        subject: subject.to_string(),
                        field,
                        code: "multipleIntegrals",
                        detail: String::new(),
                    });
                }
            }
            Err(message) => issues.push(CompatibilityIssue {
                subject: subject.to_string(),
                field,
                code: "syntax",
                detail: message,
            }),
        }
    };
    for node in &document.nodes {
        match node.node_type.as_str() {
            "parameter" | "algebraic" => {
                inspect(&node.name, "valueExpression", &node.value_expression)
            }
            "state" => {
                inspect(&node.name, "initialState", &node.initial_state);
                inspect(&node.name, "stateTransition", &node.state_transition);
            }
            _ => {}
        }
    }
    for function in &document.local_functions {
        inspect(&function.name, "localFunction", &function.expression);
    }
    Ok(issues)
}

/// Lowers a bundle of hierarchical STGraphX documents to one flat numeric
/// graph. A child node is given a qualified internal name, and references such
/// as `plant.temperature` are rewritten to that name before expression parsing.
/// Consequently submodel states participate in the same simultaneous Euler/RK4
/// update as states of the parent model.
fn flatten_submodels(root: ModelDocument) -> Result<ModelDocument, EngineError> {
    if !root.nodes.iter().any(|node| node.node_type == "submodel") {
        return Ok(root);
    }
    let bundle = root.submodels.clone();
    let mut builder = FlatModelBuilder {
        bundle: &bundle,
        nodes: Vec::new(),
        local_functions: Vec::new(),
        next_id: 1,
        generated_edges: None,
    };
    let mut visiting = Vec::new();
    builder.flatten_scope(&root, "", "", true, &HashMap::new(), &mut visiting)?;
    builder.add_derived_edges()?;
    let edges = builder.edges();
    Ok(ModelDocument {
        version: root.version,
        nodes: builder.nodes,
        edges,
        local_functions: builder.local_functions,
        execution: root.execution,
        unit_definitions: root.unit_definitions,
        submodels: HashMap::new(),
        read_data_cache: root.read_data_cache,
    })
}

struct FlatModelBuilder<'a> {
    bundle: &'a HashMap<String, ModelDocument>,
    nodes: Vec<NodeDocument>,
    local_functions: Vec<LocalFunctionDocument>,
    next_id: i64,
    generated_edges: Option<Vec<crate::document::EdgeDocument>>,
}

impl<'a> FlatModelBuilder<'a> {
    fn flatten_scope(
        &mut self,
        document: &ModelDocument,
        prefix: &str,
        document_path: &str,
        visible: bool,
        input_overrides: &HashMap<String, String>,
        visiting: &mut Vec<String>,
    ) -> Result<(), EngineError> {
        let mut names = HashMap::new();
        let mut functions = HashMap::new();
        for node in document
            .nodes
            .iter()
            .filter(|node| node.node_type != "submodel")
        {
            names.insert(node.name.clone(), format!("{prefix}{}", node.name));
        }
        for function in &document.local_functions {
            let flattened_name = if prefix.is_empty() {
                function.name.clone()
            } else {
                format!("{prefix}fn_{}", function.name)
            };
            functions.insert(function.name.clone(), flattened_name);
        }

        let mut child_documents = Vec::new();
        for node in document
            .nodes
            .iter()
            .filter(|node| node.node_type == "submodel")
        {
            let resolved_path = resolve_submodel_path(document_path, &node.model_path);
            let child = self
                .bundle
                .get(&resolved_path)
                .or_else(|| self.bundle.get(&node.model_path))
                .ok_or_else(|| EngineError::MissingSubmodel {
                    node: node.name.clone(),
                    path: node.model_path.clone(),
                })?;
            if visiting.contains(&resolved_path) {
                let mut cycle = visiting.clone();
                cycle.push(resolved_path);
                return Err(EngineError::RecursiveSubmodel(cycle));
            }
            let child_prefix = format!("{prefix}{}__", node.name);
            for output in child.nodes.iter().filter(|child_node| child_node.output) {
                names.insert(
                    format!("{}.{}", node.name, output.name),
                    format!("{child_prefix}{}", output.name),
                );
            }
            child_documents.push((node, child, resolved_path, child_prefix));
        }

        let mut replacements = names;
        replacements.extend(functions.clone());

        for function in &document.local_functions {
            let mut flattened = function.clone();
            flattened.name = functions[&function.name].clone();
            flattened.expression = rewrite_expression(&function.expression, &replacements);
            self.local_functions.push(flattened);
        }

        for node in document
            .nodes
            .iter()
            .filter(|node| node.node_type != "submodel")
        {
            let mut flattened = node.clone();
            flattened.id = self.next_id;
            self.next_id += 1;
            flattened.name = replacements[&node.name].clone();
            flattened.hidden = !visible;
            flattened.value_expression = rewrite_expression(&node.value_expression, &replacements);
            flattened.initial_state = rewrite_expression(&node.initial_state, &replacements);
            flattened.state_transition = rewrite_expression(&node.state_transition, &replacements);
            if node.node_type == "parameter" || node.input {
                if let Some(override_expression) = input_overrides.get(&node.name) {
                    // A bound input is evaluated in the parent scope. Parameters
                    // normally have no dependencies, hence it becomes algebraic in
                    // the flattened execution graph.
                    flattened.node_type = "algebraic".to_string();
                    flattened.dynamic_parameter = true;
                    flattened.value_expression = override_expression.clone();
                }
            }
            self.nodes.push(flattened);
        }

        for (node, child, resolved_path, child_prefix) in child_documents {
            let child_inputs = child
                .nodes
                .iter()
                .filter(|child_node| child_node.node_type == "parameter" || child_node.input)
                .map(|child_node| child_node.name.as_str())
                .collect::<HashSet<_>>();
            let mut overrides = HashMap::new();
            for (input, expression) in &node.input_bindings {
                if !child_inputs.contains(input.as_str()) {
                    return Err(EngineError::InvalidSubmodelInput {
                        node: node.name.clone(),
                        input: input.clone(),
                    });
                }
                overrides.insert(input.clone(), rewrite_expression(expression, &replacements));
            }
            visiting.push(resolved_path.clone());
            self.flatten_scope(
                child,
                &child_prefix,
                &resolved_path,
                false,
                &overrides,
                visiting,
            )?;
            visiting.pop();
        }
        Ok(())
    }

    fn add_derived_edges(&mut self) -> Result<(), EngineError> {
        let names = self
            .nodes
            .iter()
            .map(|node| (node.name.as_str(), node.id))
            .collect::<HashMap<_, _>>();
        let mut edges = Vec::new();
        let mut edge_id = 1_i64;
        for node in &self.nodes {
            let expressions = if node.node_type == "state" {
                [node.initial_state.as_str(), node.state_transition.as_str()]
            } else {
                [node.value_expression.as_str(), ""]
            };
            let mut dependencies = HashSet::new();
            for source in expressions {
                if source.trim().is_empty() {
                    continue;
                }
                let expression =
                    expression::parse(source).map_err(|message| EngineError::ExpressionSyntax {
                        node: node.name.clone(),
                        message,
                    })?;
                for reference in expression.references() {
                    if let Some(&from) = names.get(reference.as_str()) {
                        dependencies.insert(from);
                    }
                }
            }
            let mut dependencies = dependencies.into_iter().collect::<Vec<_>>();
            dependencies.sort_unstable();
            for from in dependencies {
                if from == node.id {
                    continue;
                }
                edges.push(crate::document::EdgeDocument {
                    id: edge_id,
                    from,
                    to: node.id,
                });
                edge_id += 1;
            }
        }
        // Reuse the document field only while constructing the final document.
        self.generated_edges = Some(edges);
        Ok(())
    }

    fn edges(&mut self) -> Vec<crate::document::EdgeDocument> {
        self.generated_edges.take().unwrap_or_default()
    }
}

fn resolve_submodel_path(parent_path: &str, child_path: &str) -> String {
    let mut parts = parent_path
        .rsplit_once('/')
        .map(|(directory, _)| {
            directory
                .split('/')
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let normalized_child_path = child_path.replace('\\', "/");
    for part in normalized_child_path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

fn rewrite_expression(source: &str, replacements: &HashMap<String, String>) -> String {
    let bytes = source.as_bytes();
    let mut output = String::with_capacity(source.len());
    let mut index = 0;
    let mut delimiters = Vec::new();
    let mut previous = None;
    while index < bytes.len() {
        let character = bytes[index] as char;
        if character == '"' {
            let start = index;
            index += 1;
            while index < bytes.len() {
                if bytes[index] == b'\\' && index + 1 < bytes.len() {
                    index += 2;
                    continue;
                }
                if bytes[index] == b'"' {
                    index += 1;
                    break;
                }
                index += 1;
            }
            output.push_str(&source[start..index]);
            previous = Some('"');
            continue;
        }
        if character.is_ascii_alphabetic() || character == '_' || character == '$' {
            let start = index;
            index += 1;
            while index < bytes.len() {
                let item = bytes[index] as char;
                if item.is_ascii_alphanumeric() || matches!(item, '_' | '$' | '.') {
                    index += 1;
                } else {
                    break;
                }
            }
            let token = &source[start..index];
            let next = source[index..].chars().find(|ch| !ch.is_whitespace());
            let is_key = delimiters.last() == Some(&'{')
                && matches!(previous, Some('{') | Some(','))
                && next == Some(':');
            if is_key {
                output.push_str(token);
            } else if let Some(replacement) = replacements.get(token) {
                output.push_str(replacement);
            } else if let Some((position, replacement)) =
                token.match_indices('.').rev().find_map(|(position, _)| {
                    replacements
                        .get(&token[..position])
                        .map(|value| (position, value))
                })
            {
                output.push_str(replacement);
                output.push_str(&token[position..]);
            } else {
                output.push_str(token);
            }
            previous = Some('a');
        } else {
            output.push(character);
            match character {
                '{' | '[' | '(' => delimiters.push(character),
                '}' | ']' | ')' => {
                    delimiters.pop();
                }
                _ => {}
            }
            if !character.is_ascii_whitespace() {
                previous = Some(character);
            }
            index += 1;
        }
    }
    output
}

impl CompiledModel {
    pub fn compile(document: ModelDocument) -> Result<Self, EngineError> {
        if document.version != 1 {
            return Err(EngineError::UnsupportedModelVersion(document.version));
        }
        if document.nodes.is_empty() {
            return Err(EngineError::EmptyModel);
        }

        let mut id_to_index = HashMap::new();
        let mut name_to_index = HashMap::new();
        for (index, node) in document.nodes.iter().enumerate() {
            if id_to_index.insert(node.id, index).is_some() {
                return Err(EngineError::DuplicateNodeId(node.id));
            }
            if name_to_index.insert(node.name.clone(), index).is_some() {
                return Err(EngineError::DuplicateNodeName(node.name.clone()));
            }
            if !is_valid_node_name(&node.name) {
                return Err(EngineError::InvalidNodeName(node.name.clone()));
            }
        }

        let local_functions = compile_local_functions(&document.local_functions, &name_to_index)?;
        let global_parameter_names = document
            .nodes
            .iter()
            .filter(|node| node.node_type == "parameter" && node.global)
            .map(|node| node.name.as_str())
            .collect::<HashSet<_>>();

        let mut incoming = vec![Vec::new(); document.nodes.len()];
        for edge in &document.edges {
            let Some(&from_index) = id_to_index.get(&edge.from) else {
                return Err(EngineError::UnknownEdgeEndpoint {
                    edge_id: edge.id,
                    node_id: edge.from,
                });
            };
            let Some(&to_index) = id_to_index.get(&edge.to) else {
                return Err(EngineError::UnknownEdgeEndpoint {
                    edge_id: edge.id,
                    node_id: edge.to,
                });
            };
            incoming[to_index].push(from_index);
        }

        // An input parameter bound by a parent model is evaluated as an
        // algebraic node after flattening. Parameters depending on it must be
        // evaluated dynamically as well; otherwise a legitimate parameter
        // chain inside a submodel would be rejected as an incoming edge to a
        // parameter. Keep the original restriction for every other edge.
        let mut dynamic_parameters = document
            .nodes
            .iter()
            .enumerate()
            .filter_map(|(index, node)| node.dynamic_parameter.then_some(index))
            .collect::<HashSet<_>>();
        loop {
            let mut changed = false;
            for (index, node) in document.nodes.iter().enumerate() {
                if node.node_type == "parameter"
                    && !dynamic_parameters.contains(&index)
                    && incoming[index]
                        .iter()
                        .any(|predecessor| dynamic_parameters.contains(predecessor))
                {
                    dynamic_parameters.insert(index);
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }

        let definitions = unit::parse_definitions(&document.unit_definitions);
        let time_unit = unit::parse(&document.execution.time_unit, &definitions)
            .map_err(EngineError::InvalidUnit)?;
        let units = document
            .nodes
            .iter()
            .map(|node| unit::parse(&node.unit, &definitions).map(|unit| (node.name.clone(), unit)))
            .collect::<Result<HashMap<_, _>, _>>()
            .map_err(EngineError::InvalidUnit)?;
        let mut nodes = Vec::with_capacity(document.nodes.len());
        for (index, node) in document.nodes.iter().enumerate() {
            let predecessor_names = incoming[index]
                .iter()
                .map(|predecessor| document.nodes[*predecessor].name.as_str())
                .collect::<HashSet<_>>();

            let compiled = match node.node_type.as_str() {
                "parameter" => {
                    if !dynamic_parameters.contains(&index)
                        && incoming[index].iter().any(|predecessor| {
                            document.nodes[*predecessor].node_type != "parameter"
                        })
                    {
                        return Err(EngineError::IncomingEdgeToParameter(node.name.clone()));
                    }
                    let expression = parse_required_expression(
                        &node.name,
                        &node.value_expression,
                        EngineError::EmptyExpression,
                    )?;
                    reject_transition_only_features(&node.name, &expression)?;
                    let dependencies = validate_references(
                        &node.name,
                        &expression,
                        &name_to_index,
                        &predecessor_names,
                        &global_parameter_names,
                        false,
                    )?;
                    CompiledNode {
                        id: node.id,
                        name: node.name.clone(),
                        visible: !node.hidden,
                        unit: units[&node.name].clone(),
                        unit_declared: !node.unit.trim().is_empty(),
                        kind: if dynamic_parameters.contains(&index) {
                            NodeKind::Algebraic
                        } else {
                            NodeKind::Parameter
                        },
                        expression,
                        integral_derivative: None,
                        initial_expression: None,
                        initial_dependencies: dependencies,
                        predecessors: incoming[index].clone(),
                    }
                }
                "algebraic" => {
                    let expression = parse_required_expression(
                        &node.name,
                        &node.value_expression,
                        EngineError::EmptyExpression,
                    )?;
                    reject_transition_only_features(&node.name, &expression)?;
                    let dependencies = validate_references(
                        &node.name,
                        &expression,
                        &name_to_index,
                        &predecessor_names,
                        &global_parameter_names,
                        false,
                    )?;
                    CompiledNode {
                        id: node.id,
                        name: node.name.clone(),
                        visible: !node.hidden,
                        unit: units[&node.name].clone(),
                        unit_declared: !node.unit.trim().is_empty(),
                        kind: NodeKind::Algebraic,
                        expression,
                        integral_derivative: None,
                        initial_expression: None,
                        initial_dependencies: dependencies,
                        predecessors: incoming[index].clone(),
                    }
                }
                "state" => {
                    let initial_expression = parse_required_expression(
                        &node.name,
                        &node.initial_state,
                        EngineError::EmptyInitialState,
                    )?;
                    reject_transition_only_features(&node.name, &initial_expression)?;
                    let initial_dependencies = validate_references(
                        &node.name,
                        &initial_expression,
                        &name_to_index,
                        &predecessor_names,
                        &global_parameter_names,
                        false,
                    )?;

                    let transition_expression = parse_required_expression(
                        &node.name,
                        &node.state_transition,
                        EngineError::EmptyStateTransition,
                    )?;
                    validate_references(
                        &node.name,
                        &transition_expression,
                        &name_to_index,
                        &predecessor_names,
                        &global_parameter_names,
                        true,
                    )?;
                    let integral_derivative =
                        transition_expression.pure_integral_argument().cloned();
                    CompiledNode {
                        id: node.id,
                        name: node.name.clone(),
                        visible: !node.hidden,
                        unit: units[&node.name].clone(),
                        unit_declared: !node.unit.trim().is_empty(),
                        kind: NodeKind::State,
                        expression: transition_expression,
                        integral_derivative,
                        initial_expression: Some(initial_expression),
                        initial_dependencies,
                        predecessors: incoming[index].clone(),
                    }
                }
                other => {
                    return Err(EngineError::UnsupportedNodeType {
                        node: node.name.clone(),
                        node_type: other.to_string(),
                    })
                }
            };
            nodes.push(compiled);
        }

        let execution = ExecutionConfig::from(&document.execution);
        let state_indices = nodes
            .iter()
            .enumerate()
            .filter_map(|(index, node)| (node.kind == NodeKind::State).then_some(index))
            .collect::<Vec<_>>();
        if !state_indices.is_empty() {
            validate_time_config(execution)?;
            if execution.integrator == Integrator::Rk4 {
                for index in &state_indices {
                    let node = &nodes[*index];
                    if node.expression.integral_count() > 1
                        || (node.expression.uses_integral() && node.integral_derivative.is_none())
                    {
                        return Err(EngineError::UnsupportedRk4Transition(node.name.clone()));
                    }
                }
            }
        }
        let rk4_state_indices = if execution.integrator == Integrator::Rk4 {
            state_indices
                .iter()
                .copied()
                .filter(|index| nodes[*index].integral_derivative.is_some())
                .collect()
        } else {
            Vec::new()
        };

        let evaluation_order = build_evaluation_order(&nodes)?;
        let initialization_order = build_initialization_order(&nodes)?;
        let mut units = units;
        // An omitted unit inherits the dimensional result of the expression.
        // Resolve in the same order used during evaluation so downstream nodes
        // can use inferred units for numeric conversion as well.
        for index in initialization_order.iter().chain(evaluation_order.iter()) {
            let node = &mut nodes[*index];
            if node.unit_declared {
                continue;
            }
            let expression = node.initial_expression.as_ref().unwrap_or(&node.expression);
            let inferred = expression.unit(&units, &time_unit);
            node.unit = inferred.clone();
            units.insert(node.name.clone(), inferred);
        }
        if execution.check_units && execution.strict_definitions {
            for node in &nodes {
                let mut scoped_units = units.clone();
                if node.kind == NodeKind::State {
                    scoped_units.insert("this".to_string(), node.unit.clone());
                }
                let expression = node.initial_expression.as_ref().unwrap_or(&node.expression);
                expression
                    .validate_units(&scoped_units, &time_unit)
                    .map_err(|message| EngineError::UnitMismatch {
                        node: node.name.clone(),
                        message,
                    })?;
                if node.kind == NodeKind::State {
                    node.expression
                        .validate_units(&scoped_units, &time_unit)
                        .map_err(|message| EngineError::UnitMismatch {
                            node: node.name.clone(),
                            message,
                        })?;
                }
                if node.unit_declared {
                    let inferred = expression.unit(&scoped_units, &time_unit);
                    if !inferred.is_dimensionless() && !inferred.compatible_with(&node.unit) {
                        return Err(EngineError::UnitMismatch {
                            node: node.name.clone(),
                            message: "declared unit is incompatible with the expression"
                                .to_string(),
                        });
                    }
                }
            }
        }
        Ok(Self {
            nodes,
            local_functions,
            evaluation_order,
            initialization_order,
            state_indices,
            rk4_state_indices,
            execution,
            units,
            time_unit,
            read_data_cache: document.read_data_cache,
        })
    }

    pub fn node_count(&self) -> usize {
        self.nodes.iter().filter(|node| node.visible).count()
    }

    pub fn has_state_nodes(&self) -> bool {
        !self.state_indices.is_empty()
    }

    pub fn execution(&self) -> ExecutionConfig {
        self.execution
    }

    /// Returns the order used for parameters and instantaneous algebraic nodes.
    pub fn evaluation_order(&self) -> impl Iterator<Item = &str> {
        self.evaluation_order
            .iter()
            .map(|index| self.nodes[*index].name.as_str())
    }

    /// Evaluates the model at its initial time.
    pub fn evaluate(&self) -> Result<Evaluation, EngineError> {
        let random = RandomGenerator::new(self.execution.random_seed);
        let initialized = self.initialize_values(&random)?;
        self.evaluate_snapshot(
            &initialized.states,
            &initialized.parameters,
            self.execution.t0,
            &random,
        )
        .map(|(evaluation, _)| evaluation)
    }

    /// Runs the model from `t0` to `t1`, including both reachable endpoints.
    pub fn simulate(&self) -> Result<Simulation, EngineError> {
        validate_time_config(self.execution)?;

        let times = simulation_times(self.execution)?;
        let random = RandomGenerator::new(self.execution.random_seed);
        let initialized = self.initialize_values(&random)?;
        let mut state_values = initialized.states;
        let mut snapshots = Vec::with_capacity(times.len());
        for time in times {
            let (evaluation, next_state_values) =
                self.evaluate_snapshot(&state_values, &initialized.parameters, time, &random)?;
            snapshots.push(SimulationSnapshot { time, evaluation });
            state_values = next_state_values;
        }
        Ok(Simulation { snapshots })
    }

    fn initialize_values(
        &self,
        random: &RandomGenerator,
    ) -> Result<InitializedValues, EngineError> {
        let mut computed = HashMap::with_capacity(self.nodes.len());
        let mut state_values = vec![None; self.nodes.len()];
        let mut parameter_values = vec![None; self.nodes.len()];

        for index in &self.initialization_order {
            let node = &self.nodes[*index];
            let expression = node.initial_expression.as_ref().unwrap_or(&node.expression);
            let value = self.evaluate_expression(
                node,
                expression,
                &computed,
                self.execution.t0,
                ExpressionMode::Regular,
                random,
                None,
            )?;
            computed.insert(node.name.clone(), value.clone());
            match node.kind {
                NodeKind::Parameter => parameter_values[*index] = Some(value),
                NodeKind::State => state_values[*index] = Some(value),
                NodeKind::Algebraic => {}
            }
        }
        Ok(InitializedValues {
            states: state_values,
            parameters: parameter_values,
        })
    }

    fn evaluate_snapshot(
        &self,
        state_values: &[Option<Value>],
        parameter_values: &[Option<Value>],
        time: f64,
        random: &RandomGenerator,
    ) -> Result<(Evaluation, Vec<Option<Value>>), EngineError> {
        let (computed, values_by_index) =
            self.evaluate_current_values(state_values, parameter_values, time, random)?;
        let next_state_values = match self.execution.integrator {
            Integrator::Euler => {
                self.evaluate_euler_transitions(state_values, &computed, time, random)?
            }
            Integrator::Rk4 => self.evaluate_rk4_transitions(
                state_values,
                parameter_values,
                &computed,
                time,
                random,
            )?,
        };

        let values = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(_, node)| node.visible)
            .map(|(index, node)| NodeValue {
                id: node.id,
                name: node.name.clone(),
                value: values_by_index[index]
                    .as_ref()
                    .cloned()
                    .expect("every compiled node must have a value in a snapshot"),
            })
            .collect();
        Ok((Evaluation { values }, next_state_values))
    }

    fn evaluate_current_values(
        &self,
        state_values: &[Option<Value>],
        parameter_values: &[Option<Value>],
        time: f64,
        random: &RandomGenerator,
    ) -> Result<EvaluatedValues, EngineError> {
        let mut computed = HashMap::with_capacity(self.nodes.len());
        let mut values_by_index = vec![None; self.nodes.len()];

        for index in &self.state_indices {
            let node = &self.nodes[*index];
            let value = state_values[*index]
                .as_ref()
                .cloned()
                .expect("initialized simulations must contain every state value");
            computed.insert(node.name.clone(), value.clone());
            values_by_index[*index] = Some(value);
        }

        for index in &self.evaluation_order {
            let node = &self.nodes[*index];
            let value = if node.kind == NodeKind::Parameter {
                parameter_values[*index]
                    .as_ref()
                    .cloned()
                    .expect("initialized models must contain every parameter value")
            } else {
                self.evaluate_expression(
                    node,
                    &node.expression,
                    &computed,
                    time,
                    ExpressionMode::Regular,
                    random,
                    None,
                )?
            };
            computed.insert(node.name.clone(), value.clone());
            values_by_index[*index] = Some(value);
        }

        Ok((computed, values_by_index))
    }

    fn evaluate_euler_transitions(
        &self,
        state_values: &[Option<Value>],
        computed: &HashMap<String, Value>,
        time: f64,
        random: &RandomGenerator,
    ) -> Result<Vec<Option<Value>>, EngineError> {
        let mut next_state_values = state_values.to_vec();
        for index in &self.state_indices {
            let node = &self.nodes[*index];
            let current = state_values[*index]
                .as_ref()
                .expect("initialized simulations must contain every state value");
            let next = self.evaluate_expression(
                node,
                &node.expression,
                computed,
                time,
                ExpressionMode::State {
                    value: current,
                    allow_integral: true,
                },
                random,
                None,
            )?;
            next_state_values[*index] = Some(next);
        }
        Ok(next_state_values)
    }

    fn evaluate_rk4_transitions(
        &self,
        state_values: &[Option<Value>],
        parameter_values: &[Option<Value>],
        computed: &HashMap<String, Value>,
        time: f64,
        random: &RandomGenerator,
    ) -> Result<Vec<Option<Value>>, EngineError> {
        let mut next_state_values = state_values.to_vec();
        for index in &self.state_indices {
            let node = &self.nodes[*index];
            if node.integral_derivative.is_some() {
                continue;
            }
            let current = state_values[*index]
                .as_ref()
                .expect("initialized simulations must contain every state value");
            next_state_values[*index] = Some(self.evaluate_expression(
                node,
                &node.expression,
                computed,
                time,
                ExpressionMode::State {
                    value: current,
                    allow_integral: false,
                },
                random,
                None,
            )?);
        }
        if self.rk4_state_indices.is_empty() {
            return Ok(next_state_values);
        }

        let k1 = self.evaluate_rk4_derivatives(state_values, computed, time, random)?;
        let stage2 = self.rk4_stage_values(
            state_values,
            &k1,
            self.execution.dt / 2.0,
            state_values,
            computed,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let (computed2, _) = self.evaluate_current_values(
            &stage2,
            parameter_values,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let k2 = self.evaluate_rk4_derivatives(
            &stage2,
            &computed2,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let stage3 = self.rk4_stage_values(
            state_values,
            &k2,
            self.execution.dt / 2.0,
            &stage2,
            &computed2,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let (computed3, _) = self.evaluate_current_values(
            &stage3,
            parameter_values,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let k3 = self.evaluate_rk4_derivatives(
            &stage3,
            &computed3,
            time + self.execution.dt / 2.0,
            random,
        )?;
        let stage4 = self.rk4_stage_values(
            state_values,
            &k3,
            self.execution.dt,
            &stage3,
            &computed3,
            time + self.execution.dt,
            random,
        )?;
        let k4 = self.evaluate_rk4_derivatives_at_state(
            &stage4,
            parameter_values,
            time + self.execution.dt,
            random,
        )?;

        for index in &self.rk4_state_indices {
            let node = &self.nodes[*index];
            let current = state_values[*index]
                .as_ref()
                .expect("initialized simulations must contain every state value");
            let next = current
                .rk4_integrate(
                    k1[*index].as_ref().expect("RK4 k1 must be available"),
                    k2[*index].as_ref().expect("RK4 k2 must be available"),
                    k3[*index].as_ref().expect("RK4 k3 must be available"),
                    k4[*index].as_ref().expect("RK4 k4 must be available"),
                    self.execution.dt,
                )
                .map_err(|message| EngineError::Evaluation {
                    node: node.name.clone(),
                    message,
                })?;
            if !next.is_finite() {
                return Err(EngineError::NonFiniteValue(node.name.clone()));
            }
            let next = self.evaluate_expression(
                node,
                &node.expression,
                computed,
                time,
                ExpressionMode::State {
                    value: current,
                    allow_integral: true,
                },
                random,
                Some(&next),
            )?;
            next_state_values[*index] = Some(next);
        }
        Ok(next_state_values)
    }

    fn evaluate_rk4_derivatives_at_state(
        &self,
        state_values: &[Option<Value>],
        parameter_values: &[Option<Value>],
        time: f64,
        random: &RandomGenerator,
    ) -> Result<Vec<Option<Value>>, EngineError> {
        let (computed, _) =
            self.evaluate_current_values(state_values, parameter_values, time, random)?;
        self.evaluate_rk4_derivatives(state_values, &computed, time, random)
    }

    fn evaluate_rk4_derivatives(
        &self,
        state_values: &[Option<Value>],
        computed: &HashMap<String, Value>,
        time: f64,
        random: &RandomGenerator,
    ) -> Result<Vec<Option<Value>>, EngineError> {
        let mut derivatives = vec![None; self.nodes.len()];
        for index in &self.rk4_state_indices {
            let node = &self.nodes[*index];
            let current = state_values[*index]
                .as_ref()
                .expect("initialized simulations must contain every state value");
            let derivative = self.evaluate_expression(
                node,
                node.integral_derivative
                    .as_ref()
                    .expect("RK4 states must contain a derivative"),
                computed,
                time,
                ExpressionMode::State {
                    value: current,
                    allow_integral: false,
                },
                random,
                None,
            )?;
            derivatives[*index] = Some(derivative);
        }
        Ok(derivatives)
    }

    #[allow(clippy::too_many_arguments)]
    fn rk4_stage_values(
        &self,
        current_values: &[Option<Value>],
        derivatives: &[Option<Value>],
        factor: f64,
        previous_values: &[Option<Value>],
        previous_computed: &HashMap<String, Value>,
        time: f64,
        random: &RandomGenerator,
    ) -> Result<Vec<Option<Value>>, EngineError> {
        let mut stage_values = current_values.to_vec();
        for index in &self.rk4_state_indices {
            let node = &self.nodes[*index];
            let current = current_values[*index]
                .as_ref()
                .expect("initialized simulations must contain every state value");
            let derivative = derivatives[*index]
                .as_ref()
                .expect("every RK4 stage must contain every derivative");
            let stage = current
                .euler_integrate(derivative, factor)
                .map_err(|message| EngineError::Evaluation {
                    node: node.name.clone(),
                    message,
                })?;
            if !stage.is_finite() {
                return Err(EngineError::NonFiniteValue(node.name.clone()));
            }
            let stage = if matches!(node.expression, Expression::Integral(_)) {
                stage
            } else {
                let previous = previous_values[*index]
                    .as_ref()
                    .expect("RK4 state must exist");
                self.evaluate_expression(
                    node,
                    &node.expression,
                    previous_computed,
                    time,
                    ExpressionMode::State {
                        value: previous,
                        allow_integral: true,
                    },
                    random,
                    Some(&stage),
                )?
            };
            stage_values[*index] = Some(stage);
        }
        Ok(stage_values)
    }

    #[allow(clippy::too_many_arguments)]
    fn evaluate_expression(
        &self,
        node: &CompiledNode,
        expression: &Expression,
        computed: &HashMap<String, Value>,
        time: f64,
        mode: ExpressionMode<'_>,
        random: &RandomGenerator,
        integral_override: Option<&Value>,
    ) -> Result<Value, EngineError> {
        let (self_value, allow_integral) = match mode {
            ExpressionMode::Regular => (None, false),
            ExpressionMode::State {
                value,
                allow_integral,
            } => (Some(value), allow_integral),
        };
        let state_transition = self_value.is_some();
        let mut scoped_units = self.units.clone();
        if matches!(mode, ExpressionMode::State { .. }) {
            scoped_units.insert("this".to_string(), node.unit.clone());
        }
        let local_values = integral_override
            .map(|value| HashMap::from([("__stgraphx_integral".to_string(), value.clone())]));
        let value = expression
            .evaluate(&EvaluationContext {
                values: computed,
                time,
                t0: self.execution.t0,
                t1: self.execution.t1,
                dt: self.execution.dt,
                self_value,
                allow_integral,
                local_values: local_values.as_ref(),
                local_functions: &self.local_functions,
                local_function_stack: &[],
                random: Some(random),
                units: &scoped_units,
                time_unit: &self.time_unit,
                check_units: self.execution.check_units && self.execution.strict_definitions,
                read_data_cache: &self.read_data_cache,
            })
            .map_err(|message| EngineError::Evaluation {
                node: node.name.clone(),
                message,
            })?;
        let expression_unit = expression.unit(&scoped_units, &self.time_unit);
        // A numeric literal establishes the declared unit of its node. It is
        // not a dimensionless quantity to be converted before assignment.
        if expression_unit.is_dimensionless() && !node.unit.is_dimensionless() {
            return Ok(value);
        }
        if !expression_unit.compatible_with(&node.unit) {
            if !(self.execution.check_units && self.execution.strict_definitions) {
                return Ok(value);
            }
            return Err(EngineError::Evaluation {
                node: node.name.clone(),
                message: "expression has an incompatible unit".to_string(),
            });
        }
        let value = value.scale(expression_unit.scale / node.unit.scale);
        if state_transition && value.is_null() {
            return Err(EngineError::Evaluation {
                node: node.name.clone(),
                message: "state values must be numeric".to_string(),
            });
        }
        if !value.is_finite() {
            return Err(EngineError::NonFiniteValue(node.name.clone()));
        }
        Ok(value)
    }
}

fn compile_local_functions(
    documents: &[LocalFunctionDocument],
    node_names: &HashMap<String, usize>,
) -> Result<HashMap<String, LocalFunction>, EngineError> {
    let mut names = HashSet::new();
    let mut order = Vec::with_capacity(documents.len());
    for document in documents {
        if !is_valid_node_name(&document.name)
            || is_reserved_local_name(&document.name)
            || functions::is_supported(&document.name)
        {
            return Err(EngineError::InvalidLocalFunction {
                name: document.name.clone(),
                message: "the name is invalid or reserved".to_string(),
            });
        }
        if !names.insert(document.name.clone()) {
            return Err(EngineError::DuplicateLocalFunctionName(
                document.name.clone(),
            ));
        }
        if node_names.contains_key(&document.name) {
            return Err(EngineError::LocalFunctionNodeConflict(
                document.name.clone(),
            ));
        }
        order.push(document.name.clone());
    }

    let mut compiled = HashMap::with_capacity(documents.len());
    let mut dependencies = HashMap::with_capacity(documents.len());
    for document in documents {
        let mut params = HashSet::new();
        for param in &document.params {
            if !is_valid_node_name(param)
                || is_reserved_local_name(param)
                || functions::is_supported(param)
            {
                return Err(EngineError::InvalidLocalFunction {
                    name: document.name.clone(),
                    message: format!("parameter '{param}' is invalid or reserved"),
                });
            }
            if !params.insert(param.clone()) {
                return Err(EngineError::InvalidLocalFunction {
                    name: document.name.clone(),
                    message: format!("parameter '{param}' is duplicated"),
                });
            }
        }

        let source = document.expression.trim();
        if source.is_empty() {
            return Err(EngineError::InvalidLocalFunction {
                name: document.name.clone(),
                message: "the expression is empty".to_string(),
            });
        }
        let expression =
            expression::parse(source).map_err(|message| EngineError::InvalidLocalFunction {
                name: document.name.clone(),
                message,
            })?;
        if expression.uses_integral() || expression.uses_identifier("this") {
            return Err(EngineError::InvalidLocalFunction {
                name: document.name.clone(),
                message: "'this' and 'integral' are unavailable in local functions".to_string(),
            });
        }
        for reference in expression.references() {
            if !params.contains(&reference) && !is_execution_global(&reference) {
                return Err(EngineError::InvalidLocalFunction {
                    name: document.name.clone(),
                    message: format!("unknown reference '{reference}'"),
                });
            }
        }

        let mut local_dependencies = Vec::new();
        for call in expression.calls() {
            if names.contains(&call) {
                local_dependencies.push(call);
            } else if call != "if" && !functions::is_supported(&call) {
                return Err(EngineError::InvalidLocalFunction {
                    name: document.name.clone(),
                    message: format!("unknown function '{call}'"),
                });
            }
        }
        dependencies.insert(document.name.clone(), local_dependencies);
        compiled.insert(
            document.name.clone(),
            LocalFunction {
                params: document.params.clone(),
                expression,
            },
        );
    }

    if let Some(cycle) = local_function_cycle(&order, &dependencies) {
        return Err(EngineError::LocalFunctionCycle(cycle));
    }
    Ok(compiled)
}

fn local_function_cycle(
    order: &[String],
    dependencies: &HashMap<String, Vec<String>>,
) -> Option<Vec<String>> {
    fn visit(
        name: &str,
        dependencies: &HashMap<String, Vec<String>>,
        stack: &mut Vec<String>,
        visited: &mut HashSet<String>,
    ) -> Option<Vec<String>> {
        if let Some(start) = stack.iter().position(|active| active == name) {
            let mut cycle = stack[start..].to_vec();
            cycle.push(name.to_string());
            return Some(cycle);
        }
        if visited.contains(name) {
            return None;
        }
        stack.push(name.to_string());
        for dependency in dependencies.get(name).into_iter().flatten() {
            if let Some(cycle) = visit(dependency, dependencies, stack, visited) {
                return Some(cycle);
            }
        }
        stack.pop();
        visited.insert(name.to_string());
        None
    }

    let mut visited = HashSet::new();
    for name in order {
        if let Some(cycle) = visit(name, dependencies, &mut Vec::new(), &mut visited) {
            return Some(cycle);
        }
    }
    None
}

fn is_reserved_local_name(name: &str) -> bool {
    matches!(
        name,
        "break"
            | "case"
            | "catch"
            | "class"
            | "const"
            | "continue"
            | "debugger"
            | "default"
            | "delete"
            | "do"
            | "else"
            | "export"
            | "extends"
            | "finally"
            | "for"
            | "function"
            | "if"
            | "import"
            | "in"
            | "instanceof"
            | "let"
            | "new"
            | "return"
            | "super"
            | "switch"
            | "this"
            | "throw"
            | "try"
            | "typeof"
            | "var"
            | "void"
            | "while"
            | "with"
            | "yield"
            | "enum"
            | "await"
            | "implements"
            | "interface"
            | "package"
            | "private"
            | "protected"
            | "public"
            | "static"
            | "null"
            | "true"
            | "false"
            | "time"
            | "t0"
            | "t1"
            | "dt"
            | "and"
            | "or"
            | "not"
            | "integral"
    )
}

fn parse_required_expression(
    node: &str,
    source: &str,
    empty_error: fn(String) -> EngineError,
) -> Result<Expression, EngineError> {
    let source = source.trim();
    if source.is_empty() {
        return Err(empty_error(node.to_string()));
    }
    expression::parse(source).map_err(|message| EngineError::ExpressionSyntax {
        node: node.to_string(),
        message,
    })
}

fn reject_transition_only_features(node: &str, expression: &Expression) -> Result<(), EngineError> {
    if expression.uses_integral() {
        return Err(EngineError::IntegralOutsideStateTransition(
            node.to_string(),
        ));
    }
    if expression.uses_identifier("this") {
        return Err(EngineError::ThisOutsideStateTransition(node.to_string()));
    }
    Ok(())
}

fn validate_references(
    node: &str,
    expression: &Expression,
    name_to_index: &HashMap<String, usize>,
    predecessor_names: &HashSet<&str>,
    global_parameter_names: &HashSet<&str>,
    allow_this: bool,
) -> Result<Vec<usize>, EngineError> {
    let mut dependencies = Vec::new();
    for reference in expression.references() {
        let Some(&dependency) = name_to_index.get(&reference) else {
            if is_execution_global(&reference) || (allow_this && reference == "this") {
                continue;
            }
            return Err(EngineError::UnknownReference {
                node: node.to_string(),
                reference,
            });
        };
        if !predecessor_names.contains(reference.as_str())
            && !global_parameter_names.contains(reference.as_str())
        {
            return Err(EngineError::MissingDependencyEdge {
                node: node.to_string(),
                reference,
            });
        }
        dependencies.push(dependency);
    }
    Ok(dependencies)
}

fn is_execution_global(name: &str) -> bool {
    matches!(name, "time" | "t0" | "t1" | "dt" | "pi" | "e")
}

fn is_valid_node_name(name: &str) -> bool {
    let mut characters = name.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    (first.is_ascii_alphabetic() || first == '_')
        && characters.all(|character| character.is_ascii_alphanumeric() || character == '_')
}

fn build_evaluation_order(nodes: &[CompiledNode]) -> Result<Vec<usize>, EngineError> {
    let mut order = Vec::with_capacity(nodes.len());
    let mut resolved = HashSet::new();
    let mut parameters = nodes
        .iter()
        .enumerate()
        .filter_map(|(index, node)| (node.kind == NodeKind::Parameter).then_some(index))
        .collect::<Vec<_>>();
    while !parameters.is_empty() {
        let previous = parameters.len();
        parameters.retain(|index| {
            let ready = nodes[*index]
                .predecessors
                .iter()
                .all(|predecessor| resolved.contains(predecessor));
            if ready {
                resolved.insert(*index);
                order.push(*index);
            }
            !ready
        });
        if parameters.len() == previous {
            return Err(EngineError::DependencyCycle(
                parameters
                    .iter()
                    .map(|index| nodes[*index].name.clone())
                    .collect(),
            ));
        }
    }
    resolved.extend(
        nodes
            .iter()
            .enumerate()
            .filter_map(|(index, node)| (node.kind == NodeKind::State).then_some(index)),
    );
    let mut pending = nodes
        .iter()
        .enumerate()
        .filter_map(|(index, node)| (node.kind == NodeKind::Algebraic).then_some(index))
        .collect::<HashSet<_>>();

    while !pending.is_empty() {
        let mut progressed = false;
        for (index, node) in nodes.iter().enumerate() {
            if !pending.contains(&index) {
                continue;
            }
            if node
                .predecessors
                .iter()
                .all(|predecessor| resolved.contains(predecessor))
            {
                pending.remove(&index);
                resolved.insert(index);
                order.push(index);
                progressed = true;
            }
        }
        if !progressed {
            let cycle = nodes
                .iter()
                .enumerate()
                .filter_map(|(index, node)| pending.contains(&index).then_some(node.name.clone()))
                .collect();
            return Err(EngineError::DependencyCycle(cycle));
        }
    }
    Ok(order)
}

fn build_initialization_order(nodes: &[CompiledNode]) -> Result<Vec<usize>, EngineError> {
    let mut order = Vec::with_capacity(nodes.len());
    let mut resolved = HashSet::new();
    let mut pending = nodes
        .iter()
        .enumerate()
        .map(|(index, _)| index)
        .collect::<HashSet<_>>();

    while !pending.is_empty() {
        let mut progressed = false;
        for (index, node) in nodes.iter().enumerate() {
            if !pending.contains(&index)
                || !node
                    .initial_dependencies
                    .iter()
                    .all(|dependency| resolved.contains(dependency))
            {
                continue;
            }
            pending.remove(&index);
            resolved.insert(index);
            order.push(index);
            progressed = true;
        }
        if !progressed {
            let cycle = nodes
                .iter()
                .enumerate()
                .filter_map(|(index, node)| pending.contains(&index).then_some(node.name.clone()))
                .collect();
            return Err(EngineError::InitializationCycle(cycle));
        }
    }
    Ok(order)
}

fn validate_time_config(execution: ExecutionConfig) -> Result<(), EngineError> {
    if execution.dt == 0.0 {
        return Err(EngineError::InvalidTimeStep);
    }
    if (execution.dt > 0.0 && execution.t0 > execution.t1)
        || (execution.dt < 0.0 && execution.t0 < execution.t1)
    {
        return Err(EngineError::InvalidTimeDirection);
    }
    Ok(())
}

fn simulation_times(execution: ExecutionConfig) -> Result<Vec<f64>, EngineError> {
    let epsilon = f64::max(1e-12, execution.dt.abs() * 1e-9);
    let mut times = Vec::new();
    let mut current = execution.t0;
    for _ in 0..MAX_SIMULATION_STEPS {
        if (execution.dt > 0.0 && current > execution.t1 + epsilon)
            || (execution.dt < 0.0 && current < execution.t1 - epsilon)
        {
            break;
        }
        times.push(current);
        current += execution.dt;
    }
    if times.len() >= MAX_SIMULATION_STEPS {
        return Err(EngineError::SimulationStepLimit(MAX_SIMULATION_STEPS));
    }
    Ok(times)
}
