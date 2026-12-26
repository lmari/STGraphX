// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use std::collections::{BTreeSet, HashMap};

use crate::functions;
use crate::random::RandomGenerator;
use crate::unit::Unit;
use crate::value::{Tensor, TensorAccessor, Value};

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Expression {
    Null,
    Number(f64),
    String(String),
    Identifier(String),
    Array(Vec<Expression>),
    Record(Vec<(String, Expression)>),
    Member {
        target: Box<Expression>,
        key: String,
    },
    Integral(Box<Expression>),
    Call {
        name: String,
        arguments: Vec<Expression>,
    },
    ReadData {
        path: String,
        sheet: String,
        coordinates: Vec<Expression>,
    },
    Access {
        target: Box<Expression>,
        accessors: Vec<Accessor>,
    },
    Unary {
        operator: UnaryOperator,
        argument: Box<Expression>,
    },
    Binary {
        operator: BinaryOperator,
        left: Box<Expression>,
        right: Box<Expression>,
    },
    Pipeline {
        left: Box<Expression>,
        right: Box<Expression>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Accessor {
    Index(Box<Expression>),
    Slice {
        start: Option<Box<Expression>>,
        end: Option<Box<Expression>>,
        step: Option<Box<Expression>>,
    },
}

#[derive(Debug, Clone)]
pub(crate) struct LocalFunction {
    pub(crate) params: Vec<String>,
    pub(crate) expression: Expression,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UnaryOperator {
    Plus,
    Minus,
    Not,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BinaryOperator {
    Add,
    Subtract,
    Multiply,
    Divide,
    Remainder,
    Power,
    Less,
    Greater,
    LessOrEqual,
    GreaterOrEqual,
    Equal,
    NotEqual,
    LogicalAnd,
    LogicalOr,
}

impl Expression {
    pub(crate) fn validate_units(
        &self,
        units: &HashMap<String, Unit>,
        time_unit: &Unit,
    ) -> Result<(), String> {
        match self {
            Self::Record(entries) => entries
                .iter()
                .try_for_each(|(_, value)| value.validate_units(units, time_unit)),
            Self::Member { target, .. } => target.validate_units(units, time_unit),
            Self::Array(items)
            | Self::Call {
                arguments: items, ..
            } => {
                for item in items {
                    item.validate_units(units, time_unit)?;
                }
                if let Self::Array(items) = self {
                    validate_compatible_units(items, units, time_unit, "array elements")?;
                }
                Ok(())
            }
            Self::Integral(argument) | Self::Unary { argument, .. } => {
                argument.validate_units(units, time_unit)
            }
            Self::Access { target, accessors } => {
                target.validate_units(units, time_unit)?;
                for accessor in accessors {
                    for expression in accessor.expressions() {
                        expression.validate_units(units, time_unit)?;
                    }
                }
                Ok(())
            }
            Self::Binary {
                operator,
                left,
                right,
            } => {
                left.validate_units(units, time_unit)?;
                right.validate_units(units, time_unit)?;
                if matches!(
                    operator,
                    BinaryOperator::Add
                        | BinaryOperator::Subtract
                        | BinaryOperator::Less
                        | BinaryOperator::Greater
                        | BinaryOperator::LessOrEqual
                        | BinaryOperator::GreaterOrEqual
                        | BinaryOperator::Equal
                        | BinaryOperator::NotEqual
                ) {
                    let left_unit = left.unit(units, time_unit);
                    let right_unit = right.unit(units, time_unit);
                    if !left_unit.compatible_with(&right_unit)
                        && !left_unit.is_dimensionless()
                        && !right_unit.is_dimensionless()
                    {
                        return Err("incompatible units".to_string());
                    }
                }
                Ok(())
            }
            Self::Pipeline { left, right } => {
                left.validate_units(units, time_unit)?;
                right.validate_units(units, time_unit)
            }
            Self::ReadData { coordinates, .. } => coordinates
                .iter()
                .try_for_each(|item| item.validate_units(units, time_unit)),
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => Ok(()),
        }
    }

    pub(crate) fn unit(&self, units: &HashMap<String, Unit>, time_unit: &Unit) -> Unit {
        match self {
            Self::Record(_) | Self::Member { .. } => Unit::dimensionless(),
            Self::Null | Self::Number(_) | Self::String(_) => Unit::dimensionless(),
            Self::Identifier(name) => match name.as_str() {
                "time" | "t0" | "t1" | "dt" => time_unit.clone(),
                _ => units.get(name).cloned().unwrap_or_else(Unit::dimensionless),
            },
            Self::Array(items) => items
                .iter()
                .map(|item| item.unit(units, time_unit))
                .find(|unit| !unit.is_dimensionless())
                .unwrap_or_else(Unit::dimensionless),
            Self::Integral(argument) => units.get("this").cloned().unwrap_or_else(|| {
                argument
                    .unit(units, time_unit)
                    .multiply(time_unit)
                    .coherent()
            }),
            Self::Access { target, .. }
            | Self::Unary {
                argument: target, ..
            } => target.unit(units, time_unit),
            Self::Call { name, arguments } => {
                if name == "if" {
                    return conditional_unit(arguments, units, time_unit);
                }
                if matches!(name.as_str(), "piecewise" | "spline") {
                    return arguments
                        .get(1)
                        .map(|argument| argument.unit(units, time_unit))
                        .unwrap_or_else(Unit::dimensionless);
                }
                let first = arguments
                    .first()
                    .map(|item| item.unit(units, time_unit))
                    .unwrap_or_else(Unit::dimensionless);
                match name.as_str() {
                    "sqrt" => first.sqrt().unwrap_or_else(Unit::dimensionless).coherent(),
                    "abs" | "ceil" | "floor" | "round" | "trunc" | "pos" | "sum" | "average"
                    | "mean" | "median" | "mode" | "stdev" | "min" | "max" | "first" | "last"
                    | "integral" | "row" | "col" | "setRow" | "setCol" | "appendRow"
                    | "removeRow" | "removeAt" | "resize" | "sort" | "choice" | "shuffle" => first,
                    "set" | "union" | "intersection" => first,
                    _ => Unit::dimensionless(),
                }
            }
            Self::ReadData { .. } => Unit::dimensionless(),
            Self::Binary {
                operator,
                left,
                right,
            } => {
                let exponent = right.as_scalar_exponent();
                let left = left.unit(units, time_unit);
                let right = right.unit(units, time_unit);
                match operator {
                    BinaryOperator::Add | BinaryOperator::Subtract => {
                        if left.is_dimensionless() {
                            right
                        } else {
                            left
                        }
                    }
                    BinaryOperator::Multiply => left.multiply(&right).coherent(),
                    BinaryOperator::Divide => left.divide(&right).coherent(),
                    BinaryOperator::Power => exponent
                        .map(|exponent| left.pow(exponent).coherent())
                        .unwrap_or_else(Unit::dimensionless),
                    _ => Unit::dimensionless(),
                }
            }
            Self::Pipeline { right, .. } => right.unit(units, time_unit),
        }
    }

    fn as_scalar_exponent(&self) -> Option<i32> {
        match self {
            Self::Number(value) if value.is_finite() && value.fract() == 0.0 => Some(*value as i32),
            _ => None,
        }
    }
    pub(crate) fn references(&self) -> BTreeSet<String> {
        let mut references = BTreeSet::new();
        self.collect_references(&mut references);
        references
    }

    fn collect_references(&self, references: &mut BTreeSet<String>) {
        match self {
            Self::Record(entries) => entries
                .iter()
                .for_each(|(_, value)| value.collect_references(references)),
            Self::Member { target, .. } => target.collect_references(references),
            Self::Null | Self::Number(_) | Self::String(_) => {}
            Self::Identifier(name) => {
                references.insert(name.clone());
            }
            Self::Array(elements) => {
                for element in elements {
                    element.collect_references(references);
                }
            }
            Self::Integral(argument) => argument.collect_references(references),
            Self::Call { name, arguments } if name == "array" && arguments.len() >= 2 => {
                for argument in &arguments[..arguments.len() - 1] {
                    argument.collect_references(references);
                }
                let mut body_references = BTreeSet::new();
                arguments[arguments.len() - 1].collect_references(&mut body_references);
                for index in 0..arguments.len() - 1 {
                    body_references.remove(&format!("${index}"));
                    body_references.remove(&format!("$i{index}"));
                }
                references.extend(body_references);
            }
            Self::ReadData { coordinates, .. } => {
                for coordinate in coordinates {
                    coordinate.collect_references(references);
                }
            }
            Self::Call { name, arguments }
                if matches!(name.as_str(), "map" | "filter") && arguments.len() >= 2 =>
            {
                arguments[1].collect_references(references);
                // The optional third `filter` argument is a literal mode
                // (`"elements"`, `"rows"`, or `"cols"`), represented by
                // an Identifier in the compact expression AST.  It must not
                // become a dependency of the model.
                if name != "filter" {
                    for argument in &arguments[2..] {
                        argument.collect_references(references);
                    }
                }
                collect_iteration_body_references(&arguments[0], references);
            }
            Self::Call { name, arguments } if name == "grid" && arguments.len() >= 2 => {
                arguments[0].collect_references(references);
                arguments[1].collect_references(references);
                let mut index = 2;
                if let Some(argument) = arguments.get(index) {
                    if matches!(argument, Self::String(_)) {
                        index += 1;
                    } else {
                        argument.collect_references(references);
                        index += 1;
                        if matches!(arguments.get(index), Some(Self::String(_))) {
                            index += 1;
                        }
                    }
                }
                if let Some(argument) = arguments.get(index) {
                    argument.collect_references(references);
                }
            }
            Self::Call { name, arguments } if name == "reduce" && arguments.len() >= 2 => {
                for argument in &arguments[1..] {
                    argument.collect_references(references);
                }
            }
            Self::Call { name, arguments }
                if (name == "count" && arguments.len() >= 2)
                    || (name == "indicesWhere" && arguments.len() == 2) =>
            {
                for argument in &arguments[1..] {
                    argument.collect_references(references);
                }
                collect_iteration_body_references(&arguments[0], references);
            }
            Self::Call { arguments, .. } => {
                for argument in arguments {
                    argument.collect_references(references);
                }
            }
            Self::Access { target, accessors } => {
                target.collect_references(references);
                for accessor in accessors {
                    accessor.collect_references(references);
                }
            }
            Self::Unary { argument, .. } => argument.collect_references(references),
            Self::Binary { left, right, .. } => {
                left.collect_references(references);
                right.collect_references(references);
            }
            Self::Pipeline { left, right } => {
                left.collect_references(references);
                let mut right_references = BTreeSet::new();
                right.collect_references(&mut right_references);
                right_references.remove("_");
                references.extend(right_references);
            }
        }
    }

    pub(crate) fn calls(&self) -> BTreeSet<String> {
        let mut calls = BTreeSet::new();
        self.collect_calls(&mut calls);
        calls
    }

    fn collect_calls(&self, calls: &mut BTreeSet<String>) {
        match self {
            Self::Record(entries) => entries
                .iter()
                .for_each(|(_, value)| value.collect_calls(calls)),
            Self::Member { target, .. } => target.collect_calls(calls),
            Self::Call { name, arguments } => {
                calls.insert(name.clone());
                if name == "reduce" {
                    if let Some(Self::Identifier(reducer)) = arguments.first() {
                        calls.insert(reducer.clone());
                    }
                }
                for argument in arguments {
                    argument.collect_calls(calls);
                }
            }
            Self::ReadData { coordinates, .. } => coordinates
                .iter()
                .for_each(|item| item.collect_calls(calls)),
            Self::Array(elements) => {
                for element in elements {
                    element.collect_calls(calls);
                }
            }
            Self::Integral(argument) | Self::Unary { argument, .. } => {
                argument.collect_calls(calls)
            }
            Self::Access { target, accessors } => {
                target.collect_calls(calls);
                for accessor in accessors {
                    accessor.collect_calls(calls);
                }
            }
            Self::Binary { left, right, .. } => {
                left.collect_calls(calls);
                right.collect_calls(calls);
            }
            Self::Pipeline { left, right } => {
                left.collect_calls(calls);
                right.collect_calls(calls);
            }
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => {}
        }
    }

    pub(crate) fn uses_integral(&self) -> bool {
        match self {
            Self::Record(entries) => entries.iter().any(|(_, value)| value.uses_integral()),
            Self::Member { target, .. } => target.uses_integral(),
            Self::Integral(_) => true,
            Self::Array(elements) => elements.iter().any(Self::uses_integral),
            Self::Call { arguments, .. } => arguments.iter().any(Self::uses_integral),
            Self::ReadData { coordinates, .. } => coordinates.iter().any(Self::uses_integral),
            Self::Access { target, accessors } => {
                target.uses_integral() || accessors.iter().any(Accessor::uses_integral)
            }
            Self::Unary { argument, .. } => argument.uses_integral(),
            Self::Binary { left, right, .. } => left.uses_integral() || right.uses_integral(),
            Self::Pipeline { left, right } => left.uses_integral() || right.uses_integral(),
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => false,
        }
    }

    pub(crate) fn pure_integral_argument(&self) -> Option<&Expression> {
        match self {
            Self::Record(entries) => entries
                .iter()
                .find_map(|(_, value)| value.pure_integral_argument()),
            Self::Member { target, .. } => target.pure_integral_argument(),
            Self::Integral(argument) => Some(argument),
            Self::Array(items)
            | Self::Call {
                arguments: items, ..
            } => items.iter().find_map(Self::pure_integral_argument),
            Self::ReadData { coordinates, .. } => {
                coordinates.iter().find_map(Self::pure_integral_argument)
            }
            Self::Access { target, accessors } => target.pure_integral_argument().or_else(|| {
                accessors
                    .iter()
                    .flat_map(Accessor::expressions)
                    .find_map(Self::pure_integral_argument)
            }),
            Self::Unary { argument, .. } => argument.pure_integral_argument(),
            Self::Binary { left, right, .. } | Self::Pipeline { left, right } => left
                .pure_integral_argument()
                .or_else(|| right.pure_integral_argument()),
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => None,
        }
    }

    pub(crate) fn integral_count(&self) -> usize {
        match self {
            Self::Record(entries) => entries
                .iter()
                .map(|(_, value)| value.integral_count())
                .sum(),
            Self::Member { target, .. } => target.integral_count(),
            Self::Integral(argument) => 1 + argument.integral_count(),
            Self::Array(items)
            | Self::Call {
                arguments: items, ..
            } => items.iter().map(Self::integral_count).sum(),
            Self::ReadData { coordinates, .. } => {
                coordinates.iter().map(Self::integral_count).sum()
            }
            Self::Access { target, accessors } => {
                target.integral_count()
                    + accessors
                        .iter()
                        .flat_map(Accessor::expressions)
                        .map(Self::integral_count)
                        .sum::<usize>()
            }
            Self::Unary { argument, .. } => argument.integral_count(),
            Self::Binary { left, right, .. } | Self::Pipeline { left, right } => {
                left.integral_count() + right.integral_count()
            }
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => 0,
        }
    }

    pub(crate) fn uses_identifier(&self, expected: &str) -> bool {
        match self {
            Self::Record(entries) => entries
                .iter()
                .any(|(_, value)| value.uses_identifier(expected)),
            Self::Member { target, .. } => target.uses_identifier(expected),
            Self::Identifier(name) => name == expected,
            Self::String(_) => false,
            Self::Array(elements) => elements
                .iter()
                .any(|element| element.uses_identifier(expected)),
            Self::Call { arguments, .. } => arguments
                .iter()
                .any(|argument| argument.uses_identifier(expected)),
            Self::ReadData { coordinates, .. } => coordinates
                .iter()
                .any(|item| item.uses_identifier(expected)),
            Self::Access { target, accessors } => {
                target.uses_identifier(expected)
                    || accessors
                        .iter()
                        .any(|accessor| accessor.uses_identifier(expected))
            }
            Self::Integral(argument) | Self::Unary { argument, .. } => {
                argument.uses_identifier(expected)
            }
            Self::Binary { left, right, .. } => {
                left.uses_identifier(expected) || right.uses_identifier(expected)
            }
            Self::Pipeline { left, right } => {
                left.uses_identifier(expected) || right.uses_identifier(expected)
            }
            Self::Null | Self::Number(_) => false,
        }
    }

    // A nested pipeline owns the placeholder in its right-hand expression,
    // but its left-hand expression is still evaluated in the outer scope.
    fn references_current_pipeline_placeholder(&self) -> bool {
        match self {
            Self::Record(entries) => entries
                .iter()
                .any(|(_, value)| value.references_current_pipeline_placeholder()),
            Self::Member { target, .. } => target.references_current_pipeline_placeholder(),
            Self::Identifier(name) => name == "_",
            Self::Array(elements) => elements
                .iter()
                .any(Self::references_current_pipeline_placeholder),
            Self::Integral(argument) | Self::Unary { argument, .. } => {
                argument.references_current_pipeline_placeholder()
            }
            Self::Call { arguments, .. } => arguments
                .iter()
                .any(Self::references_current_pipeline_placeholder),
            Self::ReadData { coordinates, .. } => coordinates
                .iter()
                .any(Self::references_current_pipeline_placeholder),
            Self::Access { target, accessors } => {
                target.references_current_pipeline_placeholder()
                    || accessors
                        .iter()
                        .flat_map(Accessor::expressions)
                        .any(Self::references_current_pipeline_placeholder)
            }
            Self::Binary { left, right, .. } => {
                left.references_current_pipeline_placeholder()
                    || right.references_current_pipeline_placeholder()
            }
            Self::Pipeline { left, .. } => left.references_current_pipeline_placeholder(),
            Self::Null | Self::Number(_) | Self::String(_) => false,
        }
    }

    fn validate_pipeline_placeholders(&self, placeholder_available: bool) -> Result<(), String> {
        match self {
            Self::Record(entries) => entries.iter().try_for_each(|(_, value)| {
                value.validate_pipeline_placeholders(placeholder_available)
            }),
            Self::Member { target, .. } => {
                target.validate_pipeline_placeholders(placeholder_available)
            }
            Self::Identifier(name) if name == "_" && !placeholder_available => {
                Err("'_' is only available in a pipeline right-hand expression".to_string())
            }
            Self::Null | Self::Number(_) | Self::String(_) | Self::Identifier(_) => Ok(()),
            Self::Array(elements) => elements.iter().try_for_each(|element| {
                element.validate_pipeline_placeholders(placeholder_available)
            }),
            Self::Integral(argument) | Self::Unary { argument, .. } => {
                argument.validate_pipeline_placeholders(placeholder_available)
            }
            Self::Call { arguments, .. } => arguments.iter().try_for_each(|argument| {
                argument.validate_pipeline_placeholders(placeholder_available)
            }),
            Self::ReadData { coordinates, .. } => coordinates
                .iter()
                .try_for_each(|item| item.validate_pipeline_placeholders(placeholder_available)),
            Self::Access { target, accessors } => {
                target.validate_pipeline_placeholders(placeholder_available)?;
                accessors
                    .iter()
                    .flat_map(Accessor::expressions)
                    .try_for_each(|expression| {
                        expression.validate_pipeline_placeholders(placeholder_available)
                    })
            }
            Self::Binary { left, right, .. } => {
                left.validate_pipeline_placeholders(placeholder_available)?;
                right.validate_pipeline_placeholders(placeholder_available)
            }
            Self::Pipeline { left, right } => {
                left.validate_pipeline_placeholders(placeholder_available)?;
                if !right.references_current_pipeline_placeholder() {
                    return Err("pipeline right-hand expression must reference '_'".to_string());
                }
                right.validate_pipeline_placeholders(true)
            }
        }
    }

    pub(crate) fn evaluate(&self, context: &EvaluationContext<'_>) -> Result<Value, String> {
        match self {
            Self::Record(entries) => Ok(Value::Record(
                entries
                    .iter()
                    .map(|(key, value)| Ok((key.clone(), value.evaluate(context)?)))
                    .collect::<Result<_, String>>()?,
            )),
            Self::Member { target, key } => match target.evaluate(context)? {
                Value::Record(entries) => entries
                    .get(key)
                    .cloned()
                    .ok_or_else(|| format!("'{key}' is not defined")),
                _ => Err("member access requires an object".to_string()),
            },
            Self::Null => Ok(Value::null()),
            Self::Number(value) => Ok(Value::scalar(*value)),
            Self::String(_) => Err("string values are not supported".to_string()),
            Self::Identifier(name) => match name.as_str() {
                "time" => Ok(Value::scalar(context.time)),
                "t0" => Ok(Value::scalar(context.t0)),
                "t1" => Ok(Value::scalar(context.t1)),
                "dt" => Ok(Value::scalar(context.dt)),
                // Model and local values keep precedence over constants, as
                // they do in the JavaScript evaluation scope.
                "pi" => Ok(context
                    .local_values
                    .and_then(|values| values.get(name))
                    .or_else(|| context.values.get(name))
                    .cloned()
                    .unwrap_or_else(|| Value::scalar(std::f64::consts::PI))),
                "e" => Ok(context
                    .local_values
                    .and_then(|values| values.get(name))
                    .or_else(|| context.values.get(name))
                    .cloned()
                    .unwrap_or_else(|| Value::scalar(std::f64::consts::E))),
                "this" => context
                    .self_value
                    .cloned()
                    .ok_or_else(|| "'this' is only available in state transitions".to_string()),
                _ => context
                    .local_values
                    .and_then(|values| values.get(name))
                    .or_else(|| context.values.get(name))
                    .cloned()
                    .ok_or_else(|| format!("'{name}' has no computed value")),
            },
            Self::Array(elements) => {
                let target_unit = elements
                    .iter()
                    .map(|element| element.unit(context.units, context.time_unit))
                    .find(|unit| !unit.is_dimensionless())
                    .unwrap_or_else(Unit::dimensionless);
                let values = elements
                    .iter()
                    .map(|element| {
                        let unit = element.unit(context.units, context.time_unit);
                        if !unit.compatible_with(&target_unit)
                            && !unit.is_dimensionless()
                            && !target_unit.is_dimensionless()
                        {
                            if context.check_units {
                                return Err("array elements have incompatible units".to_string());
                            }
                            return element.evaluate(context);
                        }
                        element
                            .evaluate(context)
                            .map(|value| value.scale(unit.scale / target_unit.scale))
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                Value::from_array_elements(values)
            }
            Self::Integral(argument) => {
                if let Some(value) = context
                    .local_values
                    .and_then(|values| values.get("__stgraphx_integral"))
                {
                    return Ok(value.clone());
                }
                if !context.allow_integral {
                    return Err("'integral' is only available in state transitions".to_string());
                }
                let current = context.self_value.ok_or_else(|| {
                    "'integral' requires the current value of a state node".to_string()
                })?;
                let derivative_unit = argument.unit(context.units, context.time_unit);
                let current_unit = context
                    .units
                    .get("this")
                    .cloned()
                    .unwrap_or_else(Unit::dimensionless);
                let derivative = argument.evaluate(context)?;
                current.euler_integrate(
                    &derivative.scale(
                        derivative_unit.scale * context.time_unit.scale / current_unit.scale,
                    ),
                    context.dt,
                )
            }
            Self::ReadData {
                path,
                sheet,
                coordinates,
            } => evaluate_read_data(path, sheet, coordinates, context),
            Self::Call { name, arguments } => {
                if name == "if" {
                    return evaluate_conditional(arguments, context);
                }
                if name == "array" {
                    return evaluate_generated_array(arguments, context);
                }
                if name == "map" {
                    return evaluate_map(arguments, context);
                }
                if name == "filter" {
                    return evaluate_filter(arguments, context);
                }
                if name == "grid" {
                    return evaluate_grid(arguments, context);
                }
                if (name == "col" && arguments.len() == 2)
                    || (name == "setCol" && arguments.len() == 3)
                {
                    if let Self::String(column) = &arguments[1] {
                        let matrix = arguments[0].evaluate(context)?;
                        let index = matrix
                            .as_tensor()
                            .and_then(|tensor| tensor.column_names())
                            .and_then(|names| names.iter().position(|name| name == column))
                            .ok_or_else(|| format!("unknown named column '{column}'"))?;
                        return functions::evaluate(
                            name,
                            &if name == "setCol" {
                                vec![
                                    matrix,
                                    Value::scalar(index as f64),
                                    arguments[2].evaluate(context)?,
                                ]
                            } else {
                                vec![matrix, Value::scalar(index as f64)]
                            },
                            context.random,
                        );
                    }
                }
                if name == "reduce" {
                    return evaluate_reduce(arguments, context);
                }
                if name == "frequency" && arguments.len() == 3 {
                    let values = arguments[0].evaluate(context)?;
                    let bins = arguments[1].evaluate(context)?;
                    return match &arguments[2] {
                        Self::String(mode) => functions::frequency_with_mode(&values, &bins, mode),
                        argument if matches!(argument.evaluate(context)?, Value::Null) => {
                            functions::evaluate("frequency", &[values, bins], context.random)
                        }
                        _ => Err(
                            "frequency requires mode 'categories' or 'edges' when bins is a vector"
                                .to_string(),
                        ),
                    };
                }
                if name == "count" {
                    return evaluate_count(arguments, context);
                }
                if name == "indicesWhere" {
                    return evaluate_indices_where(arguments, context);
                }
                let mut values = arguments
                    .iter()
                    .map(|argument| argument.evaluate(context))
                    .collect::<Result<Vec<_>, _>>()?;
                if let Some(function) = context.local_functions.get(name) {
                    if context
                        .local_function_stack
                        .iter()
                        .any(|active| active == name)
                    {
                        return Err(format!("local function recursion is not allowed: {name}"));
                    }
                    if values.len() != function.params.len() {
                        return Err(format!(
                            "{name} expects exactly {} arguments",
                            function.params.len()
                        ));
                    }
                    let local_values = function
                        .params
                        .iter()
                        .cloned()
                        .zip(values)
                        .collect::<HashMap<_, _>>();
                    let mut stack = context.local_function_stack.to_vec();
                    stack.push(name.clone());
                    return function.expression.evaluate(&EvaluationContext {
                        values: &local_values,
                        time: context.time,
                        t0: context.t0,
                        t1: context.t1,
                        dt: context.dt,
                        self_value: None,
                        allow_integral: false,
                        local_values: None,
                        local_functions: context.local_functions,
                        local_function_stack: &stack,
                        random: context.random,
                        units: context.units,
                        time_unit: context.time_unit,
                        check_units: context.check_units,
                        read_data_cache: context.read_data_cache,
                    });
                }
                if matches!(name.as_str(), "min" | "max") && values.len() > 1 {
                    let units = arguments
                        .iter()
                        .map(|argument| argument.unit(context.units, context.time_unit))
                        .collect::<Vec<_>>();
                    let target = units
                        .iter()
                        .find(|unit| !unit.is_dimensionless())
                        .unwrap_or(&units[0])
                        .clone();
                    for (value, unit) in values.iter_mut().zip(units) {
                        if !unit.compatible_with(&target)
                            && !unit.is_dimensionless()
                            && !target.is_dimensionless()
                        {
                            if context.check_units {
                                return Err(format!("{name} arguments have incompatible units"));
                            }
                            continue;
                        }
                        *value = value.scale(unit.scale / target.scale);
                    }
                }
                functions::evaluate(name, &values, context.random)
            }
            Self::Access { target, accessors } => {
                let target = target.evaluate(context)?;
                if let [Accessor::Index(index)] = accessors.as_slice() {
                    if let Self::String(column) = index.as_ref() {
                        let index = target
                            .as_tensor()
                            .and_then(|tensor| tensor.column_names())
                            .and_then(|names| names.iter().position(|name| name == column))
                            .ok_or_else(|| format!("unknown named column '{column}'"))?;
                        return functions::evaluate(
                            "col",
                            &[target, Value::scalar(index as f64)],
                            context.random,
                        );
                    }
                }
                let accessors = accessors
                    .iter()
                    .map(|accessor| accessor.evaluate(context))
                    .collect::<Result<Vec<_>, _>>()?;
                target.access(&accessors)
            }
            Self::Unary { operator, argument } => {
                let value = argument.evaluate(context)?;
                if matches!(value, Value::Record(_) | Value::List(_)) {
                    return Err("record cannot be used in a numeric operation".to_string());
                }
                Ok(match operator {
                    UnaryOperator::Plus => value,
                    UnaryOperator::Minus => value.unary(|item| -item),
                    UnaryOperator::Not => value.unary(|item| if item == 0.0 { 1.0 } else { 0.0 }),
                })
            }
            Self::Binary {
                operator,
                left,
                right,
            } => {
                let left_unit = left.unit(context.units, context.time_unit);
                let right_unit = right.unit(context.units, context.time_unit);
                let left = left.evaluate(context)?;
                let right = right.evaluate(context)?;
                match operator {
                    BinaryOperator::Add | BinaryOperator::Subtract => {
                        if !left_unit.compatible_with(&right_unit)
                            && !left_unit.is_dimensionless()
                            && !right_unit.is_dimensionless()
                        {
                            if context.check_units {
                                return Err("cannot add or subtract incompatible units".to_string());
                            }
                            return left.binary(
                                &right,
                                if *operator == BinaryOperator::Add {
                                    |a, b| a + b
                                } else {
                                    |a, b| a - b
                                },
                            );
                        }
                        let target = if left_unit.is_dimensionless() {
                            &right_unit
                        } else {
                            &left_unit
                        };
                        let left = left.scale(left_unit.scale / target.scale);
                        let right = right.scale(right_unit.scale / target.scale);
                        left.binary(
                            &right,
                            if *operator == BinaryOperator::Add {
                                |a, b| a + b
                            } else {
                                |a, b| a - b
                            },
                        )
                    }
                    BinaryOperator::Multiply => left
                        .binary(&right, |a, b| a * b)
                        .map(|value| value.scale(left_unit.scale * right_unit.scale)),
                    BinaryOperator::Divide => left
                        .binary(&right, |a, b| a / b)
                        .map(|value| value.scale(left_unit.scale / right_unit.scale)),
                    BinaryOperator::Remainder => left.binary(&right, euclidean_remainder),
                    BinaryOperator::Power => left
                        .binary(&right, |left, right| left.powf(right))
                        .map(|value| {
                            right
                                .as_scalar()
                                .filter(|power| power.fract() == 0.0)
                                .map(|power| value.scale(left_unit.scale.powf(power)))
                                .unwrap_or(value)
                        }),
                    BinaryOperator::Less => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a < b,
                    ),
                    BinaryOperator::Greater => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a > b,
                    ),
                    BinaryOperator::LessOrEqual => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a <= b,
                    ),
                    BinaryOperator::GreaterOrEqual => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a >= b,
                    ),
                    BinaryOperator::Equal => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a == b,
                    ),
                    BinaryOperator::NotEqual => compare_with_units(
                        &left,
                        &right,
                        &left_unit,
                        &right_unit,
                        context.check_units,
                        |a, b| a != b,
                    ),
                    BinaryOperator::LogicalAnd => {
                        left.binary(&right, |left, right| if left != 0.0 { right } else { left })
                    }
                    BinaryOperator::LogicalOr => {
                        left.binary(&right, |left, right| if left != 0.0 { left } else { right })
                    }
                }
            }
            Self::Pipeline { left, right } => {
                let value = left.evaluate(context)?;
                let mut local_values = context.local_values.cloned().unwrap_or_default();
                local_values.insert("_".to_string(), value);
                evaluate_with_locals(right, context, &local_values)
            }
        }
    }
}

fn validate_compatible_units(
    expressions: &[Expression],
    units: &HashMap<String, Unit>,
    time_unit: &Unit,
    label: &str,
) -> Result<(), String> {
    let known = expressions
        .iter()
        .map(|expression| expression.unit(units, time_unit))
        .find(|unit| !unit.is_dimensionless());
    if let Some(expected) = known {
        if expressions.iter().any(|expression| {
            let unit = expression.unit(units, time_unit);
            !unit.is_dimensionless() && !unit.compatible_with(&expected)
        }) {
            return Err(format!("{label} have incompatible units"));
        }
    }
    Ok(())
}

fn compare_with_units(
    left: &Value,
    right: &Value,
    left_unit: &Unit,
    right_unit: &Unit,
    check_units: bool,
    compare: impl Fn(f64, f64) -> bool + Copy,
) -> Result<Value, String> {
    if !left_unit.compatible_with(right_unit)
        && !left_unit.is_dimensionless()
        && !right_unit.is_dimensionless()
    {
        if check_units {
            return Err("cannot compare incompatible units".to_string());
        }
        return left.binary(right, |a, b| bool_number(compare(a, b)));
    }
    let target = if left_unit.is_dimensionless() {
        right_unit
    } else {
        left_unit
    };
    let left = left.scale(left_unit.scale / target.scale);
    let right = right.scale(right_unit.scale / target.scale);
    left.binary(&right, |a, b| bool_number(compare(a, b)))
}

impl Accessor {
    fn expressions(&self) -> impl Iterator<Item = &Expression> {
        let expressions: [Option<&Expression>; 3] = match self {
            Self::Index(index) => [Some(index), None, None],
            Self::Slice { start, end, step } => [start.as_deref(), end.as_deref(), step.as_deref()],
        };
        expressions.into_iter().flatten()
    }

    fn collect_references(&self, references: &mut BTreeSet<String>) {
        for expression in self.expressions() {
            expression.collect_references(references);
        }
    }

    fn collect_calls(&self, calls: &mut BTreeSet<String>) {
        for expression in self.expressions() {
            expression.collect_calls(calls);
        }
    }

    fn uses_integral(&self) -> bool {
        self.expressions().any(Expression::uses_integral)
    }

    fn uses_identifier(&self, expected: &str) -> bool {
        self.expressions()
            .any(|expression| expression.uses_identifier(expected))
    }

    fn evaluate(&self, context: &EvaluationContext<'_>) -> Result<TensorAccessor, String> {
        let scalar =
            |expression: &Option<Box<Expression>>, error: &str| -> Result<Option<f64>, String> {
                expression
                    .as_deref()
                    .map(|expression| {
                        expression
                            .evaluate(context)?
                            .as_scalar()
                            .ok_or_else(|| error.to_string())
                    })
                    .transpose()
            };
        match self {
            Self::Index(index) => Ok(TensorAccessor::Index(index.evaluate(context)?)),
            Self::Slice { start, end, step } => Ok(TensorAccessor::Slice {
                start: scalar(start, "slice bounds must be integers")?,
                end: scalar(end, "slice bounds must be integers")?,
                step: scalar(step, "slice step must be a non-zero integer")?,
            }),
        }
    }
}

fn collect_iteration_body_references(body: &Expression, references: &mut BTreeSet<String>) {
    let mut body_references = BTreeSet::new();
    body.collect_references(&mut body_references);
    body_references.retain(|name| {
        name != "$value"
            && !name.strip_prefix('$').is_some_and(|suffix| {
                !suffix.is_empty() && suffix.chars().all(|item| item.is_ascii_digit())
            })
    });
    references.extend(body_references);
}

fn bool_number(value: bool) -> f64 {
    f64::from(u8::from(value))
}

fn euclidean_remainder(left: f64, right: f64) -> f64 {
    if !right.is_finite() || right == 0.0 {
        return left % right;
    }
    let remainder = left % right;
    (remainder + right) % right
}

fn evaluate_conditional(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if arguments.len() < 3 || arguments.len() % 2 == 0 {
        return Err(
            "if expects an odd number of arguments: condition, value pairs, and a default value"
                .to_string(),
        );
    }

    let target_unit = conditional_unit(arguments, context.units, context.time_unit);
    fn evaluate_from(
        arguments: &[Expression],
        index: usize,
        context: &EvaluationContext<'_>,
        target_unit: &Unit,
    ) -> Result<Value, String> {
        if index == arguments.len() - 1 {
            let unit = arguments[index].unit(context.units, context.time_unit);
            return arguments[index]
                .evaluate(context)
                .map(|value| value.scale(unit.scale / target_unit.scale));
        }
        let condition = arguments[index].evaluate(context)?;
        if condition.as_tensor().is_none() {
            if condition.truthy()? {
                let unit = arguments[index + 1].unit(context.units, context.time_unit);
                return arguments[index + 1]
                    .evaluate(context)
                    .map(|value| value.scale(unit.scale / target_unit.scale));
            }
            return evaluate_from(arguments, index + 2, context, target_unit);
        }
        let true_unit = arguments[index + 1].unit(context.units, context.time_unit);
        let when_true = arguments[index + 1]
            .evaluate(context)?
            .scale(true_unit.scale / target_unit.scale);
        let when_false = evaluate_from(arguments, index + 2, context, target_unit)?;
        Value::select(&condition, &when_true, &when_false)
    }

    evaluate_from(arguments, 0, context, &target_unit)
}

fn conditional_unit(
    arguments: &[Expression],
    units: &HashMap<String, Unit>,
    time_unit: &Unit,
) -> Unit {
    arguments
        .iter()
        .skip(1)
        .step_by(2)
        .map(|expression| expression.unit(units, time_unit))
        .find(|unit| !unit.is_dimensionless())
        .unwrap_or_else(Unit::dimensionless)
}

const MAX_GENERATED_ARRAY_ELEMENTS: usize = 100_000;

fn evaluate_generated_array(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if arguments.len() < 2 {
        return Err("array expects at least one dimension and an expression".to_string());
    }

    let names = match arguments.first() {
        Some(Expression::Array(items))
            if items
                .iter()
                .any(|item| matches!(item, Expression::String(_))) =>
        {
            if arguments.len() != 4 {
                return Err(
                    "named-column array expects column names, rows, columns and an expression"
                        .to_string(),
                );
            }
            Some(
                items
                    .iter()
                    .map(|item| match item {
                        Expression::String(name) => Ok(name.clone()),
                        _ => Err("array column names must be non-empty strings".to_string()),
                    })
                    .collect::<Result<Vec<_>, _>>()?,
            )
        }
        _ => None,
    };
    let dimension_start = usize::from(names.is_some());
    let mut dimensions = Vec::with_capacity(arguments.len() - 1 - dimension_start);
    let mut total_size = 1usize;
    for (index, argument) in arguments[dimension_start..arguments.len() - 1]
        .iter()
        .enumerate()
    {
        let dimension = match argument.evaluate(context)? {
            Value::Scalar(size)
                if size.is_finite()
                    && size >= 0.0
                    && size.fract() == 0.0
                    && size <= MAX_GENERATED_ARRAY_ELEMENTS as f64 =>
            {
                size as usize
            }
            _ => {
                return Err(format!(
                    "array dimension {index} must be a non-negative integer"
                ))
            }
        };
        total_size = total_size
            .checked_mul(dimension.max(1))
            .ok_or_else(|| "array is too large".to_string())?;
        if total_size > MAX_GENERATED_ARRAY_ELEMENTS {
            return Err("array is too large".to_string());
        }
        dimensions.push(dimension);
    }

    fn build(
        dimensions: &[usize],
        level: usize,
        body: &Expression,
        context: &EvaluationContext<'_>,
        local_values: &HashMap<String, Value>,
    ) -> Result<Value, String> {
        if level == dimensions.len() {
            return body.evaluate(&EvaluationContext {
                values: context.values,
                time: context.time,
                t0: context.t0,
                t1: context.t1,
                dt: context.dt,
                self_value: context.self_value,
                allow_integral: context.allow_integral,
                local_values: Some(local_values),
                local_functions: context.local_functions,
                local_function_stack: context.local_function_stack,
                random: context.random,
                units: context.units,
                time_unit: context.time_unit,
                check_units: context.check_units,
                read_data_cache: context.read_data_cache,
            });
        }

        let mut elements = Vec::with_capacity(dimensions[level]);
        for index in 0..dimensions[level] {
            let mut nested_values = local_values.clone();
            nested_values.insert(format!("${level}"), Value::scalar(index as f64));
            elements.push(build(dimensions, level + 1, body, context, &nested_values)?);
        }
        Value::from_array_elements(elements)
    }

    let inherited_values = context.local_values.cloned().unwrap_or_default();
    let result = build(
        &dimensions,
        0,
        &arguments[arguments.len() - 1],
        context,
        &inherited_values,
    )?;
    if let Some(names) = names {
        let tensor = if dimensions[0] == 0 {
            Tensor::new(dimensions, Vec::new())?
        } else if let Value::Tensor(tensor) = result {
            tensor
        } else {
            return Err("named-column array requires a matrix".to_string());
        };
        return tensor.with_column_names(names).map(Value::Tensor);
    }
    Ok(result)
}

fn evaluate_with_locals(
    expression: &Expression,
    context: &EvaluationContext<'_>,
    local_values: &HashMap<String, Value>,
) -> Result<Value, String> {
    expression.evaluate(&EvaluationContext {
        values: context.values,
        time: context.time,
        t0: context.t0,
        t1: context.t1,
        dt: context.dt,
        self_value: context.self_value,
        allow_integral: context.allow_integral,
        local_values: Some(local_values),
        local_functions: context.local_functions,
        local_function_stack: context.local_function_stack,
        random: context.random,
        units: context.units,
        time_unit: context.time_unit,
        check_units: context.check_units,
        read_data_cache: context.read_data_cache,
    })
}

fn evaluate_tensor_map(
    body: &Expression,
    target: &Tensor,
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    fn build(
        target: &Tensor,
        dimension: usize,
        offset: usize,
        body: &Expression,
        context: &EvaluationContext<'_>,
        local_values: &HashMap<String, Value>,
    ) -> Result<Value, String> {
        if dimension == target.rank() {
            let mut leaf_values = local_values.clone();
            leaf_values.insert(
                "$value".to_string(),
                Value::scalar(target.elements()[offset]),
            );
            return evaluate_with_locals(body, context, &leaf_values);
        }

        let stride = target.shape()[dimension + 1..].iter().product::<usize>();
        let mut elements = Vec::with_capacity(target.shape()[dimension]);
        for index in 0..target.shape()[dimension] {
            let mut nested_values = local_values.clone();
            nested_values.insert(format!("${dimension}"), Value::scalar(index as f64));
            elements.push(build(
                target,
                dimension + 1,
                offset + index * stride,
                body,
                context,
                &nested_values,
            )?);
        }
        Value::from_array_elements(elements)
    }

    if target.elements().is_empty() {
        return Value::tensor(target.shape().to_vec(), Vec::new());
    }
    let inherited_values = context.local_values.cloned().unwrap_or_default();
    build(target, 0, 0, body, context, &inherited_values)
}

fn evaluate_map(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("map expects exactly 2 arguments".to_string());
    }
    let target = arguments[1].evaluate(context)?;
    if let Value::List(items) = &target {
        fn map_list(
            items: &[Value],
            body: &Expression,
            context: &EvaluationContext<'_>,
            inherited: &HashMap<String, Value>,
            depth: usize,
        ) -> Result<Value, String> {
            let mut values = Vec::with_capacity(items.len());
            for (index, item) in items.iter().enumerate() {
                let mut local = inherited.clone();
                local.insert(format!("${depth}"), Value::scalar(index as f64));
                values.push(match item {
                    Value::List(nested) => map_list(nested, body, context, &local, depth + 1)?,
                    Value::Tensor(_) => {
                        return Err(
                            "map does not support mixed numeric arrays and record arrays"
                                .to_string(),
                        )
                    }
                    _ => {
                        local.insert("$value".to_string(), item.clone());
                        evaluate_with_locals(body, context, &local)?
                    }
                });
            }
            match Value::from_array_elements(values.clone()) {
                Ok(value) => Ok(value),
                Err(_) => Ok(Value::List(values)),
            }
        }
        return map_list(
            items,
            &arguments[0],
            context,
            &context.local_values.cloned().unwrap_or_default(),
            0,
        );
    }
    let target = target
        .as_tensor()
        .ok_or_else(|| "map expects a vector or matrix".to_string())?;
    evaluate_tensor_map(&arguments[0], target, context)
}

fn evaluate_reduce(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if !(2..=4).contains(&arguments.len()) {
        return Err("reduce expects 2 to 4 arguments".to_string());
    }
    let operator = match &arguments[0] {
        Expression::String(value) | Expression::Identifier(value) => value.as_str(),
        _ => return Err("invalid reducer".to_string()),
    };
    if let Some(function) = context.local_functions.get(operator) {
        if function.params.len() != 2 {
            return Err(format!(
                "{operator} expects exactly {} arguments",
                function.params.len()
            ));
        }
    }
    let target = arguments[1].evaluate(context)?;
    let tensor = target
        .as_tensor()
        .ok_or_else(|| "reduce expects a vector or matrix".to_string())?;
    let shape = tensor.shape();
    let (axis, init) = match shape {
        [_] if arguments.len() <= 3 => (
            None,
            if arguments.len() == 3 {
                Some(arguments[2].evaluate(context)?)
            } else {
                None
            },
        ),
        [_, _] if arguments.len() >= 3 => {
            let axis = arguments[2]
                .evaluate(context)?
                .as_scalar()
                .filter(|v| *v == 0.0 || *v == 1.0)
                .ok_or_else(|| "reduce matrix axis must be 0 or 1".to_string())?
                as usize;
            (
                Some(axis),
                if arguments.len() == 4 {
                    Some(arguments[3].evaluate(context)?)
                } else {
                    None
                },
            )
        }
        _ => return Err("reduce expects a vector or matrix with a valid axis".to_string()),
    };
    let null_initial = matches!(init, Some(Value::Null));
    if null_initial {
        if !matches!(operator, "+" | "-" | "*" | "/" | "%" | "**") {
            return Err("reduce with null initial value supports only arithmetic operators in the Rust engine".to_string());
        }
        if tensor.elements().is_empty() {
            return if tensor.rank() == 1 {
                Ok(Value::Null)
            } else {
                Err("reduce cannot produce a matrix of null values in the Rust engine".to_string())
            };
        }
    }
    let initial = init
        .map(|v| {
            if matches!(v, Value::Null) {
                return Ok(0.0);
            }
            v.as_scalar()
                .ok_or_else(|| "reduce initial value must be numeric".to_string())
        })
        .transpose()?;
    let fold = |items: Vec<f64>| -> Result<f64, String> {
        let mut iter = items.into_iter();
        let mut accumulator = match initial {
            Some(value) => value,
            None => iter.next().ok_or_else(|| {
                "reduce requires a non-empty vector when no initial value is provided".to_string()
            })?,
        };
        let mut accumulator_is_boolean = false;
        for value in iter {
            accumulator = match operator {
                "+" => accumulator + value,
                "-" => accumulator - value,
                "*" => accumulator * value,
                "/" => accumulator / value,
                "%" => ((accumulator % value) + value) % value,
                "**" => accumulator.powf(value),
                "<" => f64::from(u8::from(accumulator < value)),
                ">" => f64::from(u8::from(accumulator > value)),
                "<=" => f64::from(u8::from(accumulator <= value)),
                ">=" => f64::from(u8::from(accumulator >= value)),
                "==" => f64::from(u8::from(accumulator == value)),
                "!=" => f64::from(u8::from(accumulator != value)),
                "===" => f64::from(u8::from(!accumulator_is_boolean && accumulator == value)),
                "!==" => f64::from(u8::from(accumulator_is_boolean || accumulator != value)),
                "&&" => {
                    if accumulator == 0.0 {
                        accumulator
                    } else {
                        value
                    }
                }
                "||" => {
                    if accumulator == 0.0 {
                        value
                    } else {
                        accumulator
                    }
                }
                _ if functions::is_supported(operator)
                    || context.local_functions.contains_key(operator) =>
                {
                    Expression::Call {
                        name: operator.to_string(),
                        arguments: vec![Expression::Number(accumulator), Expression::Number(value)],
                    }
                    .evaluate(context)?
                    .as_scalar()
                    .ok_or_else(|| "reduce reducer must return a numeric scalar".to_string())?
                }
                _ => return Err(format!("unsupported reduce function '{operator}'")),
            };
            accumulator_is_boolean = matches!(
                operator,
                "<" | ">" | "<=" | ">=" | "==" | "!=" | "===" | "!=="
            );
        }
        Ok(accumulator)
    };
    match (shape, axis) {
        ([_], None) => Ok(Value::scalar(fold(tensor.elements().to_vec())?)),
        ([rows, columns], Some(0)) => Value::tensor(
            vec![*columns],
            (0..*columns)
                .map(|col| {
                    fold(
                        (0..*rows)
                            .map(|row| tensor.elements()[row * columns + col])
                            .collect(),
                    )
                })
                .collect::<Result<Vec<_>, _>>()?,
        ),
        ([rows, columns], Some(1)) => Value::tensor(
            vec![*rows],
            (0..*rows)
                .map(|row| fold(tensor.elements()[row * columns..(row + 1) * columns].to_vec()))
                .collect::<Result<Vec<_>, _>>()?,
        ),
        _ => Err("reduce expects a vector or matrix with a valid axis".to_string()),
    }
}

fn evaluate_filter(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if !(2..=3).contains(&arguments.len()) {
        return Err("filter expects 2 or 3 arguments".to_string());
    }
    let target = arguments[1].evaluate(context)?;
    if let Value::List(items) = &target {
        if arguments.len() == 3
            && !matches!(&arguments[2], Expression::String(mode) if mode == "elements")
        {
            return Err("filter mode 'rows' or 'cols' requires a matrix".to_string());
        }
        fn filter_list(
            items: &[Value],
            predicate: &Expression,
            context: &EvaluationContext<'_>,
            inherited: &HashMap<String, Value>,
            depth: usize,
        ) -> Result<Value, String> {
            let mut selected = Vec::new();
            for (index, item) in items.iter().enumerate() {
                let mut local = inherited.clone();
                local.insert(format!("${depth}"), Value::scalar(index as f64));
                match item {
                    Value::List(nested) => {
                        selected.push(filter_list(nested, predicate, context, &local, depth + 1)?)
                    }
                    Value::Tensor(_) => {
                        return Err(
                            "filter does not support mixed numeric arrays and record arrays"
                                .to_string(),
                        )
                    }
                    _ => {
                        local.insert("$value".to_string(), item.clone());
                        if evaluate_with_locals(predicate, context, &local)?.truthy()? {
                            selected.push(item.clone());
                        }
                    }
                }
            }
            Ok(Value::List(selected))
        }
        return filter_list(
            items,
            &arguments[0],
            context,
            &context.local_values.cloned().unwrap_or_default(),
            0,
        );
    }
    let target = target
        .as_tensor()
        .ok_or_else(|| "filter expects a vector or matrix".to_string())?;
    let mode = if arguments.len() == 3 {
        match &arguments[2] {
            // String literals are intentionally represented as identifiers in
            // the numeric AST, as also happens for readData paths.
            Expression::String(value) => value.as_str(),
            _ => return Err("filter mode must be 'elements', 'rows', or 'cols'".to_string()),
        }
    } else {
        "elements"
    };

    if matches!(mode, "rows" | "cols" | "columns") {
        if target.rank() != 2 {
            return Err("filter mode 'rows' or 'cols' requires a matrix".to_string());
        }
        let rows = target.shape()[0];
        let columns = target.shape()[1];
        let inherited_values = context.local_values.cloned().unwrap_or_default();
        if mode == "rows" {
            let mut selected = Vec::new();
            for row in 0..rows {
                let mut local_values = inherited_values.clone();
                local_values.insert("$0".to_string(), Value::scalar(row as f64));
                local_values.insert(
                    "$value".to_string(),
                    Value::tensor(
                        vec![columns],
                        target.elements()[row * columns..(row + 1) * columns].to_vec(),
                    )?,
                );
                if evaluate_with_locals(&arguments[0], context, &local_values)?.truthy()? {
                    selected
                        .extend_from_slice(&target.elements()[row * columns..(row + 1) * columns]);
                }
            }
            return target
                .rebuild_with_column_names(vec![selected.len() / columns, columns], selected);
        }

        if target.column_names().is_some() {
            return Err(
                "filter columns is not supported for matrices with named columns".to_string(),
            );
        }

        let mut selected_columns = Vec::new();
        for column in 0..columns {
            let mut local_values = inherited_values.clone();
            local_values.insert("$0".to_string(), Value::scalar(column as f64));
            local_values.insert(
                "$value".to_string(),
                Value::tensor(
                    vec![rows],
                    (0..rows)
                        .map(|row| target.elements()[row * columns + column])
                        .collect(),
                )?,
            );
            if evaluate_with_locals(&arguments[0], context, &local_values)?.truthy()? {
                selected_columns.push(column);
            }
        }
        let mut selected = Vec::with_capacity(rows * selected_columns.len());
        for row in 0..rows {
            selected.extend(
                selected_columns
                    .iter()
                    .map(|column| target.elements()[row * columns + column]),
            );
        }
        return Value::tensor(vec![rows, selected_columns.len()], selected);
    }
    if mode != "elements" {
        return Err("filter mode must be 'elements', 'rows', or 'cols'".to_string());
    }
    if target.column_names().is_some() {
        return Err("filter elements is not supported for matrices with named columns".to_string());
    }

    fn build(
        target: &Tensor,
        dimension: usize,
        offset: usize,
        predicate: &Expression,
        context: &EvaluationContext<'_>,
        local_values: &HashMap<String, Value>,
    ) -> Result<Option<Value>, String> {
        if dimension == target.rank() {
            let mut leaf_values = local_values.clone();
            let value = target.elements()[offset];
            leaf_values.insert("$value".to_string(), Value::scalar(value));
            return if evaluate_with_locals(predicate, context, &leaf_values)?.truthy()? {
                Ok(Some(Value::scalar(value)))
            } else {
                Ok(None)
            };
        }

        let stride = target.shape()[dimension + 1..].iter().product::<usize>();
        let mut elements = Vec::new();
        for index in 0..target.shape()[dimension] {
            let mut nested_values = local_values.clone();
            nested_values.insert(format!("${dimension}"), Value::scalar(index as f64));
            if let Some(value) = build(
                target,
                dimension + 1,
                offset + index * stride,
                predicate,
                context,
                &nested_values,
            )? {
                elements.push(value);
            }
        }
        Value::from_array_elements(elements).map(Some)
    }

    let inherited_values = context.local_values.cloned().unwrap_or_default();
    build(target, 0, 0, &arguments[0], context, &inherited_values)?
        .ok_or_else(|| "filter produced no array".to_string())
}

fn evaluate_grid(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if !(2..=5).contains(&arguments.len()) {
        return Err("grid expects 2 to 5 arguments".to_string());
    }
    let rows = arguments[0].evaluate(context)?;
    let columns = arguments[1].evaluate(context)?;
    let mut explicit_size = None;
    let mut collision_mode = "error";
    let mut type_values = None;
    let mut index = 2;
    if let Some(argument) = arguments.get(index) {
        if let Expression::String(mode) = argument {
            collision_mode = mode;
            index += 1;
        } else {
            explicit_size = Some(argument.evaluate(context)?);
            index += 1;
            if let Some(Expression::String(mode)) = arguments.get(index) {
                collision_mode = mode;
                index += 1;
            }
        }
    }
    if let Some(argument) = arguments.get(index) {
        type_values = Some(argument.evaluate(context)?);
        index += 1;
    }
    if index != arguments.len() {
        return Err("grid expects 2 to 5 arguments".to_string());
    }
    functions::grid_with_options(
        &rows,
        &columns,
        explicit_size.as_ref(),
        collision_mode,
        type_values.as_ref(),
    )
}

fn evaluate_predicate_mask(
    predicate: &Expression,
    target: &Tensor,
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    let mask = evaluate_tensor_map(predicate, target, context)?;
    let mask_tensor = mask
        .as_tensor()
        .filter(|value| value.shape() == target.shape())
        .ok_or_else(|| "array predicate must produce one scalar per element".to_string())?;
    Value::tensor(
        target.shape().to_vec(),
        mask_tensor
            .elements()
            .iter()
            .map(|value| if *value != 0.0 { 1.0 } else { 0.0 })
            .collect(),
    )
}

fn evaluate_count(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if !(1..=3).contains(&arguments.len()) {
        return Err("count expects 1 to 3 arguments".to_string());
    }
    if arguments.len() == 1 {
        let target = arguments[0].evaluate(context)?;
        return functions::evaluate("count", &[target], context.random);
    }

    let second = arguments[1].evaluate(context)?;
    let Some(target) = second.as_tensor() else {
        if arguments.len() == 3 {
            return Err("count conditional form expects a vector or matrix".to_string());
        }
        let first = arguments[0].evaluate(context)?;
        return functions::evaluate("count", &[first, second], context.random);
    };
    let axis = if arguments.len() == 3 {
        Some(arguments[2].evaluate(context)?)
    } else {
        None
    };
    let mask = evaluate_predicate_mask(&arguments[0], target, context)?;
    let mut values = vec![mask];
    if let Some(axis) = axis {
        values.push(axis);
    }
    functions::evaluate("count", &values, context.random)
}

fn evaluate_indices_where(
    arguments: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    if !(1..=2).contains(&arguments.len()) {
        return Err("indicesWhere expects 1 or 2 arguments".to_string());
    }
    if arguments.len() == 1 {
        let target = arguments[0].evaluate(context)?;
        return functions::evaluate("indicesWhere", &[target], context.random);
    }

    let target = arguments[1].evaluate(context)?;
    let tensor = target
        .as_tensor()
        .ok_or_else(|| "indicesWhere conditional form expects a vector or matrix".to_string())?;
    let mask = evaluate_predicate_mask(&arguments[0], tensor, context)?;
    functions::evaluate("indicesWhere", &[mask], context.random)
}

pub(crate) struct EvaluationContext<'a> {
    pub(crate) values: &'a HashMap<String, Value>,
    pub(crate) time: f64,
    pub(crate) t0: f64,
    pub(crate) t1: f64,
    pub(crate) dt: f64,
    pub(crate) self_value: Option<&'a Value>,
    pub(crate) allow_integral: bool,
    pub(crate) local_values: Option<&'a HashMap<String, Value>>,
    pub(crate) local_functions: &'a HashMap<String, LocalFunction>,
    pub(crate) local_function_stack: &'a [String],
    pub(crate) random: Option<&'a RandomGenerator>,
    pub(crate) units: &'a HashMap<String, Unit>,
    pub(crate) time_unit: &'a Unit,
    pub(crate) check_units: bool,
    pub(crate) read_data_cache: &'a HashMap<String, HashMap<String, HashMap<String, f64>>>,
}

fn evaluate_read_data(
    path: &str,
    sheet: &str,
    coordinates: &[Expression],
    context: &EvaluationContext<'_>,
) -> Result<Value, String> {
    let sheet = context
        .read_data_cache
        .get(path)
        .and_then(|workbook| workbook.get(sheet))
        .ok_or_else(|| format!("readData file or worksheet is unavailable: {path}"))?;
    let values = coordinates
        .iter()
        .map(|item| {
            item.evaluate(context)?
                .as_scalar()
                .filter(|value| value.is_finite() && *value > 0.0 && value.fract() == 0.0)
                .map(|value| value as usize)
                .ok_or_else(|| "readData coordinates must be positive integers".to_string())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let (r1, c1, r2, c2) = if values.len() == 2 {
        (values[0], values[1], values[0], values[1])
    } else {
        (values[0], values[1], values[2], values[3])
    };
    if r2 < r1 || c2 < c1 {
        return Err("readData range end must not precede its start".to_string());
    }
    let cell = |row, column| {
        sheet
            .get(&format!("{row}:{column}"))
            .copied()
            .ok_or_else(|| format!("readData numeric cell is unavailable at [{row}, {column}]"))
    };
    if r1 == r2 && c1 == c2 {
        return Ok(Value::scalar(cell(r1, c1)?));
    }
    let mut data = Vec::new();
    for row in r1..=r2 {
        for column in c1..=c2 {
            data.push(cell(row, column)?);
        }
    }
    if r1 == r2 || c1 == c2 {
        Value::tensor(vec![data.len()], data)
    } else {
        Value::tensor(vec![r2 - r1 + 1, c2 - c1 + 1], data)
    }
}

#[derive(Debug, Clone, PartialEq)]
enum TokenKind {
    Number(f64),
    String(String),
    Identifier(String),
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    Power,
    LeftParen,
    RightParen,
    LeftBracket,
    RightBracket,
    LeftBrace,
    RightBrace,
    Dot,
    Comma,
    Colon,
    Less,
    Greater,
    LessOrEqual,
    GreaterOrEqual,
    Equal,
    NotEqual,
    StrictEqual,
    StrictNotEqual,
    LogicalAnd,
    LogicalOr,
    Pipeline,
    Bang,
    End,
}

#[derive(Debug, Clone, PartialEq)]
struct Token {
    kind: TokenKind,
    position: usize,
}

pub(crate) fn parse(source: &str) -> Result<Expression, String> {
    Parser::new(tokenize(source)?).parse()
}

fn tokenize(source: &str) -> Result<Vec<Token>, String> {
    let bytes = source.as_bytes();
    let mut tokens = Vec::new();
    let mut index = 0;

    while index < bytes.len() {
        let current = bytes[index] as char;
        if current.is_ascii_whitespace() {
            index += 1;
            continue;
        }

        let position = index;
        let remaining = &source[index..];
        if remaining.starts_with("===") || remaining.starts_with("!==") {
            let kind = if remaining.starts_with("===") {
                TokenKind::StrictEqual
            } else {
                TokenKind::StrictNotEqual
            };
            tokens.push(Token { kind, position });
            index += 3;
            continue;
        }
        let two_character = if remaining.starts_with("<=") {
            Some(TokenKind::LessOrEqual)
        } else if remaining.starts_with(">=") {
            Some(TokenKind::GreaterOrEqual)
        } else if remaining.starts_with("==") {
            Some(TokenKind::Equal)
        } else if remaining.starts_with("!=") {
            Some(TokenKind::NotEqual)
        } else if remaining.starts_with("&&") {
            Some(TokenKind::LogicalAnd)
        } else if remaining.starts_with("||") {
            Some(TokenKind::LogicalOr)
        } else if remaining.starts_with("|>") {
            Some(TokenKind::Pipeline)
        } else {
            None
        };
        if let Some(kind) = two_character {
            tokens.push(Token { kind, position });
            index += 2;
            continue;
        }
        let kind = match current {
            '"' => {
                index += 1;
                let start = index;
                while index < bytes.len() && bytes[index] != b'"' {
                    index += 1;
                }
                if index == bytes.len() {
                    return Err(format!("unterminated string at position {position}"));
                }
                let value = source[start..index].to_string();
                index += 1;
                TokenKind::String(value)
            }
            '+' => {
                index += 1;
                TokenKind::Plus
            }
            '-' => {
                index += 1;
                TokenKind::Minus
            }
            '*' => {
                index += 1;
                if index < bytes.len() && bytes[index] == b'*' {
                    index += 1;
                    TokenKind::Power
                } else {
                    TokenKind::Star
                }
            }
            '/' => {
                index += 1;
                TokenKind::Slash
            }
            '%' => {
                index += 1;
                TokenKind::Percent
            }
            '^' => {
                index += 1;
                TokenKind::Power
            }
            '(' => {
                index += 1;
                TokenKind::LeftParen
            }
            ')' => {
                index += 1;
                TokenKind::RightParen
            }
            '[' => {
                index += 1;
                TokenKind::LeftBracket
            }
            '{' => {
                index += 1;
                TokenKind::LeftBrace
            }
            '}' => {
                index += 1;
                TokenKind::RightBrace
            }
            '.' if !bytes.get(index + 1).is_some_and(u8::is_ascii_digit) => {
                index += 1;
                TokenKind::Dot
            }
            ']' => {
                index += 1;
                TokenKind::RightBracket
            }
            ',' => {
                index += 1;
                TokenKind::Comma
            }
            ':' => {
                index += 1;
                TokenKind::Colon
            }
            '<' => {
                index += 1;
                TokenKind::Less
            }
            '>' => {
                index += 1;
                TokenKind::Greater
            }
            '!' => {
                index += 1;
                TokenKind::Bang
            }
            '0'..='9' | '.' => {
                let start = index;
                let mut digit_count = 0;
                while index < bytes.len() && (bytes[index] as char).is_ascii_digit() {
                    digit_count += 1;
                    index += 1;
                }
                if index < bytes.len() && bytes[index] == b'.' {
                    index += 1;
                    while index < bytes.len() && (bytes[index] as char).is_ascii_digit() {
                        digit_count += 1;
                        index += 1;
                    }
                }
                if digit_count == 0 {
                    return Err(format!("invalid number at position {start}"));
                }
                if index < bytes.len() && matches!(bytes[index], b'e' | b'E') {
                    index += 1;
                    if index < bytes.len() && matches!(bytes[index], b'+' | b'-') {
                        index += 1;
                    }
                    let exponent_start = index;
                    while index < bytes.len() && (bytes[index] as char).is_ascii_digit() {
                        index += 1;
                    }
                    if exponent_start == index {
                        return Err(format!("invalid exponent at position {start}"));
                    }
                }
                let text = &source[start..index];
                let value = text
                    .parse::<f64>()
                    .map_err(|_| format!("invalid number '{text}' at position {start}"))?;
                if !value.is_finite() {
                    return Err(format!("non-finite number at position {start}"));
                }
                TokenKind::Number(value)
            }
            'A'..='Z' | 'a'..='z' | '_' | '$' => {
                let start = index;
                index += 1;
                while index < bytes.len() {
                    let character = bytes[index] as char;
                    if character.is_ascii_alphanumeric() || matches!(character, '_' | '$') {
                        index += 1;
                    } else {
                        break;
                    }
                }
                match &source[start..index] {
                    "and" => TokenKind::LogicalAnd,
                    "or" => TokenKind::LogicalOr,
                    "not" => TokenKind::Bang,
                    _ => TokenKind::Identifier(source[start..index].to_string()),
                }
            }
            _ => {
                return Err(format!(
                    "unexpected token '{current}' at position {position}"
                ))
            }
        };
        tokens.push(Token { kind, position });
    }

    tokens.push(Token {
        kind: TokenKind::End,
        position: source.len(),
    });
    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    index: usize,
}

impl Parser {
    fn new(tokens: Vec<Token>) -> Self {
        Self { tokens, index: 0 }
    }

    fn parse(mut self) -> Result<Expression, String> {
        let expression = self.parse_pipeline()?;
        if !matches!(&self.peek().kind, TokenKind::End) {
            return Err(format!(
                "unexpected token at position {}",
                self.peek().position
            ));
        }
        expression.validate_pipeline_placeholders(false)?;
        Ok(expression)
    }

    fn peek(&self) -> &Token {
        &self.tokens[self.index]
    }

    fn advance(&mut self) -> Token {
        let token = self.tokens[self.index].clone();
        self.index += 1;
        token
    }

    fn consume(&mut self, expected: &TokenKind) -> bool {
        if std::mem::discriminant(&self.peek().kind) == std::mem::discriminant(expected) {
            self.index += 1;
            true
        } else {
            false
        }
    }

    fn parse_additive(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_multiplicative()?;
        loop {
            let operator = if self.consume(&TokenKind::Plus) {
                Some(BinaryOperator::Add)
            } else if self.consume(&TokenKind::Minus) {
                Some(BinaryOperator::Subtract)
            } else {
                None
            };
            let Some(operator) = operator else {
                return Ok(left);
            };
            let right = self.parse_multiplicative()?;
            left = Expression::Binary {
                operator,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
    }

    fn parse_comparison(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_additive()?;
        loop {
            let operator = if self.consume(&TokenKind::Less) {
                Some(BinaryOperator::Less)
            } else if self.consume(&TokenKind::Greater) {
                Some(BinaryOperator::Greater)
            } else if self.consume(&TokenKind::LessOrEqual) {
                Some(BinaryOperator::LessOrEqual)
            } else if self.consume(&TokenKind::GreaterOrEqual) {
                Some(BinaryOperator::GreaterOrEqual)
            } else {
                None
            };
            let Some(operator) = operator else {
                return Ok(left);
            };
            let right = self.parse_additive()?;
            left = Expression::Binary {
                operator,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
    }

    fn parse_equality(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_comparison()?;
        loop {
            let operator = if self.consume(&TokenKind::Equal)
                || self.consume(&TokenKind::StrictEqual)
            {
                Some(BinaryOperator::Equal)
            } else if self.consume(&TokenKind::NotEqual) || self.consume(&TokenKind::StrictNotEqual)
            {
                Some(BinaryOperator::NotEqual)
            } else {
                None
            };
            let Some(operator) = operator else {
                return Ok(left);
            };
            let right = self.parse_comparison()?;
            left = Expression::Binary {
                operator,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
    }

    fn parse_logical_and(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_equality()?;
        while self.consume(&TokenKind::LogicalAnd) {
            left = Expression::Binary {
                operator: BinaryOperator::LogicalAnd,
                left: Box::new(left),
                right: Box::new(self.parse_equality()?),
            };
        }
        Ok(left)
    }

    fn parse_logical_or(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_logical_and()?;
        while self.consume(&TokenKind::LogicalOr) {
            left = Expression::Binary {
                operator: BinaryOperator::LogicalOr,
                left: Box::new(left),
                right: Box::new(self.parse_logical_and()?),
            };
        }
        Ok(left)
    }

    fn parse_pipeline(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_logical_or()?;
        while self.consume(&TokenKind::Pipeline) {
            let right = self.parse_logical_or()?;
            if !right.references_current_pipeline_placeholder() {
                return Err("pipeline right-hand expression must reference '_'".to_string());
            }
            left = Expression::Pipeline {
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_multiplicative(&mut self) -> Result<Expression, String> {
        let mut left = self.parse_unary()?;
        loop {
            let operator = if self.consume(&TokenKind::Star) {
                Some(BinaryOperator::Multiply)
            } else if self.consume(&TokenKind::Slash) {
                Some(BinaryOperator::Divide)
            } else if self.consume(&TokenKind::Percent) {
                Some(BinaryOperator::Remainder)
            } else {
                None
            };
            let Some(operator) = operator else {
                return Ok(left);
            };
            let right = self.parse_unary()?;
            left = Expression::Binary {
                operator,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
    }

    fn parse_unary(&mut self) -> Result<Expression, String> {
        if self.consume(&TokenKind::Plus) {
            return Ok(Expression::Unary {
                operator: UnaryOperator::Plus,
                argument: Box::new(self.parse_unary()?),
            });
        }
        if self.consume(&TokenKind::Minus) {
            return Ok(Expression::Unary {
                operator: UnaryOperator::Minus,
                argument: Box::new(self.parse_unary()?),
            });
        }
        if self.consume(&TokenKind::Bang) {
            return Ok(Expression::Unary {
                operator: UnaryOperator::Not,
                argument: Box::new(self.parse_unary()?),
            });
        }
        self.parse_power()
    }

    fn parse_power(&mut self) -> Result<Expression, String> {
        let left = self.parse_postfix()?;
        if !self.consume(&TokenKind::Power) {
            return Ok(left);
        }
        let right = self.parse_unary()?;
        Ok(Expression::Binary {
            operator: BinaryOperator::Power,
            left: Box::new(left),
            right: Box::new(right),
        })
    }

    fn parse_postfix(&mut self) -> Result<Expression, String> {
        let mut expression = self.parse_primary()?;
        loop {
            if self.consume(&TokenKind::LeftBracket) {
                let accessors = self.parse_accessors()?;
                expression = Expression::Access {
                    target: Box::new(expression),
                    accessors,
                };
            } else if self.consume(&TokenKind::Dot) {
                let token = self.advance();
                let TokenKind::Identifier(key) = token.kind else {
                    return Err(format!(
                        "expected a field name at position {}",
                        token.position
                    ));
                };
                expression = Expression::Member {
                    target: Box::new(expression),
                    key,
                };
            } else {
                break;
            }
        }
        Ok(expression)
    }

    fn parse_accessors(&mut self) -> Result<Vec<Accessor>, String> {
        if self.consume(&TokenKind::RightBracket) {
            return Err("empty tensor index".to_string());
        }
        let mut accessors = vec![self.parse_accessor()?];
        while self.consume(&TokenKind::Comma) {
            if matches!(&self.peek().kind, TokenKind::RightBracket) {
                return Err("empty tensor index after ','".to_string());
            }
            accessors.push(self.parse_accessor()?);
        }
        if !self.consume(&TokenKind::RightBracket) {
            return Err(format!("expected ']' at position {}", self.peek().position));
        }
        Ok(accessors)
    }

    fn parse_accessor(&mut self) -> Result<Accessor, String> {
        if self.consume(&TokenKind::Colon) {
            return self.parse_slice_tail(None);
        }
        let first = self.parse_pipeline()?;
        if !self.consume(&TokenKind::Colon) {
            return Ok(Accessor::Index(Box::new(first)));
        }
        self.parse_slice_tail(Some(Box::new(first)))
    }

    fn parse_slice_tail(&mut self, start: Option<Box<Expression>>) -> Result<Accessor, String> {
        let (end, step) = if self.consume(&TokenKind::Colon) {
            (None, self.parse_optional_slice_component()?)
        } else if self.at_accessor_end() {
            (None, None)
        } else {
            let end = Some(Box::new(self.parse_pipeline()?));
            let step = if self.consume(&TokenKind::Colon) {
                self.parse_optional_slice_component()?
            } else {
                None
            };
            (end, step)
        };
        Ok(Accessor::Slice { start, end, step })
    }

    fn parse_optional_slice_component(&mut self) -> Result<Option<Box<Expression>>, String> {
        if self.at_accessor_end() {
            Ok(None)
        } else {
            self.parse_pipeline().map(Box::new).map(Some)
        }
    }

    fn at_accessor_end(&self) -> bool {
        matches!(
            &self.peek().kind,
            TokenKind::Comma | TokenKind::RightBracket
        )
    }

    fn parse_primary(&mut self) -> Result<Expression, String> {
        let token = self.advance();
        match token.kind {
            TokenKind::Number(value) => Ok(Expression::Number(value)),
            TokenKind::Identifier(name) => {
                if !self.consume(&TokenKind::LeftParen) {
                    if name == "true" {
                        return Ok(Expression::Number(1.0));
                    }
                    if name == "false" {
                        return Ok(Expression::Number(0.0));
                    }
                    if name == "null" {
                        return Ok(Expression::Null);
                    }
                    return Ok(Expression::Identifier(name));
                }
                let mut arguments = Vec::new();
                if !self.consume(&TokenKind::RightParen) {
                    let reducer = if name == "reduce" {
                        match &self.peek().kind {
                            TokenKind::Plus => Some("+"),
                            TokenKind::Minus => Some("-"),
                            TokenKind::Star => Some("*"),
                            TokenKind::Slash => Some("/"),
                            TokenKind::Percent => Some("%"),
                            TokenKind::Power => Some("**"),
                            TokenKind::Less => Some("<"),
                            TokenKind::Greater => Some(">"),
                            TokenKind::LessOrEqual => Some("<="),
                            TokenKind::GreaterOrEqual => Some(">="),
                            TokenKind::Equal => Some("=="),
                            TokenKind::NotEqual => Some("!="),
                            TokenKind::StrictEqual => Some("==="),
                            TokenKind::StrictNotEqual => Some("!=="),
                            TokenKind::LogicalAnd => Some("&&"),
                            TokenKind::LogicalOr => Some("||"),
                            _ => None,
                        }
                    } else {
                        None
                    };
                    if let Some(operator) = reducer {
                        self.advance();
                        arguments.push(Expression::String(operator.to_string()));
                    } else {
                        arguments.push(self.parse_pipeline()?);
                    }
                    while self.consume(&TokenKind::Comma) {
                        arguments.push(self.parse_pipeline()?);
                    }
                    if !self.consume(&TokenKind::RightParen) {
                        return Err(format!("expected ')' at position {}", self.peek().position));
                    }
                }
                if name == "integral" {
                    if arguments.len() != 1 {
                        return Err("integral expects exactly 1 argument".to_string());
                    }
                    return Ok(Expression::Integral(Box::new(
                        arguments.pop().expect("one integral argument was checked"),
                    )));
                }
                if name == "readData" {
                    if arguments.len() != 4 && arguments.len() != 6 {
                        return Err("readData expects 4 or 6 arguments".to_string());
                    }
                    let Expression::String(path) = arguments.remove(0) else {
                        return Err("readData expects a string literal path".to_string());
                    };
                    let Expression::String(sheet) = arguments.remove(0) else {
                        return Err("readData expects a string literal sheet name".to_string());
                    };
                    return Ok(Expression::ReadData {
                        path,
                        sheet,
                        coordinates: arguments,
                    });
                }
                Ok(Expression::Call { name, arguments })
            }
            TokenKind::String(value) => Ok(Expression::String(value)),
            TokenKind::LeftBrace => {
                let mut entries = Vec::new();
                let mut keys = std::collections::HashSet::new();
                if !self.consume(&TokenKind::RightBrace) {
                    loop {
                        let token = self.advance();
                        let key = match token.kind {
                            TokenKind::Identifier(key) | TokenKind::String(key) => key,
                            _ => return Err("expected a record field name".to_string()),
                        };
                        if matches!(key.as_str(), "__proto__" | "prototype" | "constructor")
                            || !keys.insert(key.clone())
                        {
                            return Err(format!("invalid or duplicate record field: {key}"));
                        }
                        if !self.consume(&TokenKind::Colon) {
                            return Err("expected ':' after record field".to_string());
                        }
                        entries.push((key, self.parse_pipeline()?));
                        if !self.consume(&TokenKind::Comma) {
                            break;
                        }
                    }
                    if !self.consume(&TokenKind::RightBrace) {
                        return Err("expected '}'".to_string());
                    }
                }
                Ok(Expression::Record(entries))
            }
            TokenKind::LeftBracket => {
                if self.consume(&TokenKind::RightBracket) {
                    return Ok(Expression::Array(Vec::new()));
                }
                let mut elements = vec![self.parse_pipeline()?];
                while self.consume(&TokenKind::Comma) {
                    elements.push(self.parse_pipeline()?);
                }
                if !self.consume(&TokenKind::RightBracket) {
                    return Err(format!("expected ']' at position {}", self.peek().position));
                }
                Ok(Expression::Array(elements))
            }
            TokenKind::LeftParen => {
                let expression = self.parse_pipeline()?;
                if !self.consume(&TokenKind::RightParen) {
                    return Err(format!("expected ')' at position {}", self.peek().position));
                }
                Ok(expression)
            }
            TokenKind::End => Err("unexpected end of expression".to_string()),
            _ => Err(format!("unexpected token at position {}", token.position)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn evaluate(source: &str) -> f64 {
        let values = HashMap::new();
        let local_functions = HashMap::new();
        parse(source)
            .expect("expression should parse")
            .evaluate(&EvaluationContext {
                values: &values,
                time: 0.0,
                t0: 0.0,
                t1: 10.0,
                dt: 1.0,
                self_value: None,
                allow_integral: false,
                local_values: None,
                local_functions: &local_functions,
                local_function_stack: &[],
                random: None,
                units: crate::unit::empty_units(),
                time_unit: crate::unit::dimensionless_ref(),
                check_units: true,
                read_data_cache: &HashMap::new(),
            })
            .expect("expression should evaluate")
            .as_scalar()
            .expect("expression should be scalar")
    }

    #[test]
    fn precedence_matches_stgraphx_for_signs_and_powers() {
        assert_eq!(evaluate("-2^2 + 2^3^2"), 508.0);
        assert_eq!(evaluate("2^-2"), 0.25);
    }

    #[test]
    fn scientific_notation_is_supported() {
        assert_eq!(evaluate("1.5e2 + .5"), 150.5);
    }

    #[test]
    fn comparisons_logic_and_scalar_conditionals_are_supported() {
        assert_eq!(evaluate("1 < 2 and not false"), 1.0);
        assert_eq!(evaluate("3 == 4 or 5 >= 5"), 1.0);
        assert_eq!(evaluate("if(1,42,unsupported())"), 42.0);
        assert_eq!(evaluate("-3 % 2"), 1.0);
    }

    #[test]
    fn pipelines_evaluate_once_with_lexical_placeholders() {
        let values = HashMap::new();
        let local_functions = HashMap::new();
        let context = EvaluationContext {
            values: &values,
            time: 0.0,
            t0: 0.0,
            t1: 10.0,
            dt: 1.0,
            self_value: None,
            allow_integral: false,
            local_values: None,
            local_functions: &local_functions,
            local_function_stack: &[],
            random: None,
            units: crate::unit::empty_units(),
            time_unit: crate::unit::dimensionless_ref(),
            check_units: true,
            read_data_cache: &HashMap::new(),
        };
        let evaluate_value = |source: &str| {
            parse(source)
                .expect("pipeline should parse")
                .evaluate(&context)
                .expect("pipeline should evaluate")
        };

        assert_eq!(evaluate_value("3 |> _ + 1"), Value::scalar(4.0));
        assert_eq!(evaluate_value("3 |> _ + 1 |> _ * 2"), Value::scalar(8.0));
        assert_eq!(evaluate_value("[1,2,3] |> _[0] + _[2]"), Value::scalar(4.0));
        assert_eq!(evaluate_value("[1,2,3] |> sum(_)"), Value::scalar(6.0));
        assert_eq!(
            evaluate_value("[-2,1,3] |> if(_ > 0, _, 0)"),
            Value::tensor(vec![3], vec![0.0, 1.0, 3.0]).expect("tensor should be valid"),
        );
        assert_eq!(evaluate_value("3 |> _ + (5 |> _ * 2)"), Value::scalar(13.0));
        assert_eq!(
            evaluate_value("[1,2,3] |> map($value * 2, _)"),
            Value::tensor(vec![3], vec![2.0, 4.0, 6.0]).expect("tensor should be valid"),
        );

        let random = RandomGenerator::new(Some(123));
        let random_result = parse("rand() |> _ - _")
            .expect("random pipeline should parse")
            .evaluate(&EvaluationContext {
                random: Some(&random),
                ..context
            })
            .expect("random pipeline should evaluate");
        assert_eq!(random_result, Value::scalar(0.0));
        assert!(parse("_ + 1").is_err());
        assert!(parse("3 |>").is_err());
        assert!(parse("3 |> 4").is_err());
        assert!(parse("3 |> (5 |> _)").is_err());
    }

    #[test]
    fn references_are_collected_deterministically() {
        let expression = parse("beta + alpha * beta").expect("expression should parse");
        assert_eq!(
            expression.references().into_iter().collect::<Vec<_>>(),
            vec!["alpha".to_string(), "beta".to_string()]
        );
    }

    #[test]
    fn generated_array_indices_are_local_references() {
        let expression = parse("array(n,values[$0]+external)").expect("expression should parse");
        assert_eq!(
            expression.references().into_iter().collect::<Vec<_>>(),
            vec![
                "external".to_string(),
                "n".to_string(),
                "values".to_string(),
            ]
        );
    }

    #[test]
    fn array_iteration_values_and_indices_are_local_references() {
        let expression =
            parse("map($value+$0+external,filter($value>$1,source))+count($value>limit,values)")
                .expect("expression should parse");
        assert_eq!(
            expression.references().into_iter().collect::<Vec<_>>(),
            vec![
                "external".to_string(),
                "limit".to_string(),
                "source".to_string(),
                "values".to_string(),
            ]
        );
    }

    #[test]
    fn generated_arrays_support_numeric_dimensions() {
        let values = HashMap::new();
        let local_functions = HashMap::new();
        let evaluate_array = |source: &str| {
            parse(source)
                .expect("expression should parse")
                .evaluate(&EvaluationContext {
                    values: &values,
                    time: 0.0,
                    t0: 0.0,
                    t1: 1.0,
                    dt: 1.0,
                    self_value: None,
                    allow_integral: false,
                    local_values: None,
                    local_functions: &local_functions,
                    local_function_stack: &[],
                    random: None,
                    units: crate::unit::empty_units(),
                    time_unit: crate::unit::dimensionless_ref(),
                    check_units: true,
                    read_data_cache: &HashMap::new(),
                })
                .expect("array should evaluate")
        };

        assert_eq!(
            evaluate_array("array(3,$0)"),
            Value::tensor(vec![3], vec![0.0, 1.0, 2.0]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate_array("array(2,3,$0+$1)"),
            Value::tensor(vec![2, 3], vec![0.0, 1.0, 2.0, 1.0, 2.0, 3.0])
                .expect("tensor should be valid")
        );
        assert!(parse("array([2,4],$0)")
            .expect("expression should parse")
            .evaluate(&EvaluationContext {
                values: &values,
                time: 0.0,
                t0: 0.0,
                t1: 1.0,
                dt: 1.0,
                self_value: None,
                allow_integral: false,
                local_values: None,
                local_functions: &local_functions,
                local_function_stack: &[],
                random: None,
                units: crate::unit::empty_units(),
                time_unit: crate::unit::dimensionless_ref(),
                check_units: true,
                read_data_cache: &HashMap::new(),
            })
            .is_err());
    }

    #[test]
    fn state_context_and_euler_integral_are_supported() {
        let values = HashMap::from([("rate".to_string(), Value::scalar(2.0))]);
        let self_value = Value::scalar(3.0);
        let local_functions = HashMap::new();
        let expression = parse("integral(rate)+time+this").expect("expression should parse");
        let value = expression
            .evaluate(&EvaluationContext {
                values: &values,
                time: 0.5,
                t0: 0.0,
                t1: 1.0,
                dt: 0.25,
                self_value: Some(&self_value),
                allow_integral: true,
                local_values: None,
                local_functions: &local_functions,
                local_function_stack: &[],
                random: None,
                units: crate::unit::empty_units(),
                time_unit: crate::unit::dimensionless_ref(),
                check_units: true,
                read_data_cache: &HashMap::new(),
            })
            .expect("state expression should evaluate");

        assert_eq!(value.as_scalar(), Some(7.0));
        assert!(expression.uses_integral());
        assert!(expression.uses_identifier("this"));
    }

    #[test]
    fn array_literals_and_broadcast_arithmetic_are_supported() {
        let values = HashMap::new();
        let local_functions = HashMap::new();
        let expression = parse("[1,2]*2+[[10,20],[30,40]]").expect("expression should parse");
        let error = expression
            .evaluate(&EvaluationContext {
                values: &values,
                time: 0.0,
                t0: 0.0,
                t1: 1.0,
                dt: 1.0,
                self_value: None,
                allow_integral: false,
                local_values: None,
                local_functions: &local_functions,
                local_function_stack: &[],
                random: None,
                units: crate::unit::empty_units(),
                time_unit: crate::unit::dimensionless_ref(),
                check_units: true,
                read_data_cache: &HashMap::new(),
            })
            .expect_err("mismatched shapes should fail");

        assert_eq!(error, "operator arguments must have matching shapes");

        let vector = parse("[1,2]*2+10")
            .expect("expression should parse")
            .evaluate(&EvaluationContext {
                values: &values,
                time: 0.0,
                t0: 0.0,
                t1: 1.0,
                dt: 1.0,
                self_value: None,
                allow_integral: false,
                local_values: None,
                local_functions: &local_functions,
                local_function_stack: &[],
                random: None,
                units: crate::unit::empty_units(),
                time_unit: crate::unit::dimensionless_ref(),
                check_units: true,
                read_data_cache: &HashMap::new(),
            })
            .expect("vector expression should evaluate");
        assert_eq!(
            vector
                .as_tensor()
                .expect("result should be a tensor")
                .elements(),
            &[12.0, 14.0]
        );
    }
}
