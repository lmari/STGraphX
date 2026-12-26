// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use crate::random::RandomGenerator;
use crate::value::Value;

pub(crate) fn is_supported(name: &str) -> bool {
    matches!(
        name,
        "array"
            | "reduce"
            | "argmax"
            | "argmin"
            | "append"
            | "bernoulli"
            | "binomial"
            | "remove"
            | "removeAt"
            | "filter"
            | "flatten"
            | "transpose"
            | "indicesWhere"
            | "map"
            | "abs"
            | "acos"
            | "asin"
            | "atan"
            | "atan2"
            | "ceil"
            | "choice"
            | "cos"
            | "cosh"
            | "exp"
            | "exponential"
            | "floor"
            | "log"
            | "linearRegression"
            | "sign"
            | "sin"
            | "sinh"
            | "spline"
            | "sqrt"
            | "tan"
            | "tanh"
            | "trunc"
            | "int"
            | "pow"
            | "pos"
            | "piecewise"
            | "polynomialRegression"
            | "poisson"
            | "range"
            | "round"
            | "row"
            | "col"
            | "correlation"
            | "coords"
            | "nrows"
            | "ncols"
            | "neighbors"
            | "setRow"
            | "setCol"
            | "appendRow"
            | "removeRow"
            | "resize"
            | "frequency"
            | "gaussian"
            | "grid"
            | "rand"
            | "randInt"
            | "setAt"
            | "set"
            | "shuffle"
            | "sort"
            | "stdev"
            | "min"
            | "max"
            | "median"
            | "mode"
            | "sum"
            | "average"
            | "count"
            | "size"
            | "union"
            | "intersection"
            | "uniform"
    )
}

pub(crate) fn evaluate(
    name: &str,
    arguments: &[Value],
    random: Option<&RandomGenerator>,
) -> Result<Value, String> {
    if arguments
        .iter()
        .any(|value| matches!(value, Value::List(_)))
        || (matches!(name, "append" | "setAt")
            && arguments
                .iter()
                .any(|value| matches!(value, Value::Record(_))))
    {
        return evaluate_list_function(name, arguments);
    }
    if arguments
        .iter()
        .any(|value| matches!(value, Value::Record(_)))
    {
        return Err(format!("{name} does not accept a record"));
    }
    match name {
        "array" => Err("array requires an expression body".to_string()),
        "argmax" => extremum_index(arguments, true, "argmax"),
        "argmin" => extremum_index(arguments, false, "argmin"),
        "filter" => Err("filter requires an expression body".to_string()),
        "map" => Err("map requires an expression body".to_string()),
        "append" => append(arguments),
        "bernoulli" => bernoulli(arguments, random),
        "binomial" => binomial(arguments, random),
        "remove" => remove(arguments),
        "removeAt" => remove_at(arguments),
        "flatten" => flatten(arguments),
        "transpose" => transpose(arguments),
        "indicesWhere" => indices_where(arguments),
        "abs" => unary(name, arguments, f64::abs),
        "acos" => unary(name, arguments, f64::acos),
        "asin" => unary(name, arguments, f64::asin),
        "atan" => unary(name, arguments, f64::atan),
        "atan2" => binary(name, arguments, f64::atan2),
        "ceil" => unary(name, arguments, f64::ceil),
        "choice" => choice(arguments, random),
        "cos" => unary(name, arguments, f64::cos),
        "cosh" => unary(name, arguments, f64::cosh),
        "exp" => unary(name, arguments, f64::exp),
        "exponential" => exponential(arguments, random),
        "floor" => unary(name, arguments, f64::floor),
        "log" => logarithm(arguments),
        "linearRegression" => regression(arguments, Some(1)),
        "sign" => unary(name, arguments, f64::signum),
        "sin" => unary(name, arguments, f64::sin),
        "sinh" => unary(name, arguments, f64::sinh),
        "spline" => spline(arguments),
        "sqrt" => unary(name, arguments, f64::sqrt),
        "tan" => unary(name, arguments, f64::tan),
        "tanh" => unary(name, arguments, f64::tanh),
        "trunc" | "int" => unary(name, arguments, f64::trunc),
        "pow" => binary(name, arguments, f64::powf),
        "pos" => unary(name, arguments, |value| value.max(0.0)),
        "piecewise" => piecewise(arguments),
        "polynomialRegression" => regression(arguments, None),
        "poisson" => poisson(arguments, random),
        "range" => numeric_range(arguments),
        "round" => unary(name, arguments, |value| (value + 0.5).floor()),
        "row" => matrix_row(arguments),
        "col" => matrix_column(arguments),
        "correlation" => correlation(arguments),
        "coords" => coords(arguments),
        "nrows" => matrix_dimension(arguments, 0, "nrows"),
        "ncols" => matrix_dimension(arguments, 1, "ncols"),
        "neighbors" => matrix_neighbors(arguments),
        "setRow" => set_matrix_row(arguments),
        "setCol" => set_matrix_column(arguments),
        "appendRow" => append_matrix_row(arguments),
        "removeRow" => remove_matrix_row(arguments),
        "resize" => resize(arguments),
        "frequency" => frequency(arguments),
        "gaussian" => gaussian(arguments, random),
        "grid" => grid(arguments),
        "rand" => random_float(arguments, random),
        "randInt" => random_integer(arguments, random),
        "setAt" => set_at(arguments),
        "set" => set(arguments),
        "shuffle" => shuffle(arguments, random),
        "sort" => sort(arguments),
        "stdev" => reduce_stdev(arguments),
        "min" => variadic(name, arguments, f64::min),
        "max" => variadic(name, arguments, f64::max),
        "median" => reduce_median(arguments),
        "mode" => reduce_mode(arguments),
        "sum" => reduce_sum(arguments),
        "average" => reduce_average(arguments),
        "count" => reduce_count(arguments),
        "size" => size(arguments),
        "union" => union(arguments),
        "intersection" => intersection(arguments),
        "uniform" => uniform(arguments, random),
        _ => Err(format!("unsupported function '{name}'")),
    }
}

fn evaluate_list_function(name: &str, arguments: &[Value]) -> Result<Value, String> {
    fn items(value: &Value) -> Result<Vec<Value>, String> {
        match value {
            Value::List(values) => Ok(values.clone()),
            Value::Tensor(tensor) if tensor.rank() == 1 => Ok(tensor
                .elements()
                .iter()
                .copied()
                .map(Value::scalar)
                .collect()),
            _ => Err("expected a vector".to_string()),
        }
    }
    match (name, arguments) {
        ("size", [Value::List(values)]) | ("size", [Value::List(values), Value::Null]) => {
            list_size(values, None)
        }
        ("size", [Value::List(values), Value::Scalar(axis)]) => list_size(values, Some(*axis)),
        ("append", values) if values.len() >= 2 => {
            if matches!(values[0], Value::Record(_) | Value::Scalar(_))
                && !matches!(values[1], Value::List(_) | Value::Tensor(_))
            {
                return Err("append expects a vector or matrix as first argument, or a scalar followed by a vector".to_string());
            }
            let mut result = match &values[0] {
                Value::List(_) | Value::Tensor(_) => items(&values[0])?,
                Value::Record(_) | Value::Scalar(_) => vec![values[0].clone()],
                _ => return Err("append expects a vector".to_string()),
            };
            for value in &values[1..] {
                match value {
                    Value::List(_) | Value::Tensor(_) => result.extend(items(value)?),
                    _ => result.push(value.clone()),
                }
            }
            Ok(Value::List(result))
        }
        ("remove", [Value::List(values), Value::Scalar(count)])
        | ("remove", [Value::Scalar(count), Value::List(values)]) => {
            if !count.is_finite() || *count < 0.0 || count.fract() != 0.0 {
                return Err("remove must be a non-negative integer".to_string());
            }
            let count = (*count as usize).min(values.len());
            let from_start = matches!(arguments[0], Value::Scalar(_));
            Ok(Value::List(if from_start {
                values[count..].to_vec()
            } else {
                values[..values.len() - count].to_vec()
            }))
        }
        ("setAt", [Value::List(values), Value::Scalar(index), replacement]) => {
            let mut result = values.clone();
            let index = function_index(*index, result.len(), "setAt")?;
            result[index] = replacement.clone();
            Ok(Value::List(result))
        }
        ("setAt", [Value::Tensor(tensor), Value::Scalar(index), replacement])
            if tensor.rank() == 1 =>
        {
            let mut result = items(&arguments[0])?;
            let index = function_index(*index, result.len(), "setAt")?;
            result[index] = replacement.clone();
            Ok(Value::List(result))
        }
        ("removeAt", [Value::List(values), Value::Scalar(index)]) => {
            let mut result = values.clone();
            let index = function_index(*index, result.len(), "removeAt")?;
            result.remove(index);
            Ok(Value::List(result))
        }
        _ => Err(format!("{name} does not support arrays of records")),
    }
}

fn list_size(values: &[Value], axis: Option<f64>) -> Result<Value, String> {
    let length = |value: &Value| match value {
        Value::List(items) => Some(items.len()),
        Value::Tensor(tensor) => Some(tensor.shape()[0]),
        _ => None,
    };
    let matrix = !values.is_empty() && values.iter().all(|row| length(row).is_some());
    if !matrix {
        return match axis {
            None | Some(0.0) => Ok(Value::scalar(values.len() as f64)),
            _ => Err("size axis for vectors must be 0".to_string()),
        };
    }
    let columns = length(&values[0]).expect("matrix row must have a length");
    if values.iter().any(|row| length(row) != Some(columns)) {
        return Err("size expects a rectangular matrix".to_string());
    }
    match axis {
        None => Value::tensor(vec![2], vec![values.len() as f64, columns as f64]),
        Some(0.0) => Ok(Value::scalar(values.len() as f64)),
        Some(1.0) => Ok(Value::scalar(columns as f64)),
        _ => Err("size axis for matrices must be 0 or 1".to_string()),
    }
}

fn coords(arguments: &[Value]) -> Result<Value, String> {
    if !(1..=2).contains(&arguments.len()) {
        return Err("coords expects a matrix and an optional scalar value".to_string());
    }
    let matrix = arguments[0]
        .as_tensor()
        .filter(|tensor| tensor.rank() == 2)
        .ok_or_else(|| "coords expects a matrix".to_string())?;
    let target = match arguments.get(1) {
        Some(value) => Some(
            value
                .as_scalar()
                .ok_or_else(|| "coords target must be a scalar".to_string())?,
        ),
        None => None,
    };
    let columns = matrix.shape()[1];
    let mut values = Vec::new();
    for (index, value) in matrix.elements().iter().enumerate() {
        if target.map_or(*value != 0.0, |target| *value == target) {
            values.extend([(index / columns) as f64, (index % columns) as f64]);
        }
    }
    Value::tensor(vec![values.len() / 2, 2], values)
}

fn grid(arguments: &[Value]) -> Result<Value, String> {
    match arguments {
        [rows, columns] => grid_with_options(rows, columns, None, "error", None),
        [rows, columns, size] => grid_with_options(rows, columns, Some(size), "error", None),
        _ => Err(
            "grid expects row and column vectors and an optional [rows, columns] size".to_string(),
        ),
    }
}

pub(crate) fn grid_with_options(
    rows_value: &Value,
    columns_value: &Value,
    explicit_size: Option<&Value>,
    collision_mode: &str,
    type_values: Option<&Value>,
) -> Result<Value, String> {
    let rows = numeric_vector(rows_value, "grid")?;
    let columns = numeric_vector(columns_value, "grid")?;
    if rows.len() != columns.len() {
        return Err("grid expects row and column vectors with the same length".to_string());
    }
    let coordinates = rows
        .iter()
        .zip(columns)
        .map(|(row, column)| Ok((grid_dimension(*row)?, grid_dimension(*column)?)))
        .collect::<Result<Vec<_>, String>>()?;
    let inferred_rows = coordinates
        .iter()
        .map(|(row, _)| row + 1)
        .max()
        .unwrap_or(0);
    let inferred_columns = coordinates
        .iter()
        .map(|(_, column)| column + 1)
        .max()
        .unwrap_or(0);
    let (row_count, column_count) = match explicit_size {
        Some(size) => {
            let size = numeric_vector(size, "grid explicit size")?;
            if size.len() != 2 {
                return Err("grid explicit size expects [rows, columns]".to_string());
            }
            (grid_dimension(size[0])?, grid_dimension(size[1])?)
        }
        None => (inferred_rows, inferred_columns),
    };
    if inferred_rows > row_count || inferred_columns > column_count {
        return Err("grid coordinates exceed explicit matrix size".to_string());
    }
    let types = match type_values {
        Some(value) => match value {
            Value::Scalar(value) => vec![*value; coordinates.len()],
            Value::Tensor(tensor)
                if tensor.rank() == 1 && tensor.elements().len() == coordinates.len() =>
            {
                tensor.elements().to_vec()
            }
            Value::Tensor(_) => {
                return Err(
                    "grid expects type vector with the same length as row and column vectors"
                        .to_string(),
                )
            }
            Value::Null | Value::Record(_) | Value::List(_) => {
                return Err("grid type values must be numeric".to_string())
            }
        },
        None => vec![1.0; coordinates.len()],
    };
    if !matches!(collision_mode, "error" | "first" | "last" | "sum") {
        return Err("grid collision mode must be 'error', 'first', 'last', or 'sum'".to_string());
    }
    let mut values = vec![0.0; row_count * column_count];
    let mut occupied = vec![false; row_count * column_count];
    for ((row, column), next_value) in coordinates.into_iter().zip(types) {
        let index = row * column_count + column;
        if occupied[index] {
            match collision_mode {
                "error" => return Err(format!("grid collision at [{row}, {column}]")),
                "first" => continue,
                "last" => values[index] = next_value,
                "sum" => values[index] += next_value,
                _ => unreachable!("collision mode was validated"),
            }
        } else {
            occupied[index] = true;
            values[index] = next_value;
        }
    }
    Value::tensor(vec![row_count, column_count], values)
}

fn numeric_vector<'a>(value: &'a Value, name: &str) -> Result<&'a [f64], String> {
    value
        .as_tensor()
        .filter(|tensor| {
            tensor.rank() == 1 && tensor.elements().iter().all(|value| value.is_finite())
        })
        .map(|tensor| tensor.elements())
        .ok_or_else(|| format!("{name} expects a numeric vector"))
}

fn grid_dimension(value: f64) -> Result<usize, String> {
    if value.is_finite() && value >= 0.0 && value.fract() == 0.0 {
        Ok(value as usize)
    } else {
        Err("grid expects non-negative integer coordinates and dimensions".to_string())
    }
}

fn regression(arguments: &[Value], fixed_degree: Option<usize>) -> Result<Value, String> {
    if (fixed_degree.is_some() && arguments.len() != 2)
        || (fixed_degree.is_none() && !(2..=3).contains(&arguments.len()))
    {
        return Err("regression expects two numeric vectors and an optional degree".to_string());
    }
    let x = numeric_vector(&arguments[0], "regression")?;
    let y = numeric_vector(&arguments[1], "regression")?;
    if x.is_empty() || x.len() != y.len() {
        return Err("regression expects two non-empty numeric vectors of equal length".to_string());
    }
    let degree = match fixed_degree {
        Some(degree) => degree,
        None => arguments[2].as_scalar().filter(|value| value.is_finite() && *value >= 0.0 && value.fract() == 0.0).map(|value| value as usize).ok_or_else(|| "regression degree must be a non-negative integer smaller than the number of observations".to_string())?,
    };
    if degree >= x.len() {
        return Err("regression degree must be a non-negative integer smaller than the number of observations".to_string());
    }
    let width = degree + 1;
    let minimum = x.iter().copied().fold(f64::INFINITY, f64::min);
    let maximum = x.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let center = minimum / 2.0 + maximum / 2.0;
    let scale = (minimum - center)
        .abs()
        .max((maximum - center).abs())
        .max(1.0);
    let z = x
        .iter()
        .map(|value| (value - center) / scale)
        .collect::<Vec<_>>();
    let y_scale = y.iter().copied().map(f64::abs).fold(0.0, f64::max).max(1.0);
    let normalized_y = y.iter().map(|value| value / y_scale).collect::<Vec<_>>();
    let mut matrix = z
        .iter()
        .map(|value| {
            let mut row = vec![1.0; width];
            for power in 1..width {
                row[power] = row[power - 1] * value;
            }
            row
        })
        .collect::<Vec<_>>();
    let mut rhs = normalized_y.clone();
    let tolerance = 16.0 * f64::EPSILON * x.len().max(width) as f64 * (x.len() as f64).sqrt();
    for column in 0..width {
        let norm = (column..x.len())
            .map(|row| matrix[row][column].powi(2))
            .sum::<f64>()
            .sqrt();
        if norm <= tolerance {
            return Err("regression requires enough distinct x values and a numerically independent polynomial basis".to_string());
        }
        let diagonal = if matrix[column][column] >= 0.0 {
            -norm
        } else {
            norm
        };
        let mut reflector = (column..x.len())
            .map(|row| matrix[row][column])
            .collect::<Vec<_>>();
        reflector[0] -= diagonal;
        let squared_norm = reflector.iter().map(|value| value * value).sum::<f64>();
        for target in (column + 1..width).collect::<Vec<_>>() {
            let dot = reflector
                .iter()
                .enumerate()
                .map(|(index, value)| value * matrix[column + index][target])
                .sum::<f64>();
            let factor = 2.0 * dot / squared_norm;
            for (index, value) in reflector.iter().enumerate() {
                matrix[column + index][target] -= factor * value;
            }
        }
        let dot = reflector
            .iter()
            .enumerate()
            .map(|(index, value)| value * rhs[column + index])
            .sum::<f64>();
        let factor = 2.0 * dot / squared_norm;
        for (index, value) in reflector.iter().enumerate() {
            rhs[column + index] -= factor * value;
        }
        matrix[column][column] = diagonal;
    }
    let mut scaled = vec![0.0; width];
    for row in (0..width).rev() {
        let rest = (row + 1..width)
            .map(|column| matrix[row][column] * scaled[column])
            .sum::<f64>();
        scaled[row] = (rhs[row] - rest) / matrix[row][row];
    }
    let fitted = z
        .iter()
        .map(|value| {
            (0..width)
                .rev()
                .fold(0.0, |result, power| result * value + scaled[power])
        })
        .collect::<Vec<_>>();
    let mut coefficients = vec![scaled[degree] * y_scale];
    for power in (0..degree).rev() {
        let mut next = vec![0.0; coefficients.len() + 1];
        for (index, coefficient) in coefficients.iter().enumerate() {
            let slope = coefficient / scale;
            next[index] -= slope * center;
            next[index + 1] += slope;
        }
        next[0] += scaled[power] * y_scale;
        coefficients = next;
    }
    let mean = normalized_y.iter().sum::<f64>() / x.len() as f64;
    let residual = normalized_y
        .iter()
        .zip(&fitted)
        .map(|(value, fitted)| (value - fitted).powi(2))
        .sum::<f64>();
    let total = normalized_y
        .iter()
        .map(|value| (value - mean).powi(2))
        .sum::<f64>();
    let r_squared = if y.iter().all(|value| *value == y[0]) {
        1.0
    } else {
        (1.0 - residual / total).clamp(0.0, 1.0)
    };
    coefficients.extend([r_squared, (residual / x.len() as f64).sqrt() * y_scale]);
    Value::tensor(vec![coefficients.len()], coefficients)
}

fn extremum_index(arguments: &[Value], prefer_greater: bool, name: &str) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err(format!("{name} expects exactly one vector or matrix"));
    }
    let tensor = arguments[0]
        .as_tensor()
        .filter(|tensor| matches!(tensor.rank(), 1 | 2) && !tensor.elements().is_empty())
        .ok_or_else(|| format!("{name} expects a non-empty numeric vector or matrix"))?;
    if !tensor.elements().iter().all(|value| value.is_finite()) {
        return Err(format!(
            "{name} expects a non-empty numeric vector or matrix"
        ));
    }
    let mut best_index = 0usize;
    for (index, value) in tensor.elements().iter().enumerate().skip(1) {
        let best = tensor.elements()[best_index];
        if if prefer_greater {
            *value > best
        } else {
            *value < best
        } {
            best_index = index;
        }
    }
    match tensor.shape() {
        [_] => Ok(Value::scalar(best_index as f64)),
        [_, columns] => Value::tensor(
            vec![2],
            vec![(best_index / columns) as f64, (best_index % columns) as f64],
        ),
        _ => unreachable!("rank was validated"),
    }
}

fn sort(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("sort expects exactly one vector".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .filter(|tensor| tensor.rank() == 1)
        .ok_or_else(|| "sort expects a numeric vector".to_string())?;
    let mut values = tensor.elements().to_vec();
    values.sort_by(f64::total_cmp);
    Value::tensor(vec![values.len()], values)
}

fn random_generator(random: Option<&RandomGenerator>) -> Result<&RandomGenerator, String> {
    random.ok_or_else(|| "random functions require execution.randomSeed".to_string())
}

fn correlation(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err(
            "correlation expects two numeric vectors of equal length with at least two values"
                .to_string(),
        );
    }
    let vector = |value: &Value| {
        value
            .as_tensor()
            .filter(|tensor| tensor.rank() == 1 && tensor.elements().len() >= 2)
            .filter(|tensor| tensor.elements().iter().all(|item| item.is_finite()))
            .map(|tensor| tensor.elements().to_vec())
            .ok_or_else(|| {
                "correlation expects two numeric vectors of equal length with at least two values"
                    .to_string()
            })
    };
    let left = vector(&arguments[0])?;
    let right = vector(&arguments[1])?;
    if left.len() != right.len() {
        return Err(
            "correlation expects two numeric vectors of equal length with at least two values"
                .to_string(),
        );
    }
    let normalized = |values: &[f64]| -> Result<Vec<f64>, String> {
        let scale = values
            .iter()
            .fold(0.0f64, |largest, value| largest.max(value.abs()));
        if scale == 0.0 {
            return Err("correlation requires non-constant vectors".to_string());
        }
        let origin = values[0] / scale;
        let offsets = values
            .iter()
            .map(|value| value / scale - origin)
            .collect::<Vec<_>>();
        let mean = offsets.iter().sum::<f64>() / offsets.len() as f64;
        let deviations = offsets
            .into_iter()
            .map(|value| value - mean)
            .collect::<Vec<_>>();
        let norm = deviations
            .iter()
            .fold(0.0f64, |length, value| length.hypot(*value));
        if norm == 0.0 {
            return Err("correlation requires non-constant vectors".to_string());
        }
        Ok(deviations.into_iter().map(|value| value / norm).collect())
    };
    let left = normalized(&left)?;
    let right = normalized(&right)?;
    let result = left
        .iter()
        .zip(right)
        .map(|(left, right)| left * right)
        .sum::<f64>()
        .clamp(-1.0, 1.0);
    Ok(Value::scalar(result))
}

fn piecewise(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 3 {
        return Err("piecewise expects cx, cy, and x".to_string());
    }
    let (cx, cy) = signal_control_points(&arguments[0], &arguments[1], "piecewise")?;
    Ok(arguments[2].unary(|value| {
        if value <= cx[0] {
            return cy[0];
        }
        if value >= cx[cx.len() - 1] {
            return cy[cy.len() - 1];
        }
        let index = cx
            .windows(2)
            .position(|segment| value >= segment[0] && value <= segment[1])
            .expect("interior value must belong to a control-point segment");
        let fraction = (value - cx[index]) / (cx[index + 1] - cx[index]);
        cy[index] + fraction * (cy[index + 1] - cy[index])
    }))
}

fn spline(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 3 {
        return Err("spline expects cx, cy, and x".to_string());
    }
    let (cx, cy) = signal_control_points(&arguments[0], &arguments[1], "spline")?;
    let second = natural_spline_second_derivatives(cx, cy);
    Ok(arguments[2].unary(|value| {
        if value <= cx[0] {
            return cy[0];
        }
        if value >= cx[cx.len() - 1] {
            return cy[cy.len() - 1];
        }
        let index = cx
            .windows(2)
            .position(|segment| value >= segment[0] && value <= segment[1])
            .expect("interior value must belong to a control-point segment");
        let width = cx[index + 1] - cx[index];
        let left = (cx[index + 1] - value) / width;
        let right = (value - cx[index]) / width;
        left * cy[index]
            + right * cy[index + 1]
            + ((left.powi(3) - left) * second[index] + (right.powi(3) - right) * second[index + 1])
                * width.powi(2)
                / 6.0
    }))
}

fn natural_spline_second_derivatives(cx: &[f64], cy: &[f64]) -> Vec<f64> {
    let size = cx.len();
    let mut lower = vec![0.0; size];
    let mut diagonal = vec![0.0; size];
    let mut upper = vec![0.0; size];
    let mut right = vec![0.0; size];
    diagonal[0] = 1.0;
    diagonal[size - 1] = 1.0;
    for index in 1..size - 1 {
        let left_width = cx[index] - cx[index - 1];
        let right_width = cx[index + 1] - cx[index];
        lower[index] = left_width;
        diagonal[index] = 2.0 * (left_width + right_width);
        upper[index] = right_width;
        right[index] = 6.0
            * ((cy[index + 1] - cy[index]) / right_width
                - (cy[index] - cy[index - 1]) / left_width);
    }
    for index in 1..size {
        let factor = lower[index] / diagonal[index - 1];
        diagonal[index] -= factor * upper[index - 1];
        right[index] -= factor * right[index - 1];
    }
    let mut second = vec![0.0; size];
    second[size - 1] = right[size - 1] / diagonal[size - 1];
    for index in (0..size - 1).rev() {
        second[index] = (right[index] - upper[index] * second[index + 1]) / diagonal[index];
    }
    second
}

fn signal_control_points<'a>(
    cx: &'a Value,
    cy: &'a Value,
    name: &str,
) -> Result<(&'a [f64], &'a [f64]), String> {
    let vector = |value: &'a Value| {
        value
            .as_tensor()
            .filter(|tensor| tensor.rank() == 1 && tensor.elements().len() >= 2)
            .filter(|tensor| tensor.elements().iter().all(|item| item.is_finite()))
            .map(|tensor| tensor.elements())
            .ok_or_else(|| {
                format!("{name} expects two numeric vectors of the same length, with at least two points")
            })
    };
    let cx = vector(cx)?;
    let cy = vector(cy)?;
    if cx.len() != cy.len() {
        return Err(format!(
            "{name} expects two numeric vectors of the same length, with at least two points"
        ));
    }
    if cx.windows(2).any(|pair| pair[1] <= pair[0]) {
        return Err(format!("{name} expects strictly increasing cx values"));
    }
    Ok((cx, cy))
}

fn random_bounds(arguments: &[Value], name: &str) -> Result<(f64, f64), String> {
    if arguments.len() > 2 {
        return Err(format!("{name} expects 0, 1, or 2 arguments"));
    }
    let scalar = |value: &Value| {
        value
            .as_scalar()
            .filter(|number| number.is_finite())
            .ok_or_else(|| format!("{name} expects finite numeric bounds"))
    };
    match arguments {
        [] => Ok((0.0, 1.0)),
        [maximum] => Ok((0.0, scalar(maximum)?)),
        [minimum, maximum] => Ok((scalar(minimum)?, scalar(maximum)?)),
        _ => unreachable!("random arity was validated"),
    }
}

fn random_float(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (minimum, maximum) = random_bounds(arguments, "rand")?;
    let sample = random_generator(random)?.next()?;
    Ok(Value::scalar(minimum + sample * (maximum - minimum)))
}

fn random_integer(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    if !(1..=2).contains(&arguments.len()) {
        return Err("randInt expects 1 or 2 arguments".to_string());
    }
    let (minimum, maximum) = random_bounds(arguments, "randInt")?;
    let minimum = minimum.ceil();
    let maximum = maximum.floor();
    if maximum < minimum {
        return Err("randInt expects min <= max".to_string());
    }
    let sample = random_generator(random)?.next()?;
    Ok(Value::scalar(
        (sample * (maximum - minimum + 1.0)).floor() + minimum,
    ))
}

fn uniform(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (minimum, maximum, value, mode) = uniform_arguments(arguments)?;
    if maximum <= minimum {
        return Err("uniform max must be > min".to_string());
    }
    let Some(value) = value else {
        return Ok(Value::scalar(
            minimum + random_generator(random)?.next()? * (maximum - minimum),
        ));
    };
    if mode == 2
        && !match value {
            Value::Null | Value::Record(_) | Value::List(_) => false,
            Value::Scalar(value) => (0.0..=1.0).contains(value),
            Value::Tensor(tensor) => tensor
                .elements()
                .iter()
                .all(|value| (0.0..=1.0).contains(value)),
        }
    {
        return Err("uniform probability must be in [0, 1]".to_string());
    }
    Ok(value.unary(|item| match mode {
        0 => {
            if item < minimum || item > maximum {
                0.0
            } else {
                1.0 / (maximum - minimum)
            }
        }
        1 => {
            if item <= minimum {
                0.0
            } else if item >= maximum {
                1.0
            } else {
                (item - minimum) / (maximum - minimum)
            }
        }
        2 => minimum + item * (maximum - minimum),
        _ => unreachable!("mode was validated"),
    }))
}

fn uniform_arguments(arguments: &[Value]) -> Result<(f64, f64, Option<&Value>, u8), String> {
    let (minimum, maximum, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 2 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "uniform parameters must be a numeric vector of at most two values".to_string(),
                );
            }
            let minimum = values.first().copied().unwrap_or(0.0);
            let maximum = values.get(1).copied().unwrap_or(1.0);
            (minimum, maximum, arguments.get(1), arguments.get(2))
        }
        _ => (0.0, 1.0, arguments.first(), arguments.get(1)),
    };
    let mode = mode
        .map(|mode| {
            mode.as_scalar()
                .filter(|mode| {
                    mode.is_finite() && mode.fract() == 0.0 && (0.0..=2.0).contains(mode)
                })
                .map(|mode| mode as u8)
                .ok_or_else(|| "uniform mode must be 0 (pdf), 1 (cdf), or 2 (icdf)".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    Ok((minimum, maximum, value, mode))
}

fn exponential(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (rate, value, mode) = exponential_arguments(arguments)?;
    if rate <= 0.0 {
        return Err("exponential rate must be > 0".to_string());
    }
    let Some(value) = value else {
        let generator = random_generator(random)?;
        let mut sample = generator.next()?;
        while sample <= f64::EPSILON {
            sample = generator.next()?;
        }
        return Ok(Value::scalar(-sample.ln() / rate));
    };
    if mode == 2
        && !match value {
            Value::Null | Value::Record(_) | Value::List(_) => false,
            Value::Scalar(value) => (0.0..1.0).contains(value),
            Value::Tensor(tensor) => tensor
                .elements()
                .iter()
                .all(|value| (0.0..1.0).contains(value)),
        }
    {
        return Err("exponential probability must be in [0, 1)".to_string());
    }
    Ok(value.unary(|item| match mode {
        0 => {
            if item < 0.0 {
                0.0
            } else {
                rate * (-rate * item).exp()
            }
        }
        1 => {
            if item <= 0.0 {
                0.0
            } else {
                1.0 - (-rate * item).exp()
            }
        }
        2 => -(1.0 - item).ln() / rate,
        _ => unreachable!("mode was validated"),
    }))
}

fn exponential_arguments(arguments: &[Value]) -> Result<(f64, Option<&Value>, u8), String> {
    let (rate, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 1 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "exponential parameters must be a numeric vector of at most one value"
                        .to_string(),
                );
            }
            (
                values.first().copied().unwrap_or(1.0),
                arguments.get(1),
                arguments.get(2),
            )
        }
        _ => (1.0, arguments.first(), arguments.get(1)),
    };
    let mode = mode
        .map(|mode| {
            mode.as_scalar()
                .filter(|mode| {
                    mode.is_finite() && mode.fract() == 0.0 && (0.0..=2.0).contains(mode)
                })
                .map(|mode| mode as u8)
                .ok_or_else(|| "exponential mode must be 0 (pdf), 1 (cdf), or 2 (icdf)".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    Ok((rate, value, mode))
}

fn bernoulli(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (probability, value, mode) = bernoulli_arguments(arguments)?;
    if !(0.0..=1.0).contains(&probability) {
        return Err("bernoulli probability must be in [0, 1]".to_string());
    }
    let Some(value) = value else {
        return Ok(Value::scalar(
            if random_generator(random)?.next()? < probability {
                1.0
            } else {
                0.0
            },
        ));
    };
    if mode == 2
        && !match value {
            Value::Null | Value::Record(_) | Value::List(_) => false,
            Value::Scalar(value) => (0.0..=1.0).contains(value),
            Value::Tensor(tensor) => tensor
                .elements()
                .iter()
                .all(|value| (0.0..=1.0).contains(value)),
        }
    {
        return Err("bernoulli probability must be in [0, 1]".to_string());
    }
    Ok(value.unary(|item| match mode {
        0 => {
            if item == 0.0 {
                1.0 - probability
            } else if item == 1.0 {
                probability
            } else {
                0.0
            }
        }
        1 => {
            if item < 0.0 {
                0.0
            } else if item < 1.0 {
                1.0 - probability
            } else {
                1.0
            }
        }
        2 => {
            if item <= 1.0 - probability {
                0.0
            } else {
                1.0
            }
        }
        _ => unreachable!("mode was validated"),
    }))
}

fn bernoulli_arguments(arguments: &[Value]) -> Result<(f64, Option<&Value>, u8), String> {
    let (probability, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 1 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "bernoulli parameters must be a numeric vector of at most one value"
                        .to_string(),
                );
            }
            (
                values.first().copied().unwrap_or(0.5),
                arguments.get(1),
                arguments.get(2),
            )
        }
        _ => (0.5, arguments.first(), arguments.get(1)),
    };
    let mode = mode
        .map(|mode| {
            mode.as_scalar()
                .filter(|mode| {
                    mode.is_finite() && mode.fract() == 0.0 && (0.0..=2.0).contains(mode)
                })
                .map(|mode| mode as u8)
                .ok_or_else(|| "bernoulli mode must be 0 (pdf), 1 (cdf), or 2 (icdf)".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    Ok((probability, value, mode))
}

fn binomial(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (trials, probability, value, mode) = binomial_arguments(arguments)?;
    let trials = non_negative_integer(trials, "binomial trials")?;
    if !(0.0..=1.0).contains(&probability) {
        return Err("binomial probability must be in [0, 1]".to_string());
    }

    let Some(value) = value else {
        let generator = random_generator(random)?;
        let mut successes = 0usize;
        for _ in 0..trials {
            if generator.next()? < probability {
                successes += 1;
            }
        }
        return Ok(Value::scalar(successes as f64));
    };

    if !value.is_finite() {
        return Err("binomial value must be finite".to_string());
    }
    if mode == 2
        && !match value {
            Value::Null | Value::Record(_) | Value::List(_) => false,
            Value::Scalar(value) => (0.0..=1.0).contains(value),
            Value::Tensor(tensor) => tensor
                .elements()
                .iter()
                .all(|value| (0.0..=1.0).contains(value)),
        }
    {
        return Err("binomial probability must be in [0, 1]".to_string());
    }

    Ok(value.unary(|item| match mode {
        0 => binomial_pmf(item, trials, probability),
        1 => binomial_cdf(item, trials, probability),
        2 => binomial_icdf(item, trials, probability),
        _ => unreachable!("mode was validated"),
    }))
}

fn binomial_arguments(arguments: &[Value]) -> Result<(f64, f64, Option<&Value>, u8), String> {
    let (trials, probability, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 2 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "binomial parameters must be a numeric vector of at most two values"
                        .to_string(),
                );
            }
            (
                values.first().copied().unwrap_or(1.0),
                values.get(1).copied().unwrap_or(0.5),
                arguments.get(1),
                arguments.get(2),
            )
        }
        _ => (1.0, 0.5, arguments.first(), arguments.get(1)),
    };
    let mode = mode
        .map(|mode| {
            mode.as_scalar()
                .filter(|mode| {
                    mode.is_finite() && mode.fract() == 0.0 && (0.0..=2.0).contains(mode)
                })
                .map(|mode| mode as u8)
                .ok_or_else(|| "binomial mode must be 0 (pdf), 1 (cdf), or 2 (icdf)".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    Ok((trials, probability, value, mode))
}

fn non_negative_integer(value: f64, name: &str) -> Result<usize, String> {
    if !value.is_finite() || value < 0.0 || value.fract() != 0.0 || value > usize::MAX as f64 {
        return Err(format!("{name} must be a non-negative integer"));
    }
    Ok(value as usize)
}

fn binomial_pmf(value: f64, trials: usize, probability: f64) -> f64 {
    if value.fract() != 0.0 || value < 0.0 || value > trials as f64 {
        return 0.0;
    }
    let successes = value as usize;
    if probability == 0.0 {
        return if successes == 0 { 1.0 } else { 0.0 };
    }
    if probability == 1.0 {
        return if successes == trials { 1.0 } else { 0.0 };
    }
    (log_gamma(trials as f64 + 1.0)
        - log_gamma(successes as f64 + 1.0)
        - log_gamma((trials - successes) as f64 + 1.0)
        + successes as f64 * probability.ln()
        + (trials - successes) as f64 * (-probability).ln_1p())
    .exp()
}

fn binomial_cdf(value: f64, trials: usize, probability: f64) -> f64 {
    let limit = value.floor();
    if limit < 0.0 {
        return 0.0;
    }
    if limit >= trials as f64 {
        return 1.0;
    }
    let total = (0..=limit as usize)
        .map(|successes| binomial_pmf(successes as f64, trials, probability))
        .sum::<f64>();
    total.min(1.0)
}

fn binomial_icdf(probability_value: f64, trials: usize, probability: f64) -> f64 {
    let mut cumulative = 0.0;
    for successes in 0..=trials {
        cumulative += binomial_pmf(successes as f64, trials, probability);
        if cumulative >= probability_value || successes == trials {
            return successes as f64;
        }
    }
    unreachable!("the final binomial probability is always selected")
}

fn log_gamma(value: f64) -> f64 {
    const COEFFICIENTS: [f64; 9] = [
        0.999_999_999_999_809_9,
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_1,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];
    if value < 0.5 {
        return std::f64::consts::PI.ln()
            - (std::f64::consts::PI * value).sin().ln()
            - log_gamma(1.0 - value);
    }
    let shifted = value - 1.0;
    let series = COEFFICIENTS
        .iter()
        .enumerate()
        .skip(1)
        .fold(COEFFICIENTS[0], |total, (index, coefficient)| {
            total + coefficient / (shifted + index as f64)
        });
    let base = shifted + COEFFICIENTS.len() as f64 - 1.5;
    0.5 * (2.0 * std::f64::consts::PI).ln() + (shifted + 0.5) * base.ln() - base + series.ln()
}

fn poisson(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (rate, value, mode) = poisson_arguments(arguments)?;
    if rate < 0.0 {
        return Err("poisson rate must be >= 0".to_string());
    }
    let Some(value) = value else {
        return Ok(Value::scalar(poisson_sample(
            rate,
            random_generator(random)?,
        )?));
    };
    if !value.is_finite() {
        return Err("poisson value must be finite".to_string());
    }
    if mode == 2
        && !match value {
            Value::Null | Value::Record(_) | Value::List(_) => false,
            Value::Scalar(value) => (0.0..=1.0).contains(value),
            Value::Tensor(tensor) => tensor
                .elements()
                .iter()
                .all(|value| (0.0..=1.0).contains(value)),
        }
    {
        return Err("poisson probability must be in [0, 1]".to_string());
    }
    Ok(value.unary(|item| match mode {
        0 => poisson_pmf(item, rate),
        1 => poisson_cdf(item, rate),
        2 => poisson_icdf(item, rate),
        _ => unreachable!("mode was validated"),
    }))
}

fn poisson_arguments(arguments: &[Value]) -> Result<(f64, Option<&Value>, u8), String> {
    let (rate, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 1 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "poisson parameters must be a numeric vector of at most one value".to_string(),
                );
            }
            (
                values.first().copied().unwrap_or(1.0),
                arguments.get(1),
                arguments.get(2),
            )
        }
        _ => (1.0, arguments.first(), arguments.get(1)),
    };
    let mode = distribution_mode(mode, "poisson")?;
    Ok((rate, value, mode))
}

fn distribution_mode(value: Option<&Value>, name: &str) -> Result<u8, String> {
    value
        .map(|mode| {
            mode.as_scalar()
                .filter(|mode| {
                    mode.is_finite() && mode.fract() == 0.0 && (0.0..=2.0).contains(mode)
                })
                .map(|mode| mode as u8)
                .ok_or_else(|| format!("{name} mode must be 0 (pdf), 1 (cdf), or 2 (icdf)"))
        })
        .transpose()
        .map(|mode| mode.unwrap_or(0))
}

fn poisson_pmf(value: f64, rate: f64) -> f64 {
    if value.fract() != 0.0 || value < 0.0 {
        return 0.0;
    }
    if rate == 0.0 {
        return if value == 0.0 { 1.0 } else { 0.0 };
    }
    (value * rate.ln() - rate - log_gamma(value + 1.0)).exp()
}

fn poisson_cdf(value: f64, rate: f64) -> f64 {
    let limit = value.floor();
    if limit < 0.0 {
        return 0.0;
    }
    (0..=limit as usize)
        .map(|item| poisson_pmf(item as f64, rate))
        .sum::<f64>()
        .min(1.0)
}

fn poisson_icdf(probability: f64, rate: f64) -> f64 {
    let limit = 100usize.max((rate + 12.0 * (rate + 1.0).sqrt()).ceil() as usize);
    let mut cumulative = 0.0;
    for item in 0..=limit {
        cumulative += poisson_pmf(item as f64, rate);
        if cumulative >= probability || item == limit {
            return item as f64;
        }
    }
    unreachable!()
}

fn poisson_sample(rate: f64, random: &RandomGenerator) -> Result<f64, String> {
    if rate == 0.0 {
        return Ok(0.0);
    }
    if rate > 30.0 {
        return Ok(poisson_sample(rate / 2.0, random)? + poisson_sample(rate / 2.0, random)?);
    }
    let mut count = 0usize;
    let mut product = 1.0;
    let threshold = (-rate).exp();
    loop {
        count += 1;
        product *= random.next()?;
        if product <= threshold {
            return Ok((count - 1) as f64);
        }
    }
}

fn gaussian(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    let (mean, sigma, value, mode) = gaussian_arguments(arguments)?;
    if sigma <= 0.0 {
        return Err("gaussian sigma must be > 0".to_string());
    }
    let Some(value) = value else {
        let generator = random_generator(random)?;
        let mut first = generator.next()?;
        while first <= f64::EPSILON {
            first = generator.next()?;
        }
        let second = generator.next()?;
        return Ok(Value::scalar(
            mean + sigma * (-2.0 * first.ln()).sqrt() * (2.0 * std::f64::consts::PI * second).cos(),
        ));
    };
    if !value.is_finite() {
        return Err("gaussian value must be finite".to_string());
    }
    if mode == 2 && !unit_interval(value, false) {
        return Err("gaussian probability must be in (0, 1)".to_string());
    }
    Ok(value.unary(|item| match mode {
        0 => {
            let z = (item - mean) / sigma;
            (-0.5 * z * z).exp() / (sigma * (2.0 * std::f64::consts::PI).sqrt())
        }
        1 => 0.5 * (1.0 + erf_approx((item - mean) / (sigma * 2.0_f64.sqrt()))),
        2 => mean + sigma * inverse_standard_normal(item),
        _ => unreachable!(),
    }))
}

fn gaussian_arguments(arguments: &[Value]) -> Result<(f64, f64, Option<&Value>, u8), String> {
    let (mean, sigma, value, mode) = match arguments.first().and_then(Value::as_tensor) {
        Some(parameters) if parameters.rank() == 1 => {
            let values = parameters.elements();
            if values.len() > 2 || !values.iter().all(|value| value.is_finite()) {
                return Err(
                    "gaussian parameters must be a numeric vector of at most two values"
                        .to_string(),
                );
            }
            (
                values.first().copied().unwrap_or(0.0),
                values.get(1).copied().unwrap_or(1.0),
                arguments.get(1),
                arguments.get(2),
            )
        }
        _ => (0.0, 1.0, arguments.first(), arguments.get(1)),
    };
    Ok((mean, sigma, value, distribution_mode(mode, "gaussian")?))
}

fn unit_interval(value: &Value, closed: bool) -> bool {
    let contains = |item: f64| {
        if closed {
            (0.0..=1.0).contains(&item)
        } else {
            (0.0..1.0).contains(&item)
        }
    };
    match value {
        Value::Null | Value::Record(_) | Value::List(_) => false,
        Value::Scalar(item) => contains(*item),
        Value::Tensor(tensor) => tensor.elements().iter().all(|item| contains(*item)),
    }
}

fn erf_approx(value: f64) -> f64 {
    let sign = if value < 0.0 { -1.0 } else { 1.0 };
    let value = value.abs();
    let t = 1.0 / (1.0 + 0.327_591_1 * value);
    let polynomial =
        ((((1.061_405_429 * t - 1.453_152_027) * t + 1.421_413_741) * t - 0.284_496_736) * t
            + 0.254_829_592)
            * t;
    sign * (1.0 - polynomial * (-value * value).exp())
}

fn inverse_standard_normal(probability: f64) -> f64 {
    const A: [f64; 6] = [
        -39.696_830_286_653_76,
        220.946_098_424_520_5,
        -275.928_510_446_968_7,
        138.357_751_867_269,
        -30.664_798_066_147_16,
        2.506_628_277_459_239,
    ];
    const B: [f64; 5] = [
        -54.476_098_798_224_06,
        161.585_836_858_040_9,
        -155.698_979_859_886_6,
        66.801_311_887_719_72,
        -13.280_681_552_885_72,
    ];
    const C: [f64; 6] = [
        -0.007_784_894_002_430_293,
        -0.322_396_458_041_136_5,
        -2.400_758_277_161_838,
        -2.549_732_539_343_734,
        4.374_664_141_464_968,
        2.938_163_982_698_783,
    ];
    const D: [f64; 4] = [
        0.007_784_695_709_041_462,
        0.322_467_129_070_039_8,
        2.445_134_137_142_996,
        3.754_408_661_907_416,
    ];
    let polynomial = |coefficients: &[f64], value: f64| {
        coefficients
            .iter()
            .fold(0.0, |result, coefficient| result * value + coefficient)
    };
    if probability < 0.02425 {
        let q = (-2.0 * probability.ln()).sqrt();
        return polynomial(&C, q) / (polynomial(&D, q) * q + 1.0);
    }
    if probability > 0.97575 {
        let q = (-2.0 * (1.0 - probability).ln()).sqrt();
        return -polynomial(&C, q) / (polynomial(&D, q) * q + 1.0);
    }
    let q = probability - 0.5;
    let r = q * q;
    polynomial(&A, r) * q / (polynomial(&B, r) * r + 1.0)
}

fn choice(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("choice expects exactly one vector or matrix".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .filter(|tensor| match tensor.shape() {
            [length] => *length > 0,
            [rows, _] => *rows > 0,
            _ => false,
        })
        .ok_or_else(|| "choice expects a non-empty vector or matrix".to_string())?;
    let index = (random_generator(random)?.next()? * tensor.shape()[0] as f64).floor() as usize;
    match tensor.shape() {
        [_] => Ok(Value::scalar(tensor.elements()[index])),
        [_, columns] => Value::tensor(
            vec![*columns],
            tensor.elements()[index * *columns..(index + 1) * *columns].to_vec(),
        ),
        _ => unreachable!("rank was validated"),
    }
}

fn shuffle(arguments: &[Value], random: Option<&RandomGenerator>) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("shuffle expects exactly one vector or matrix".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .filter(|tensor| matches!(tensor.rank(), 1 | 2))
        .ok_or_else(|| "shuffle expects a vector or matrix".to_string())?;
    match tensor.shape() {
        [length] => {
            let mut values = tensor.elements().to_vec();
            for index in (1..*length).rev() {
                let swap_index =
                    (random_generator(random)?.next()? * (index + 1) as f64).floor() as usize;
                values.swap(index, swap_index);
            }
            Value::tensor(vec![*length], values)
        }
        [row_count, columns] => {
            let mut values = tensor
                .elements()
                .chunks(*columns)
                .map(|row| row.to_vec())
                .collect::<Vec<_>>();
            for index in (1..*row_count).rev() {
                let swap_index =
                    (random_generator(random)?.next()? * (index + 1) as f64).floor() as usize;
                values.swap(index, swap_index);
            }
            Value::tensor(
                vec![*row_count, *columns],
                values.into_iter().flatten().collect(),
            )
        }
        _ => unreachable!("rank was validated"),
    }
}

fn vector_argument<'a>(
    name: &str,
    arguments: &'a [Value],
    position: usize,
) -> Result<&'a [f64], String> {
    arguments
        .get(position)
        .and_then(Value::as_tensor)
        .filter(|tensor| tensor.rank() == 1)
        .map(|tensor| tensor.elements())
        .ok_or_else(|| format!("{name} expects a vector"))
}

fn set(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("set expects exactly one vector".to_string());
    }
    let mut values = Vec::new();
    for value in vector_argument("set", arguments, 0)? {
        if !values.contains(value) {
            values.push(*value);
        }
    }
    Value::tensor(vec![values.len()], values)
}

fn union(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("union expects exactly two vectors".to_string());
    }
    let mut values = Vec::new();
    for position in 0..2 {
        for value in vector_argument("union", arguments, position)? {
            if !values.contains(value) {
                values.push(*value);
            }
        }
    }
    Value::tensor(vec![values.len()], values)
}

fn intersection(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("intersection expects exactly two vectors".to_string());
    }
    let left = vector_argument("intersection", arguments, 0)?;
    let right = vector_argument("intersection", arguments, 1)?;
    let mut values = Vec::new();
    for value in left {
        if right.contains(value) && !values.contains(value) {
            values.push(*value);
        }
    }
    Value::tensor(vec![values.len()], values)
}

fn function_index(value: f64, length: usize, name: &str) -> Result<usize, String> {
    if !value.is_finite() || value.fract() != 0.0 {
        return Err(format!("{name} expects integer indices"));
    }
    let normalized = if value < 0.0 {
        length as f64 + value
    } else {
        value
    };
    if normalized < 0.0 || normalized >= length as f64 {
        return Err(format!("{name} index out of range"));
    }
    Ok(normalized as usize)
}

fn set_at(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 3 {
        return Err("setAt expects exactly 3 arguments".to_string());
    }
    let target = arguments[0]
        .as_tensor()
        .ok_or_else(|| "setAt expects a vector or matrix".to_string())?;
    let index = &arguments[1];
    let replacement = &arguments[2];

    match target.shape() {
        [length] => {
            let index = index
                .as_scalar()
                .ok_or_else(|| "setAt expects integer indices".to_string())?;
            let replacement = replacement
                .as_scalar()
                .ok_or_else(|| "setAt vector replacement must be numeric".to_string())?;
            let index = function_index(index, *length, "setAt")?;
            let mut elements = target.elements().to_vec();
            elements[index] = replacement;
            Value::tensor(vec![*length], elements)
        }
        [rows, columns] => {
            let mut elements = target.elements().to_vec();
            match index {
                Value::Null | Value::Record(_) | Value::List(_) => {
                    return Err("setAt expects integer indices".to_string());
                }
                Value::Tensor(pair) => {
                    if pair.shape() != [2] {
                        return Err(
                            "setAt expects [row, col] for matrix cell replacement".to_string()
                        );
                    }
                    let row = function_index(pair.elements()[0], *rows, "setAt")?;
                    let column = function_index(pair.elements()[1], *columns, "setAt")?;
                    let replacement = replacement.as_scalar().ok_or_else(|| {
                        "setAt matrix cell replacement must be numeric".to_string()
                    })?;
                    elements[row * *columns + column] = replacement;
                }
                Value::Scalar(row) => {
                    let row = function_index(*row, *rows, "setAt")?;
                    let replacement = replacement
                        .as_tensor()
                        .filter(|value| value.shape() == [*columns])
                        .ok_or_else(|| {
                            "setAt expects a row vector with matching length".to_string()
                        })?;
                    let start = row * *columns;
                    elements[start..start + *columns].copy_from_slice(replacement.elements());
                }
            }
            target.rebuild_with_column_names(vec![*rows, *columns], elements)
        }
        _ => Err("setAt expects a rectangular matrix".to_string()),
    }
}

fn remove_at(arguments: &[Value]) -> Result<Value, String> {
    if !(2..=3).contains(&arguments.len()) {
        return Err("removeAt expects 2 or 3 arguments".to_string());
    }
    let target = arguments[0]
        .as_tensor()
        .ok_or_else(|| "removeAt expects a vector or matrix".to_string())?;
    let index = arguments[1]
        .as_scalar()
        .ok_or_else(|| "removeAt expects integer indices".to_string())?;
    match target.shape() {
        [length] => {
            if arguments.len() == 3 {
                return Err("removeAt does not accept axis for vectors".to_string());
            }
            let index = function_index(index, *length, "removeAt")?;
            let mut elements = target.elements().to_vec();
            elements.remove(index);
            Value::tensor(vec![length - 1], elements)
        }
        [rows, columns] => {
            let axis = match arguments.get(2) {
                Some(axis) => axis
                    .as_scalar()
                    .ok_or_else(|| "removeAt axis for matrices must be 0 or 1".to_string())?,
                None => 0.0,
            };
            if axis.fract() != 0.0 || !(0.0..=1.0).contains(&axis) {
                return Err("removeAt axis for matrices must be 0 or 1".to_string());
            }
            if axis == 0.0 {
                let index = function_index(index, *rows, "removeAt")?;
                let mut elements = Vec::with_capacity((rows - 1) * columns);
                for (row_index, row) in target.elements().chunks(*columns).enumerate() {
                    if row_index != index {
                        elements.extend_from_slice(row);
                    }
                }
                target.rebuild_with_column_names(vec![rows - 1, *columns], elements)
            } else {
                let index = function_index(index, *columns, "removeAt")?;
                if target.column_names().is_some() {
                    return Err(
                        "removeAt axis 1 is not supported for matrices with named columns"
                            .to_string(),
                    );
                }
                let mut elements = Vec::with_capacity(rows * (columns - 1));
                for row in target.elements().chunks(*columns) {
                    elements.extend(row.iter().enumerate().filter_map(|(column_index, value)| {
                        (column_index != index).then_some(*value)
                    }));
                }
                Value::tensor(vec![*rows, columns - 1], elements)
            }
        }
        _ => Err("removeAt expects a vector or matrix".to_string()),
    }
}

fn flatten(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("flatten expects exactly 1 argument".to_string());
    }
    let matrix = arguments[0]
        .as_tensor()
        .filter(|value| value.rank() == 2)
        .ok_or_else(|| "flatten expects a matrix".to_string())?;
    Value::tensor(vec![matrix.elements().len()], matrix.elements().to_vec())
}

fn transpose(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("transpose expects exactly 1 argument".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .ok_or_else(|| "transpose expects a vector or matrix".to_string())?;
    match tensor.shape() {
        [length] => Value::tensor(vec![*length, 1], tensor.elements().to_vec()),
        [rows, columns] => {
            let mut elements = Vec::with_capacity(tensor.elements().len());
            for column in 0..*columns {
                for row in 0..*rows {
                    elements.push(tensor.elements()[row * *columns + column]);
                }
            }
            Value::tensor(vec![*columns, *rows], elements)
        }
        _ => Err("transpose expects a vector or matrix".to_string()),
    }
}

fn matrix<'a>(arguments: &'a [Value], name: &str) -> Result<&'a crate::value::Tensor, String> {
    if arguments.is_empty() {
        return Err(format!("{name} expects a matrix"));
    }
    arguments[0]
        .as_tensor()
        .filter(|tensor| tensor.rank() == 2)
        .ok_or_else(|| format!("{name} expects a matrix"))
}

fn matrix_row(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("row expects a matrix and an index".to_string());
    }
    let matrix = matrix(arguments, "row")?;
    let index = arguments[1]
        .as_scalar()
        .ok_or_else(|| "row expects an integer index".to_string())?;
    let row = function_index(index, matrix.shape()[0], "row")?;
    let columns = matrix.shape()[1];
    Value::tensor(
        vec![columns],
        matrix.elements()[row * columns..(row + 1) * columns].to_vec(),
    )
}

fn matrix_column(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("col expects a matrix and an index".to_string());
    }
    let matrix = matrix(arguments, "col")?;
    let index = arguments[1]
        .as_scalar()
        .ok_or_else(|| "col expects an integer index".to_string())?;
    let column = function_index(index, matrix.shape()[1], "col")?;
    let columns = matrix.shape()[1];
    Value::tensor(
        vec![matrix.shape()[0]],
        (0..matrix.shape()[0])
            .map(|row| matrix.elements()[row * columns + column])
            .collect(),
    )
}

fn matrix_dimension(arguments: &[Value], axis: usize, name: &str) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err(format!("{name} expects exactly 1 matrix"));
    }
    Ok(Value::scalar(matrix(arguments, name)?.shape()[axis] as f64))
}

fn matrix_neighbors(arguments: &[Value]) -> Result<Value, String> {
    if !(3..=5).contains(&arguments.len()) {
        return Err("neighbors expects a matrix, row, column, and optional flags".to_string());
    }
    let matrix = matrix(arguments, "neighbors")?;
    let rows = matrix.shape()[0];
    let columns = matrix.shape()[1];
    let row = function_index(
        arguments[1]
            .as_scalar()
            .ok_or_else(|| "neighbors expects integer row and column indices".to_string())?,
        rows,
        "neighbors",
    )?;
    let column = function_index(
        arguments[2]
            .as_scalar()
            .ok_or_else(|| "neighbors expects integer row and column indices".to_string())?,
        columns,
        "neighbors",
    )?;
    let diagonals = boolean_option(arguments.get(3), true, "diagonals")?;
    let toroidal = boolean_option(arguments.get(4), false, "toroidal")?;
    let mut values = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for row_offset in -1isize..=1 {
        for column_offset in -1isize..=1 {
            if (row_offset, column_offset) == (0, 0)
                || (!diagonals && row_offset.abs() + column_offset.abs() != 1)
            {
                continue;
            }
            let Some(next_row) = neighbor_index(row, row_offset, rows, toroidal) else {
                continue;
            };
            let Some(next_column) = neighbor_index(column, column_offset, columns, toroidal) else {
                continue;
            };
            if (next_row, next_column) != (row, column) && seen.insert((next_row, next_column)) {
                values.push(matrix.elements()[next_row * columns + next_column]);
            }
        }
    }
    Value::tensor(vec![values.len()], values)
}

fn boolean_option(value: Option<&Value>, default: bool, name: &str) -> Result<bool, String> {
    let Some(value) = value else {
        return Ok(default);
    };
    match value.as_scalar() {
        Some(0.0) => Ok(false),
        Some(1.0) => Ok(true),
        _ => Err(format!("neighbors {name} must be 0 or 1")),
    }
}

fn neighbor_index(index: usize, offset: isize, length: usize, toroidal: bool) -> Option<usize> {
    let value = index as isize + offset;
    if toroidal {
        Some(value.rem_euclid(length as isize) as usize)
    } else {
        (0..length as isize)
            .contains(&value)
            .then_some(value as usize)
    }
}

fn matrix_replacement(value: &Value, length: usize, name: &str) -> Result<Vec<f64>, String> {
    match value {
        Value::Scalar(value) => Ok(vec![*value; length]),
        Value::Tensor(vector) if vector.rank() == 1 && vector.shape()[0] == length => {
            Ok(vector.elements().to_vec())
        }
        _ => Err(format!(
            "{name} expects a vector with matching length or a scalar"
        )),
    }
}

fn set_matrix_row(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 3 {
        return Err("setRow expects a matrix, an index, and a value".to_string());
    }
    let matrix = matrix(arguments, "setRow")?;
    let row = function_index(
        arguments[1]
            .as_scalar()
            .ok_or_else(|| "setRow expects an integer index".to_string())?,
        matrix.shape()[0],
        "setRow",
    )?;
    let columns = matrix.shape()[1];
    let replacement = matrix_replacement(&arguments[2], columns, "setRow")?;
    let mut elements = matrix.elements().to_vec();
    elements[row * columns..(row + 1) * columns].copy_from_slice(&replacement);
    matrix.rebuild_with_column_names(matrix.shape().to_vec(), elements)
}

fn set_matrix_column(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 3 {
        return Err("setCol expects a matrix, an index, and a value".to_string());
    }
    let matrix = matrix(arguments, "setCol")?;
    let column = function_index(
        arguments[1]
            .as_scalar()
            .ok_or_else(|| "setCol expects an integer index".to_string())?,
        matrix.shape()[1],
        "setCol",
    )?;
    let rows = matrix.shape()[0];
    let columns = matrix.shape()[1];
    let replacement = matrix_replacement(&arguments[2], rows, "setCol")?;
    let mut elements = matrix.elements().to_vec();
    for row in 0..rows {
        elements[row * columns + column] = replacement[row];
    }
    matrix.rebuild_with_column_names(matrix.shape().to_vec(), elements)
}

fn append_matrix_row(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("appendRow expects a matrix and a value".to_string());
    }
    let matrix = matrix(arguments, "appendRow")?;
    let columns = matrix.shape()[1];
    let replacement = matrix_replacement(&arguments[1], columns, "appendRow")?;
    let mut elements = matrix.elements().to_vec();
    elements.extend(replacement);
    matrix.rebuild_with_column_names(vec![matrix.shape()[0] + 1, columns], elements)
}

fn remove_matrix_row(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("removeRow expects a matrix and an index".to_string());
    }
    let matrix = matrix(arguments, "removeRow")?;
    let row = function_index(
        arguments[1]
            .as_scalar()
            .ok_or_else(|| "removeRow expects an integer index".to_string())?,
        matrix.shape()[0],
        "removeRow",
    )?;
    let columns = matrix.shape()[1];
    let mut elements = matrix.elements().to_vec();
    elements.drain(row * columns..(row + 1) * columns);
    matrix.rebuild_with_column_names(vec![matrix.shape()[0] - 1, columns], elements)
}

fn resize_dimension(value: &Value) -> Result<usize, String> {
    value
        .as_scalar()
        .filter(|value| value.is_finite() && *value >= 0.0 && value.fract() == 0.0)
        .map(|value| value as usize)
        .ok_or_else(|| "resize dimensions must be non-negative integers".to_string())
}

fn resize(arguments: &[Value]) -> Result<Value, String> {
    if !(2..=3).contains(&arguments.len()) {
        return Err("resize expects 2 or 3 arguments".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .ok_or_else(|| "resize expects a vector or matrix".to_string())?;
    match (tensor.rank(), arguments.len()) {
        (1, 2) => {
            let length = resize_dimension(&arguments[1])?;
            let mut elements = vec![0.0; length];
            let copied = length.min(tensor.shape()[0]);
            elements[..copied].copy_from_slice(&tensor.elements()[..copied]);
            Value::tensor(vec![length], elements)
        }
        (2, 3) => {
            let rows = resize_dimension(&arguments[1])?;
            let columns = resize_dimension(&arguments[2])?;
            let old_rows = tensor.shape()[0];
            let old_columns = tensor.shape()[1];
            if tensor.column_names().is_some() && columns != old_columns {
                return Err(
                    "resize must preserve the column count of a matrix with named columns"
                        .to_string(),
                );
            }
            let mut elements = vec![0.0; rows.saturating_mul(columns)];
            for row in 0..rows.min(old_rows) {
                let copied = columns.min(old_columns);
                let source = &tensor.elements()[row * old_columns..row * old_columns + copied];
                elements[row * columns..row * columns + copied].copy_from_slice(source);
            }
            tensor.rebuild_with_column_names(vec![rows, columns], elements)
        }
        (1, _) => Err("resize expects a vector and one dimension".to_string()),
        (2, _) => Err("resize expects a matrix and two dimensions".to_string()),
        _ => Err("resize expects a vector or matrix".to_string()),
    }
}

pub(crate) fn frequency_with_mode(
    values: &Value,
    bins: &Value,
    mode: &str,
) -> Result<Value, String> {
    let values = values
        .as_tensor()
        .filter(|t| t.rank() == 1 && !t.elements().is_empty())
        .ok_or_else(|| "frequency expects a non-empty numeric vector".to_string())?
        .elements();
    if !values.iter().all(|v| v.is_finite()) {
        return Err("frequency expects a non-empty numeric vector".to_string());
    }
    let bins = bins
        .as_tensor()
        .filter(|t| t.rank() == 1)
        .ok_or_else(|| "frequency expects a vector of categories or edges".to_string())?
        .elements();
    if !bins.iter().all(|v| v.is_finite()) {
        return Err("frequency categories or edges must be finite numbers".to_string());
    }
    let pairs: Vec<(f64, f64)> = match mode {
        "categories" => {
            for (index, value) in bins.iter().enumerate() {
                if bins[..index].contains(value) {
                    return Err("frequency categories must be distinct".to_string());
                }
            }
            bins.iter()
                .map(|category| {
                    (
                        *category,
                        values.iter().filter(|v| *v == category).count() as f64,
                    )
                })
                .collect()
        }
        "edges" => {
            if bins.len() < 2 || bins.windows(2).any(|w| w[0] >= w[1]) {
                return Err(
                    "frequency edges must contain at least two strictly increasing values"
                        .to_string(),
                );
            }
            let mut counts = vec![0usize; bins.len() - 1];
            for value in values {
                if *value < bins[0] || *value > bins[bins.len() - 1] {
                    continue;
                }
                let index = bins[1..]
                    .iter()
                    .position(|edge| *value < *edge)
                    .unwrap_or(counts.len() - 1);
                counts[index] += 1;
            }
            bins.windows(2)
                .zip(counts)
                .map(|(w, count)| ((w[0] + w[1]) / 2.0, count as f64))
                .collect()
        }
        _ => {
            return Err(
                "frequency requires mode 'categories' or 'edges' when bins is a vector".to_string(),
            )
        }
    };
    let mut elements = Vec::with_capacity(pairs.len() * 2);
    for (center, count) in pairs {
        elements.extend([center, count]);
    }
    Value::tensor(vec![elements.len() / 2, 2], elements)
}

fn frequency(arguments: &[Value]) -> Result<Value, String> {
    if !(1..=2).contains(&arguments.len()) {
        return Err("frequency expects 1 or 2 arguments in the Rust engine".to_string());
    }
    let values = arguments[0]
        .as_tensor()
        .filter(|tensor| tensor.rank() == 1 && !tensor.elements().is_empty())
        .ok_or_else(|| "frequency expects a non-empty numeric vector".to_string())?
        .elements();
    if !values.iter().all(|value| value.is_finite()) {
        return Err("frequency expects a non-empty numeric vector".to_string());
    }
    let pairs = if arguments.len() == 1 {
        let mut categories = values.to_vec();
        categories.sort_by(f64::total_cmp);
        categories.dedup();
        categories
            .into_iter()
            .map(|category| {
                (
                    category,
                    values.iter().filter(|value| **value == category).count() as f64,
                )
            })
            .collect::<Vec<_>>()
    } else {
        let bins = arguments[1]
            .as_scalar()
            .filter(|value| value.is_finite() && *value > 0.0 && value.fract() == 0.0)
            .map(|value| value as usize)
            .ok_or_else(|| "frequency expects a positive integer bin count".to_string())?;
        let mut minimum = values.iter().copied().fold(f64::INFINITY, f64::min);
        let mut maximum = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        if minimum == maximum {
            minimum -= 0.5;
            maximum += 0.5;
        }
        let width = (maximum - minimum) / bins as f64;
        let mut counts = vec![0usize; bins];
        for value in values {
            let index = (((*value - minimum) / width).floor() as usize).min(bins - 1);
            counts[index] += 1;
        }
        counts
            .into_iter()
            .enumerate()
            .map(|(index, count)| (minimum + (index as f64 + 0.5) * width, count as f64))
            .collect::<Vec<_>>()
    };
    let mut elements = Vec::with_capacity(pairs.len() * 2);
    for (center, count) in pairs {
        elements.extend([center, count]);
    }
    Value::tensor(vec![elements.len() / 2, 2], elements)
}

fn indices_where(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err("indicesWhere expects 1 or 2 arguments".to_string());
    }
    let tensor = arguments[0]
        .as_tensor()
        .ok_or_else(|| "indicesWhere expects a vector or matrix".to_string())?;
    match tensor.shape() {
        [_] => {
            let elements = tensor
                .elements()
                .iter()
                .enumerate()
                .filter_map(|(index, value)| (*value != 0.0).then_some(index as f64))
                .collect::<Vec<_>>();
            Value::tensor(vec![elements.len()], elements)
        }
        [rows, columns] => {
            let mut elements = Vec::new();
            for row in 0..*rows {
                for column in 0..*columns {
                    if tensor.elements()[row * *columns + column] != 0.0 {
                        elements.push(row as f64);
                        elements.push(column as f64);
                    }
                }
            }
            Value::tensor(vec![elements.len() / 2, 2], elements)
        }
        _ => Err("indicesWhere expects a vector or matrix".to_string()),
    }
}

const MAX_RANGE_ITEMS: usize = 100_000;

fn numeric_range(arguments: &[Value]) -> Result<Value, String> {
    if !(1..=3).contains(&arguments.len()) {
        return Err("range expects 1, 2, or 3 arguments".to_string());
    }

    let scalar = |index: usize, message: &str| {
        arguments[index]
            .as_scalar()
            .filter(|value| value.is_finite())
            .ok_or_else(|| message.to_string())
    };
    let (start, end, step) = match arguments.len() {
        1 => (0.0, scalar(0, "range bounds must be finite numbers")?, 1.0),
        2 => {
            let start = scalar(0, "range bounds must be finite numbers")?;
            let end = scalar(1, "range bounds must be finite numbers")?;
            let step = if end >= start { 1.0 } else { -1.0 };
            (start, end, step)
        }
        3 => (
            scalar(0, "range bounds must be finite numbers")?,
            scalar(1, "range bounds must be finite numbers")?,
            scalar(2, "range step must be a non-zero finite number")?,
        ),
        _ => unreachable!("range arity was validated"),
    };

    if step == 0.0 {
        return Err("range step must be a non-zero finite number".to_string());
    }
    if (end > start && step < 0.0) || (end < start && step > 0.0) {
        return Err("range step does not reach the end value".to_string());
    }

    let epsilon = step.abs() * 1e-9;
    let mut elements = Vec::new();
    let mut value = start;
    let should_continue = |value: f64| {
        if step > 0.0 {
            value < end - epsilon
        } else {
            value > end + epsilon
        }
    };
    while should_continue(value) {
        elements.push(round_range_value(value));
        if elements.len() > MAX_RANGE_ITEMS {
            return Err("range is too large".to_string());
        }
        value += step;
    }
    Value::tensor(vec![elements.len()], elements)
}

fn round_range_value(value: f64) -> f64 {
    let scaled = value * 1e12;
    if scaled.is_finite() {
        scaled.round() / 1e12
    } else {
        value
    }
}

fn append(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() < 2 {
        return Err("append expects at least 2 arguments".to_string());
    }

    let has_matrix_before_last = arguments[..arguments.len() - 1].iter().any(is_matrix);
    let mut axis = 0usize;
    let mut values = arguments;
    if has_matrix_before_last && arguments.len() >= 3 {
        if let Some(possible_axis) = arguments.last().and_then(Value::as_scalar) {
            if possible_axis.is_finite() {
                if possible_axis.fract() != 0.0 || !(0.0..=1.0).contains(&possible_axis) {
                    return Err("append matrix axis must be 0 or 1".to_string());
                }
                axis = possible_axis as usize;
                values = &arguments[..arguments.len() - 1];
            }
        }
    }

    if let Some(matrix_index) = values.iter().position(is_matrix) {
        let mut result = values[matrix_index].clone();
        for value in values[..matrix_index].iter().rev() {
            result = append_matrix_value(&result, value, axis, true)?;
        }
        for value in &values[matrix_index + 1..] {
            result = append_matrix_value(&result, value, axis, false)?;
        }
        return Ok(result);
    }

    values[1..]
        .iter()
        .try_fold(values[0].clone(), append_flat_values)
}

fn remove(arguments: &[Value]) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err("remove expects exactly 2 arguments".to_string());
    }

    let (target, count, from_start) = match (&arguments[0], &arguments[1]) {
        (Value::Tensor(target), Value::Scalar(count)) => (target, *count, false),
        (Value::Scalar(count), Value::Tensor(target)) => (target, *count, true),
        _ => return Err("remove expects a vector or matrix".to_string()),
    };
    if !count.is_finite() || count < 0.0 || count.fract() != 0.0 {
        return Err("remove must be a non-negative integer".to_string());
    }
    let count = count as usize;

    match target.rank() {
        1 => {
            let length = target.shape()[0];
            let start = if from_start { count.min(length) } else { 0 };
            let end = if from_start {
                length
            } else {
                length.saturating_sub(count)
            };
            Value::tensor(vec![end - start], target.elements()[start..end].to_vec())
        }
        2 => {
            let rows = target.shape()[0];
            let columns = target.shape()[1];
            let start_row = if from_start { count.min(rows) } else { 0 };
            let end_row = if from_start {
                rows
            } else {
                rows.saturating_sub(count)
            };
            let start = start_row * columns;
            let end = end_row * columns;
            target.rebuild_with_column_names(
                vec![end_row - start_row, columns],
                target.elements()[start..end].to_vec(),
            )
        }
        _ => Err("remove expects a vector or matrix".to_string()),
    }
}

fn is_matrix(value: &Value) -> bool {
    value.as_tensor().is_some_and(|tensor| tensor.rank() == 2)
}

fn append_flat_values(target: Value, value: &Value) -> Result<Value, String> {
    match (&target, value) {
        (Value::Scalar(first), Value::Tensor(vector)) if vector.rank() == 1 => {
            let mut elements = Vec::with_capacity(vector.elements().len() + 1);
            elements.push(*first);
            elements.extend_from_slice(vector.elements());
            Value::tensor(vec![elements.len()], elements)
        }
        (Value::Tensor(vector), Value::Scalar(last)) if vector.rank() == 1 => {
            let mut elements = vector.elements().to_vec();
            elements.push(*last);
            Value::tensor(vec![elements.len()], elements)
        }
        (Value::Tensor(left), Value::Tensor(right)) if left.rank() == 1 && right.rank() == 1 => {
            let mut elements = Vec::with_capacity(left.elements().len() + right.elements().len());
            elements.extend_from_slice(left.elements());
            elements.extend_from_slice(right.elements());
            Value::tensor(vec![elements.len()], elements)
        }
        _ => Err(
            "append expects a vector or matrix as first argument, or a scalar followed by a vector"
                .to_string(),
        ),
    }
}

fn append_matrix_vector(
    matrix: &Value,
    vector: &Value,
    axis: usize,
    prepend: bool,
) -> Result<Value, String> {
    let matrix = matrix
        .as_tensor()
        .filter(|value| value.rank() == 2)
        .expect("append matrix selection must produce a matrix");
    let vector = vector
        .as_tensor()
        .filter(|value| value.rank() == 1)
        .ok_or_else(|| {
            if axis == 1 {
                "append on matrices axis 1 expects a vector column".to_string()
            } else {
                "append on matrices expects a vector row as second argument".to_string()
            }
        })?;
    let rows = matrix.shape()[0];
    let columns = matrix.shape()[1];

    if axis == 1 && matrix.column_names().is_some() {
        return Err("append axis 1 is not supported for matrices with named columns".to_string());
    }

    match axis {
        0 if vector.elements().len() == columns => {
            let output_rows = rows
                .checked_add(1)
                .ok_or_else(|| "append result is too large".to_string())?;
            let mut elements = Vec::with_capacity(matrix.elements().len() + columns);
            if prepend {
                elements.extend_from_slice(vector.elements());
                elements.extend_from_slice(matrix.elements());
            } else {
                elements.extend_from_slice(matrix.elements());
                elements.extend_from_slice(vector.elements());
            }
            matrix.rebuild_with_column_names(vec![output_rows, columns], elements)
        }
        0 => Err("appended row length does not match matrix column count".to_string()),
        1 if vector.elements().len() == rows => {
            let output_columns = columns
                .checked_add(1)
                .ok_or_else(|| "append result is too large".to_string())?;
            let mut elements = Vec::with_capacity(matrix.elements().len() + rows);
            for (row_index, column_value) in vector.elements().iter().copied().enumerate() {
                let start = row_index * columns;
                let row = &matrix.elements()[start..start + columns];
                if prepend {
                    elements.push(column_value);
                }
                elements.extend_from_slice(row);
                if !prepend {
                    elements.push(column_value);
                }
            }
            Value::tensor(vec![rows, output_columns], elements)
        }
        1 => Err("appended column length does not match matrix row count".to_string()),
        _ => Err("append matrix axis must be 0 or 1".to_string()),
    }
}

fn append_matrix_value(
    matrix: &Value,
    value: &Value,
    axis: usize,
    prepend: bool,
) -> Result<Value, String> {
    if is_matrix(value) {
        return append_matrices(matrix, value, axis, prepend);
    }
    append_matrix_vector(matrix, value, axis, prepend)
}

fn append_matrices(
    matrix: &Value,
    appended: &Value,
    axis: usize,
    prepend: bool,
) -> Result<Value, String> {
    let matrix = matrix
        .as_tensor()
        .filter(|value| value.rank() == 2)
        .expect("append matrix selection must produce a matrix");
    let appended = appended
        .as_tensor()
        .filter(|value| value.rank() == 2)
        .expect("appended matrix must be a matrix");
    let rows = matrix.shape()[0];
    let columns = matrix.shape()[1];
    let appended_rows = appended.shape()[0];
    let appended_columns = appended.shape()[1];

    if axis == 1 && (matrix.column_names().is_some() || appended.column_names().is_some()) {
        return Err("append axis 1 is not supported for matrices with named columns".to_string());
    }

    match axis {
        0 if columns == appended_columns => {
            let output_rows = rows
                .checked_add(appended_rows)
                .ok_or_else(|| "append result is too large".to_string())?;
            let mut elements =
                Vec::with_capacity(matrix.elements().len() + appended.elements().len());
            if prepend {
                elements.extend_from_slice(appended.elements());
                elements.extend_from_slice(matrix.elements());
            } else {
                elements.extend_from_slice(matrix.elements());
                elements.extend_from_slice(appended.elements());
            }
            matrix.rebuild_with_column_names(vec![output_rows, columns], elements)
        }
        0 => Err("appended matrix column count does not match".to_string()),
        1 if rows == appended_rows => {
            let output_columns = columns
                .checked_add(appended_columns)
                .ok_or_else(|| "append result is too large".to_string())?;
            let mut elements =
                Vec::with_capacity(matrix.elements().len() + appended.elements().len());
            for row_index in 0..rows {
                let matrix_start = row_index * columns;
                let appended_start = row_index * appended_columns;
                let matrix_row = &matrix.elements()[matrix_start..matrix_start + columns];
                let appended_row =
                    &appended.elements()[appended_start..appended_start + appended_columns];
                if prepend {
                    elements.extend_from_slice(appended_row);
                    elements.extend_from_slice(matrix_row);
                } else {
                    elements.extend_from_slice(matrix_row);
                    elements.extend_from_slice(appended_row);
                }
            }
            Value::tensor(vec![rows, output_columns], elements)
        }
        1 => Err("appended matrix row count does not match".to_string()),
        _ => Err("append matrix axis must be 0 or 1".to_string()),
    }
}

fn unary(name: &str, arguments: &[Value], operation: impl Fn(f64) -> f64) -> Result<Value, String> {
    if arguments.len() != 1 {
        return Err(format!("{name} expects exactly 1 argument"));
    }
    Ok(arguments[0].unary(operation))
}

fn logarithm(arguments: &[Value]) -> Result<Value, String> {
    match arguments {
        [value] => Ok(value.unary(f64::ln)),
        [value, base] => value.binary(base, |number, radix| number.ln() / radix.ln()),
        _ => Err("log expects 1 or 2 arguments".to_string()),
    }
}

fn binary(
    name: &str,
    arguments: &[Value],
    operation: impl Fn(f64, f64) -> f64 + Copy,
) -> Result<Value, String> {
    if arguments.len() != 2 {
        return Err(format!("{name} expects exactly 2 arguments"));
    }
    arguments[0].binary(&arguments[1], operation)
}

fn variadic(
    name: &str,
    arguments: &[Value],
    operation: impl Fn(f64, f64) -> f64 + Copy,
) -> Result<Value, String> {
    let Some((first, remaining)) = arguments.split_first() else {
        return Err(format!("{name} expects at least 1 argument"));
    };
    remaining.iter().try_fold(first.clone(), |result, value| {
        result.binary(value, operation)
    })
}

fn parse_axis(name: &str, arguments: &[Value]) -> Result<Option<usize>, String> {
    if !(1..=2).contains(&arguments.len()) {
        return Err(format!("{name} expects 1 or 2 arguments"));
    }
    let Some(axis) = arguments.get(1) else {
        return Ok(None);
    };
    let axis = axis
        .as_scalar()
        .ok_or_else(|| format!("{name} axis must be a non-negative integer"))?;
    if axis < 0.0 || axis.fract() != 0.0 {
        return Err(format!("{name} axis must be a non-negative integer"));
    }
    Ok(Some(axis as usize))
}

fn tensor_argument<'a>(name: &str, arguments: &'a [Value]) -> Result<&'a crate::Tensor, String> {
    arguments[0]
        .as_tensor()
        .ok_or_else(|| format!("{name} expects a vector or matrix"))
}

fn reduce_sum(arguments: &[Value]) -> Result<Value, String> {
    let axis = parse_axis("sum", arguments)?;
    let tensor = tensor_argument("sum", arguments)?;
    match (tensor.shape(), axis) {
        ([length], None | Some(0)) => {
            debug_assert_eq!(*length, tensor.elements().len());
            Ok(Value::scalar(tensor.elements().iter().sum()))
        }
        ([rows, columns], None) => {
            debug_assert_eq!(*rows * *columns, tensor.elements().len());
            Ok(Value::scalar(tensor.elements().iter().sum()))
        }
        ([rows, columns], Some(0)) => {
            if *columns == 0 {
                return Value::tensor(vec![0], Vec::new());
            }
            let mut sums = vec![0.0; *columns];
            for row in tensor.elements().chunks(*columns) {
                for (column, value) in row.iter().enumerate() {
                    sums[column] += value;
                }
            }
            debug_assert_eq!(tensor.elements().len(), *rows * *columns);
            Value::tensor(vec![*columns], sums)
        }
        ([rows, columns], Some(1)) => {
            if *columns == 0 {
                return Value::tensor(vec![*rows], vec![0.0; *rows]);
            }
            let sums = tensor
                .elements()
                .chunks(*columns)
                .map(|row| row.iter().sum())
                .collect();
            Value::tensor(vec![*rows], sums)
        }
        ([_], Some(_)) => Err("sum axis for vectors must be 0".to_string()),
        ([_, _], Some(_)) => Err("sum axis for matrices must be 0 or 1".to_string()),
        _ => Err("sum expects a vector or matrix".to_string()),
    }
}

fn reduce_average(arguments: &[Value]) -> Result<Value, String> {
    let axis = parse_axis("average", arguments)?;
    let tensor = tensor_argument("average", arguments)?;
    match (tensor.shape(), axis) {
        ([length], None | Some(0)) if *length > 0 => Ok(Value::scalar(
            tensor.elements().iter().sum::<f64>() / *length as f64,
        )),
        ([rows, columns], None) if *rows > 0 && *columns > 0 => Ok(Value::scalar(
            tensor.elements().iter().sum::<f64>() / (*rows * *columns) as f64,
        )),
        ([rows, _columns], Some(0)) if *rows > 0 => {
            let sums = reduce_sum(arguments)?;
            Ok(sums.unary(|value| value / *rows as f64))
        }
        ([_rows, columns], Some(1)) if *columns > 0 => {
            let sums = reduce_sum(arguments)?;
            Ok(sums.unary(|value| value / *columns as f64))
        }
        ([length], None | Some(0)) if *length == 0 => {
            Err("average expects a non-empty vector".to_string())
        }
        ([rows, columns], _) if *rows == 0 || *columns == 0 => {
            Err("average expects a non-empty matrix".to_string())
        }
        ([_], Some(_)) => Err("average axis for vectors must be 0".to_string()),
        ([_, _], Some(_)) => Err("average axis for matrices must be 0 or 1".to_string()),
        _ => Err("average expects a vector or matrix".to_string()),
    }
}

fn reduce_median(arguments: &[Value]) -> Result<Value, String> {
    reduce_statistical("median", arguments, |values| {
        values.sort_by(f64::total_cmp);
        let middle = values.len() / 2;
        if values.len() % 2 == 1 {
            values[middle]
        } else {
            let left = values[middle - 1];
            let right = values[middle];
            if left.signum() == right.signum() {
                left + (right - left) / 2.0
            } else {
                (left + right) / 2.0
            }
        }
    })
}

fn reduce_stdev(arguments: &[Value]) -> Result<Value, String> {
    reduce_statistical("stdev", arguments, |values| {
        let mean = values.iter().sum::<f64>() / values.len() as f64;
        let variance = values
            .iter()
            .map(|value| (value - mean).powi(2))
            .sum::<f64>()
            / values.len() as f64;
        variance.sqrt()
    })
}

fn reduce_mode(arguments: &[Value]) -> Result<Value, String> {
    reduce_statistical("mode", arguments, |values| {
        values.sort_by(f64::total_cmp);
        let mut best = values[0];
        let mut best_count = 1usize;
        let mut current = values[0];
        let mut current_count = 1usize;
        for value in values.iter().copied().skip(1) {
            if value == current {
                current_count += 1;
            } else {
                if current_count > best_count {
                    best = current;
                    best_count = current_count;
                }
                current = value;
                current_count = 1;
            }
        }
        if current_count > best_count {
            current
        } else {
            best
        }
    })
}

fn reduce_statistical(
    name: &str,
    arguments: &[Value],
    reducer: impl Fn(&mut Vec<f64>) -> f64,
) -> Result<Value, String> {
    let axis = parse_axis(name, arguments)?;
    let tensor = tensor_argument(name, arguments)?;
    if tensor.elements().is_empty() || !tensor.elements().iter().all(|value| value.is_finite()) {
        return Err(format!(
            "{name} expects a non-empty numeric vector or matrix"
        ));
    }
    let reduce = |values: &[f64]| {
        let mut values = values.to_vec();
        reducer(&mut values)
    };
    match (tensor.shape(), axis) {
        ([_], None | Some(0)) => Ok(Value::scalar(reduce(tensor.elements()))),
        ([_, _], None) => Ok(Value::scalar(reduce(tensor.elements()))),
        ([rows, columns], Some(0)) => {
            let values = (0..*columns)
                .map(|column| {
                    reduce(
                        &(0..*rows)
                            .map(|row| tensor.elements()[row * *columns + column])
                            .collect::<Vec<_>>(),
                    )
                })
                .collect();
            Value::tensor(vec![*columns], values)
        }
        ([rows, columns], Some(1)) => {
            let values = tensor
                .elements()
                .chunks(*columns)
                .map(reduce)
                .collect::<Vec<_>>();
            debug_assert_eq!(values.len(), *rows);
            Value::tensor(vec![*rows], values)
        }
        ([_], Some(_)) => Err(format!("{name} axis for vectors must be 0")),
        ([_, _], Some(_)) => Err(format!("{name} axis for matrices must be 0 or 1")),
        _ => Err(format!("{name} expects a vector or matrix")),
    }
}

fn reduce_count(arguments: &[Value]) -> Result<Value, String> {
    let axis = parse_axis("count", arguments)?;
    let tensor = tensor_argument("count", arguments)?;
    let flags = Value::tensor(
        tensor.shape().to_vec(),
        tensor
            .elements()
            .iter()
            .map(|value| if *value != 0.0 { 1.0 } else { 0.0 })
            .collect(),
    )?;
    let mut count_arguments = vec![flags];
    if let Some(axis) = axis {
        count_arguments.push(Value::scalar(axis as f64));
    }
    reduce_sum(&count_arguments)
}

fn size(arguments: &[Value]) -> Result<Value, String> {
    let axis = parse_axis("size", arguments)?;
    let tensor = tensor_argument("size", arguments)?;
    if let Some(axis) = axis {
        return tensor
            .shape()
            .get(axis)
            .copied()
            .map(|value| Value::scalar(value as f64))
            .ok_or_else(|| format!("size axis must be between 0 and {}", tensor.rank() - 1));
    }
    if tensor.rank() == 1 {
        return Ok(Value::scalar(tensor.shape()[0] as f64));
    }
    Value::tensor(
        vec![tensor.rank()],
        tensor
            .shape()
            .iter()
            .map(|dimension| *dimension as f64)
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reducers_preserve_expected_matrix_axes() {
        let matrix =
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0]).expect("matrix should be valid");

        assert_eq!(
            evaluate("sum", std::slice::from_ref(&matrix), None).expect("sum should work"),
            Value::scalar(10.0)
        );
        assert_eq!(
            evaluate("sum", &[matrix.clone(), Value::scalar(1.0)], None)
                .expect("row sums should work")
                .as_tensor()
                .expect("row sums should be a tensor")
                .elements(),
            &[3.0, 7.0]
        );
        assert_eq!(
            evaluate("average", &[matrix], None).expect("average should work"),
            Value::scalar(2.5)
        );
    }

    #[test]
    fn logarithm_accepts_an_optional_scalar_or_tensor_base() {
        assert_eq!(
            evaluate("log", &[Value::scalar(8.0), Value::scalar(2.0)], None),
            Ok(Value::scalar(3.0))
        );
        let values = Value::tensor(vec![2], vec![4.0, 27.0]).expect("tensor should be valid");
        let bases = Value::tensor(vec![2], vec![2.0, 3.0]).expect("tensor should be valid");
        let result = evaluate("log", &[values, bases], None)
            .expect("vector logarithm should work")
            .as_tensor()
            .expect("vector logarithm should be a tensor")
            .elements()
            .to_vec();
        assert!((result[0] - 2.0).abs() < 1e-12);
        assert!((result[1] - 3.0).abs() < 1e-12);
        assert!(!is_supported("log2"));
        assert!(!is_supported("log10"));
    }

    #[test]
    fn append_joins_vectors_rows_and_columns() {
        let vector = Value::tensor(vec![2], vec![1.0, 2.0]).expect("vector should be valid");
        assert_eq!(
            evaluate(
                "append",
                &[Value::scalar(0.0), vector.clone(), Value::scalar(3.0)],
                None,
            )
            .expect("vectors should append"),
            Value::tensor(vec![4], vec![0.0, 1.0, 2.0, 3.0]).expect("tensor should be valid")
        );

        let matrix =
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0]).expect("matrix should be valid");
        assert_eq!(
            evaluate("append", &[matrix.clone(), vector.clone()], None).expect("row should append"),
            Value::tensor(vec![3, 2], vec![1.0, 2.0, 3.0, 4.0, 1.0, 2.0])
                .expect("tensor should be valid")
        );
        assert_eq!(
            evaluate("append", &[matrix, vector, Value::scalar(1.0)], None)
                .expect("column should append"),
            Value::tensor(vec![2, 3], vec![1.0, 2.0, 1.0, 3.0, 4.0, 2.0])
                .expect("tensor should be valid")
        );

        let appended =
            Value::tensor(vec![2, 2], vec![5.0, 6.0, 7.0, 8.0]).expect("matrix should be valid");
        let matrix =
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0]).expect("matrix should be valid");
        assert_eq!(
            evaluate("append", &[matrix.clone(), appended.clone()], None)
                .expect("matrices should append by rows"),
            Value::tensor(vec![4, 2], vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0])
                .expect("tensor should be valid")
        );
        assert_eq!(
            evaluate("append", &[matrix, appended, Value::scalar(1.0)], None)
                .expect("matrices should append by columns"),
            Value::tensor(vec![2, 4], vec![1.0, 2.0, 5.0, 6.0, 3.0, 4.0, 7.0, 8.0])
                .expect("tensor should be valid")
        );
    }

    #[test]
    fn remove_drops_vector_elements_and_matrix_rows() {
        let vector =
            Value::tensor(vec![4], vec![1.0, 2.0, 3.0, 4.0]).expect("vector should be valid");
        assert_eq!(
            evaluate("remove", &[vector.clone(), Value::scalar(2.0)], None)
                .expect("vector tail should be removed"),
            Value::tensor(vec![2], vec![1.0, 2.0]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate("remove", &[Value::scalar(2.0), vector], None)
                .expect("vector head should be removed"),
            Value::tensor(vec![2], vec![3.0, 4.0]).expect("tensor should be valid")
        );

        let matrix = Value::tensor(vec![3, 2], vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0])
            .expect("matrix should be valid");
        assert_eq!(
            evaluate("remove", &[matrix.clone(), Value::scalar(1.0)], None)
                .expect("matrix tail row should be removed"),
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate("remove", &[Value::scalar(2.0), matrix], None)
                .expect("matrix head rows should be removed"),
            Value::tensor(vec![1, 2], vec![5.0, 6.0]).expect("tensor should be valid")
        );
        assert!(evaluate("remove", &[Value::scalar(-1.0), Value::scalar(1.0)], None).is_err());
    }

    #[test]
    fn range_matches_stgraphx_sequence_rules() {
        assert_eq!(
            evaluate("range", &[Value::scalar(4.0)], None).expect("single argument should work"),
            Value::tensor(vec![4], vec![0.0, 1.0, 2.0, 3.0]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate("range", &[Value::scalar(3.0), Value::scalar(0.0)], None,)
                .expect("descending range should work"),
            Value::tensor(vec![3], vec![3.0, 2.0, 1.0]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate(
                "range",
                &[Value::scalar(0.0), Value::scalar(0.31), Value::scalar(0.1),],
                None,
            )
            .expect("fractional range should work"),
            Value::tensor(vec![4], vec![0.0, 0.1, 0.2, 0.3]).expect("tensor should be valid")
        );
        assert_eq!(
            evaluate(
                "range",
                &[Value::scalar(0.0), Value::scalar(1.0), Value::scalar(-0.1),],
                None,
            )
            .expect_err("wrong direction should fail"),
            "range step does not reach the end value"
        );
    }

    #[test]
    fn random_functions_use_inclusive_integer_bounds_and_shared_state() {
        let random = RandomGenerator::new(Some(123_456_789));

        assert_eq!(
            evaluate("rand", &[], Some(&random)),
            Ok(Value::scalar(0.257_790_743_838_995_7))
        );
        assert_eq!(
            evaluate("rand", &[Value::scalar(10.0)], Some(&random)),
            Ok(Value::scalar(9.707_721_115_555_614))
        );
        assert_eq!(
            evaluate(
                "randInt",
                &[Value::scalar(-2.0), Value::scalar(2.0)],
                Some(&random),
            ),
            Ok(Value::scalar(1.0))
        );
    }

    #[test]
    fn set_at_replaces_vector_items_matrix_cells_and_rows() {
        let vector = Value::tensor(vec![3], vec![1.0, 2.0, 3.0]).expect("vector should be valid");
        assert_eq!(
            evaluate(
                "setAt",
                &[vector, Value::scalar(-2.0), Value::scalar(9.0)],
                None,
            ),
            Value::tensor(vec![3], vec![1.0, 9.0, 3.0])
        );

        let matrix =
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0]).expect("matrix should be valid");
        let coordinates =
            Value::tensor(vec![2], vec![-1.0, 0.0]).expect("coordinates should be valid");
        assert_eq!(
            evaluate(
                "setAt",
                &[matrix.clone(), coordinates, Value::scalar(8.0)],
                None,
            ),
            Value::tensor(vec![2, 2], vec![1.0, 2.0, 8.0, 4.0])
        );

        let row = Value::tensor(vec![2], vec![7.0, 6.0]).expect("row should be valid");
        assert_eq!(
            evaluate("setAt", &[matrix, Value::scalar(0.0), row], None,),
            Value::tensor(vec![2, 2], vec![7.0, 6.0, 3.0, 4.0])
        );
    }
}
