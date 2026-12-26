// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use std::fmt;

/// A rectangular, numeric, row-major tensor.
#[derive(Debug, Clone, PartialEq)]
pub struct Tensor {
    shape: Vec<usize>,
    elements: Vec<f64>,
    column_names: Option<Vec<String>>,
}

impl Tensor {
    /// Creates a tensor after checking that shape and element count agree.
    pub fn new(shape: Vec<usize>, elements: Vec<f64>) -> Result<Self, String> {
        if shape.is_empty() {
            return Err("a tensor must have at least one dimension".to_string());
        }
        let expected = shape.iter().try_fold(1usize, |size, dimension| {
            size.checked_mul(*dimension)
                .ok_or_else(|| "tensor shape is too large".to_string())
        })?;
        if expected != elements.len() {
            return Err(format!(
                "tensor shape requires {expected} elements, found {}",
                elements.len()
            ));
        }
        Ok(Self {
            shape,
            elements,
            column_names: None,
        })
    }

    /// Associates a validated column schema with a two-dimensional tensor.
    pub fn with_column_names(mut self, names: Vec<String>) -> Result<Self, String> {
        if self.rank() != 2 || names.len() != self.shape[1] || names.is_empty() {
            return Err("array column names must match the matrix column count".to_string());
        }
        let names = names
            .into_iter()
            .map(|name| name.trim().to_string())
            .collect::<Vec<_>>();
        if names.iter().any(String::is_empty) {
            return Err("array column names must be non-empty strings".to_string());
        }
        let mut unique = std::collections::HashSet::new();
        if names.iter().any(|name| !unique.insert(name)) {
            return Err("array column names must be unique".to_string());
        }
        self.column_names = Some(names);
        Ok(self)
    }

    pub fn column_names(&self) -> Option<&[String]> {
        self.column_names.as_deref()
    }

    pub(crate) fn rebuild_with_column_names(
        &self,
        shape: Vec<usize>,
        elements: Vec<f64>,
    ) -> Result<Value, String> {
        let result = Self::new(shape, elements)?;
        Ok(Value::Tensor(match &self.column_names {
            Some(names) => result.with_column_names(names.clone())?,
            None => result,
        }))
    }

    pub fn shape(&self) -> &[usize] {
        &self.shape
    }

    pub fn elements(&self) -> &[f64] {
        &self.elements
    }

    pub fn rank(&self) -> usize {
        self.shape.len()
    }

    fn map(&self, operation: impl Fn(f64) -> f64) -> Self {
        Self {
            shape: self.shape.clone(),
            elements: self.elements.iter().copied().map(operation).collect(),
            column_names: self.column_names.clone(),
        }
    }

    fn zip_map(&self, other: &Self, operation: impl Fn(f64, f64) -> f64) -> Result<Self, String> {
        if self.shape != other.shape {
            return Err("operator arguments must have matching shapes".to_string());
        }
        Ok(Self {
            shape: self.shape.clone(),
            elements: self
                .elements
                .iter()
                .copied()
                .zip(other.elements.iter().copied())
                .map(|(left, right)| operation(left, right))
                .collect(),
            column_names: self
                .column_names
                .clone()
                .or_else(|| other.column_names.clone()),
        })
    }

    fn format_dimension(
        &self,
        formatter: &mut fmt::Formatter<'_>,
        dimension: usize,
        offset: usize,
    ) -> fmt::Result {
        formatter.write_str("[")?;
        let count = self.shape[dimension];
        let stride = self.shape[dimension + 1..].iter().product::<usize>();
        for index in 0..count {
            if index > 0 {
                formatter.write_str(",")?;
            }
            if dimension + 1 == self.shape.len() {
                write!(formatter, "{}", self.elements[offset + index])?;
            } else {
                self.format_dimension(formatter, dimension + 1, offset + index * stride)?;
            }
        }
        formatter.write_str("]")
    }
}

/// Value produced by the execution engine, including numeric tensors and records.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Null,
    Scalar(f64),
    Tensor(Tensor),
    Record(std::collections::BTreeMap<String, Value>),
    List(Vec<Value>),
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum TensorAccessor {
    Index(Value),
    Slice {
        start: Option<f64>,
        end: Option<f64>,
        step: Option<f64>,
    },
}

enum AxisSelection {
    One(usize),
    Many(Vec<usize>),
}

impl Value {
    pub fn scalar(value: f64) -> Self {
        Self::Scalar(value)
    }

    pub fn null() -> Self {
        Self::Null
    }

    pub(crate) fn is_null(&self) -> bool {
        matches!(self, Self::Null)
    }

    pub fn tensor(shape: Vec<usize>, elements: Vec<f64>) -> Result<Self, String> {
        Tensor::new(shape, elements).map(Self::Tensor)
    }

    pub fn as_scalar(&self) -> Option<f64> {
        match self {
            Self::Null => None,
            Self::Scalar(value) => Some(*value),
            Self::Tensor(_) => None,
            Self::Record(_) => None,
            Self::List(_) => None,
        }
    }

    pub fn as_tensor(&self) -> Option<&Tensor> {
        match self {
            Self::Null => None,
            Self::Scalar(_) => None,
            Self::Tensor(tensor) => Some(tensor),
            Self::Record(_) => None,
            Self::List(_) => None,
        }
    }

    pub fn is_finite(&self) -> bool {
        match self {
            Self::Null => true,
            Self::Scalar(value) => value.is_finite(),
            Self::Tensor(tensor) => tensor.elements.iter().all(|value| value.is_finite()),
            Self::Record(entries) => entries.values().all(Self::is_finite),
            Self::List(entries) => entries.iter().all(Self::is_finite),
        }
    }

    pub(crate) fn truthy(&self) -> Result<bool, String> {
        match self {
            Self::Null => Err("null cannot be used as a condition".to_string()),
            Self::Scalar(value) => Ok(*value != 0.0),
            Self::Tensor(_) => Err("a tensor cannot be used as one scalar condition".to_string()),
            Self::Record(_) => Err("a record cannot be used as one scalar condition".to_string()),
            Self::List(_) => Err("an array cannot be used as one scalar condition".to_string()),
        }
    }

    pub(crate) fn from_array_elements(elements: Vec<Self>) -> Result<Self, String> {
        if elements.is_empty() {
            return Self::tensor(vec![0], Vec::new());
        }
        if elements
            .iter()
            .any(|value| matches!(value, Self::Record(_) | Self::List(_)))
        {
            return Ok(Self::List(elements));
        }

        match &elements[0] {
            Self::Null | Self::Record(_) | Self::List(_) => {
                Err("array elements must be numeric".to_string())
            }
            Self::Scalar(_) => {
                let mut data = Vec::with_capacity(elements.len());
                for element in elements {
                    let Self::Scalar(value) = element else {
                        return Err(
                            "array literal must have a rectangular numeric shape".to_string()
                        );
                    };
                    data.push(value);
                }
                Self::tensor(vec![data.len()], data)
            }
            Self::Tensor(first) => {
                let child_shape = first.shape.clone();
                let child_size = first.elements.len();
                let mut data = Vec::with_capacity(elements.len() * child_size);
                let count = elements.len();
                for element in elements {
                    let Self::Tensor(tensor) = element else {
                        return Err(
                            "array literal must have a rectangular numeric shape".to_string()
                        );
                    };
                    if tensor.shape != child_shape {
                        return Err(
                            "array literal must have a rectangular numeric shape".to_string()
                        );
                    }
                    data.extend(tensor.elements);
                }
                let mut shape = Vec::with_capacity(child_shape.len() + 1);
                shape.push(count);
                shape.extend(child_shape);
                Self::tensor(shape, data)
            }
        }
    }

    pub(crate) fn unary(&self, operation: impl Fn(f64) -> f64) -> Self {
        match self {
            Self::Null => Self::Null,
            Self::Scalar(value) => Self::Scalar(operation(*value)),
            Self::Tensor(tensor) => Self::Tensor(tensor.map(operation)),
            Self::Record(_) => self.clone(),
            Self::List(_) => self.clone(),
        }
    }

    pub(crate) fn scale(&self, factor: f64) -> Self {
        self.unary(|value| value * factor)
    }

    pub(crate) fn binary(
        &self,
        other: &Self,
        operation: impl Fn(f64, f64) -> f64 + Copy,
    ) -> Result<Self, String> {
        match (self, other) {
            (Self::Record(_) | Self::List(_), _) | (_, Self::Record(_) | Self::List(_)) => {
                Err("record cannot be used in a numeric operation".to_string())
            }
            (Self::Null, _) | (_, Self::Null) => {
                Err("null cannot be used in a numeric operation".to_string())
            }
            (Self::Scalar(left), Self::Scalar(right)) => Ok(Self::Scalar(operation(*left, *right))),
            (Self::Tensor(left), Self::Tensor(right)) => {
                left.zip_map(right, operation).map(Self::Tensor)
            }
            (Self::Tensor(left), Self::Scalar(right)) => {
                Ok(Self::Tensor(left.map(|value| operation(value, *right))))
            }
            (Self::Scalar(left), Self::Tensor(right)) => {
                Ok(Self::Tensor(right.map(|value| operation(*left, value))))
            }
        }
    }

    pub(crate) fn euler_integrate(&self, derivative: &Self, dt: f64) -> Result<Self, String> {
        match (self, derivative) {
            (Self::Null, _) | (_, Self::Null) => Err("state values must be numeric".to_string()),
            (Self::Scalar(current), Self::Scalar(delta)) => Ok(Self::Scalar(current + delta * dt)),
            (Self::Tensor(current), Self::Tensor(delta)) => current
                .zip_map(delta, |value, derivative| value + derivative * dt)
                .map(Self::Tensor),
            _ => Err("integral requires matching numeric state and derivative".to_string()),
        }
    }

    pub(crate) fn rk4_integrate(
        &self,
        k1: &Self,
        k2: &Self,
        k3: &Self,
        k4: &Self,
        dt: f64,
    ) -> Result<Self, String> {
        match (self, k1, k2, k3, k4) {
            (Self::Null, _, _, _, _)
            | (_, Self::Null, _, _, _)
            | (_, _, Self::Null, _, _)
            | (_, _, _, Self::Null, _)
            | (_, _, _, _, Self::Null) => Err("state values must be numeric".to_string()),
            (
                Self::Scalar(current),
                Self::Scalar(k1),
                Self::Scalar(k2),
                Self::Scalar(k3),
                Self::Scalar(k4),
            ) => Ok(Self::Scalar(
                current + (dt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4),
            )),
            (
                Self::Tensor(current),
                Self::Tensor(k1),
                Self::Tensor(k2),
                Self::Tensor(k3),
                Self::Tensor(k4),
            ) if [k1, k2, k3, k4]
                .iter()
                .all(|derivative| derivative.shape == current.shape) =>
            {
                let elements = current
                    .elements
                    .iter()
                    .zip(&k1.elements)
                    .zip(&k2.elements)
                    .zip(&k3.elements)
                    .zip(&k4.elements)
                    .map(|((((current, k1), k2), k3), k4)| {
                        current + (dt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4)
                    })
                    .collect();
                Self::tensor(current.shape.clone(), elements)
            }
            _ => Err("RK4 requires matching numeric state and derivative shapes".to_string()),
        }
    }

    pub(crate) fn select(
        condition: &Self,
        when_true: &Self,
        when_false: &Self,
    ) -> Result<Self, String> {
        let Self::Tensor(condition) = condition else {
            return if condition.truthy()? {
                Ok(when_true.clone())
            } else {
                Ok(when_false.clone())
            };
        };

        let branch_elements = |value: &Self| -> Result<Vec<f64>, String> {
            match value {
                Self::Null | Self::Record(_) | Self::List(_) => {
                    Err("null or record cannot be selected element-wise".to_string())
                }
                Self::Scalar(scalar) => Ok(vec![*scalar; condition.elements.len()]),
                Self::Tensor(tensor) if tensor.shape == condition.shape => {
                    Ok(tensor.elements.clone())
                }
                Self::Tensor(_) => Err("if arguments must have matching shapes".to_string()),
            }
        };
        let true_elements = branch_elements(when_true)?;
        let false_elements = branch_elements(when_false)?;
        let elements = condition
            .elements
            .iter()
            .zip(true_elements)
            .zip(false_elements)
            .map(|((condition, when_true), when_false)| {
                if *condition != 0.0 {
                    when_true
                } else {
                    when_false
                }
            })
            .collect();
        Self::tensor(condition.shape.clone(), elements)
    }

    pub(crate) fn access(&self, accessors: &[TensorAccessor]) -> Result<Self, String> {
        match self {
            Self::Tensor(tensor) => tensor.access(accessors),
            Self::List(values) => {
                let is_matrix = !values.is_empty()
                    && values
                        .iter()
                        .all(|value| matches!(value, Self::List(_) | Self::Tensor(_)));
                if is_matrix {
                    if let [TensorAccessor::Index(Self::Tensor(indices))] = accessors {
                        let cell = |row: f64, column: f64| -> Result<Self, String> {
                            let row = normalize_index(row, values.len(), 0, 2)?;
                            values[row].access(&[TensorAccessor::Index(Self::scalar(column))])
                        };
                        if indices.shape() == [2] {
                            return cell(indices.elements()[0], indices.elements()[1]);
                        }
                        if indices.rank() == 2 && indices.shape()[1] == 2 {
                            return Ok(Self::List(
                                indices
                                    .elements()
                                    .chunks_exact(2)
                                    .map(|pair| cell(pair[0], pair[1]))
                                    .collect::<Result<Vec<_>, _>>()?,
                            ));
                        }
                    }
                }
                let Some((first, rest)) = accessors.split_first() else {
                    return Ok(self.clone());
                };
                match first {
                    TensorAccessor::Index(Self::Scalar(index)) => {
                        values[normalize_index(*index, values.len(), 0, 1)?].access_or_value(rest)
                    }
                    TensorAccessor::Index(Self::Tensor(indices)) if indices.rank() == 1 => {
                        let selected = indices
                            .elements()
                            .iter()
                            .map(|index| {
                                values[normalize_index(*index, values.len(), 0, 1)?]
                                    .access_or_value(rest)
                            })
                            .collect::<Result<Vec<_>, String>>()?;
                        Ok(Self::List(selected))
                    }
                    TensorAccessor::Slice { start, end, step } => {
                        let selected = slice_indices(values.len(), *start, *end, *step)?
                            .into_iter()
                            .map(|index| values[index].access_or_value(rest))
                            .collect::<Result<Vec<_>, _>>()?;
                        Ok(Self::List(selected))
                    }
                    _ => Err("array index must be an integer or a vector of integers".to_string()),
                }
            }
            _ => Err("indexing requires an array or matrix".to_string()),
        }
    }

    fn access_or_value(&self, rest: &[TensorAccessor]) -> Result<Self, String> {
        if rest.is_empty() {
            Ok(self.clone())
        } else {
            self.access(rest)
        }
    }
}

impl Tensor {
    fn access(&self, accessors: &[TensorAccessor]) -> Result<Value, String> {
        if accessors.is_empty() {
            return Ok(Value::Tensor(self.clone()));
        }
        if accessors.len() > self.rank() {
            return Err("too many tensor indices".to_string());
        }

        if self.rank() == 2 && accessors.len() == 1 {
            if let TensorAccessor::Index(Value::Tensor(indices)) = &accessors[0] {
                if indices.shape() == [2] {
                    let row = normalize_index(indices.elements()[0], self.shape[0], 0, 2)?;
                    let column = normalize_index(indices.elements()[1], self.shape[1], 1, 2)?;
                    return Ok(Value::scalar(self.elements[row * self.shape[1] + column]));
                }
                if indices.rank() == 2 && indices.shape()[1] == 2 {
                    let mut selected = Vec::with_capacity(indices.shape()[0]);
                    for pair in indices.elements().chunks_exact(2) {
                        let row = normalize_index(pair[0], self.shape[0], 0, 2)?;
                        let column = normalize_index(pair[1], self.shape[1], 1, 2)?;
                        selected.push(self.elements[row * self.shape[1] + column]);
                    }
                    return Value::tensor(vec![indices.shape()[0]], selected);
                }
            }
        }

        let mut selections = Vec::with_capacity(self.rank());
        let mut output_shape = Vec::with_capacity(self.rank());
        for axis in 0..self.rank() {
            let selection =
                match accessors.get(axis) {
                    Some(TensorAccessor::Index(value)) => match value {
                        Value::Null | Value::Record(_) | Value::List(_) => {
                            return Err("array index must be an integer or a vector of integers"
                                .to_string())
                        }
                        Value::Scalar(index) => AxisSelection::One(normalize_index(
                            *index,
                            self.shape[axis],
                            axis,
                            self.rank(),
                        )?),
                        Value::Tensor(indices) if indices.rank() == 1 => {
                            let selected = indices
                                .elements()
                                .iter()
                                .map(|index| {
                                    normalize_index(*index, self.shape[axis], axis, self.rank())
                                })
                                .collect::<Result<Vec<_>, _>>()?;
                            output_shape.push(selected.len());
                            AxisSelection::Many(selected)
                        }
                        Value::Tensor(_) => {
                            return Err("array index must be an integer or a vector of integers"
                                .to_string())
                        }
                    },
                    Some(TensorAccessor::Slice { start, end, step }) => {
                        let selected = slice_indices(self.shape[axis], *start, *end, *step)?;
                        output_shape.push(selected.len());
                        AxisSelection::Many(selected)
                    }
                    None => {
                        output_shape.push(self.shape[axis]);
                        AxisSelection::Many((0..self.shape[axis]).collect())
                    }
                };
            selections.push(selection);
        }

        let mut strides = vec![1; self.rank()];
        for axis in (0..self.rank().saturating_sub(1)).rev() {
            strides[axis] = strides[axis + 1] * self.shape[axis + 1];
        }
        let mut elements = Vec::new();
        self.collect_selection(&selections, &strides, 0, 0, &mut elements);

        if output_shape.is_empty() {
            return elements
                .into_iter()
                .next()
                .map(Value::scalar)
                .ok_or_else(|| "tensor index selected no value".to_string());
        }
        Value::tensor(output_shape, elements)
    }

    fn collect_selection(
        &self,
        selections: &[AxisSelection],
        strides: &[usize],
        axis: usize,
        offset: usize,
        output: &mut Vec<f64>,
    ) {
        if axis == selections.len() {
            output.push(self.elements[offset]);
            return;
        }
        match &selections[axis] {
            AxisSelection::One(index) => self.collect_selection(
                selections,
                strides,
                axis + 1,
                offset + index * strides[axis],
                output,
            ),
            AxisSelection::Many(indices) => {
                for index in indices {
                    self.collect_selection(
                        selections,
                        strides,
                        axis + 1,
                        offset + index * strides[axis],
                        output,
                    );
                }
            }
        }
    }
}

fn integer(value: f64, message: &str) -> Result<isize, String> {
    let converted = value as isize;
    if !value.is_finite() || converted as f64 != value {
        return Err(message.to_string());
    }
    Ok(converted)
}

fn normalize_index(value: f64, length: usize, axis: usize, rank: usize) -> Result<usize, String> {
    let integer_message = if rank == 2 {
        "matrix index must be a pair of integers"
    } else {
        "array index must be an integer"
    };
    let mut index = integer(value, integer_message)?;
    if index < 0 {
        index += length as isize;
    }
    if index < 0 || index >= length as isize {
        let message = match (rank, axis) {
            (2, 0) => "matrix row index out of range",
            (2, 1) => "matrix column index out of range",
            _ => "array index out of range",
        };
        return Err(message.to_string());
    }
    Ok(index as usize)
}

fn normalize_slice_bound(
    value: Option<f64>,
    length: usize,
    fallback: isize,
) -> Result<isize, String> {
    let Some(value) = value else {
        return Ok(fallback);
    };
    let mut index = integer(value, "slice bounds must be integers")?;
    if index < 0 {
        index += length as isize;
    }
    Ok(index)
}

fn slice_indices(
    length: usize,
    start: Option<f64>,
    end: Option<f64>,
    step: Option<f64>,
) -> Result<Vec<usize>, String> {
    let step = integer(step.unwrap_or(1.0), "slice step must be a non-zero integer")?;
    if step == 0 {
        return Err("slice step must be a non-zero integer".to_string());
    }
    let length = length as isize;
    let mut indices = Vec::new();
    if step > 0 {
        let mut index = normalize_slice_bound(start, length as usize, 0)?.max(0);
        let end = normalize_slice_bound(end, length as usize, length)?.min(length);
        while index < end {
            indices.push(index as usize);
            let Some(next) = index.checked_add(step) else {
                break;
            };
            index = next;
        }
    } else {
        let mut index = normalize_slice_bound(start, length as usize, length - 1)?.min(length - 1);
        let end = normalize_slice_bound(end, length as usize, -1)?.max(-1);
        while index > end {
            indices.push(index as usize);
            let Some(next) = index.checked_add(step) else {
                break;
            };
            index = next;
        }
    }
    Ok(indices)
}

impl fmt::Display for Tensor {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.format_dimension(formatter, 0, 0)
    }
}

impl fmt::Display for Value {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Null => formatter.write_str("null"),
            Self::Scalar(value) => write!(formatter, "{value}"),
            Self::Tensor(tensor) => fmt::Display::fmt(tensor, formatter),
            Self::Record(entries) => write!(formatter, "{:?}", entries),
            Self::List(entries) => write!(formatter, "{:?}", entries),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn named_columns_are_validated_and_preserved_by_numeric_operations() {
        let names = || vec![" a ".to_string(), "b".to_string()];
        let tensor = Tensor::new(vec![2, 2], vec![1.0, 2.0, 3.0, 4.0])
            .unwrap()
            .with_column_names(names())
            .unwrap();
        assert_eq!(tensor.column_names().unwrap(), &["a", "b"]);
        let value = Value::Tensor(tensor.clone());
        let result = value.binary(&Value::scalar(2.0), |a, b| a * b).unwrap();
        assert_eq!(
            result.as_tensor().unwrap().column_names().unwrap(),
            &["a", "b"]
        );
        let plain = Value::tensor(vec![2, 2], vec![0.0; 4]).unwrap();
        let result = plain.binary(&value, |a, b| a + b).unwrap();
        assert_eq!(
            result.as_tensor().unwrap().column_names().unwrap(),
            &["a", "b"]
        );
        assert!(Tensor::new(vec![2], vec![1.0, 2.0])
            .unwrap()
            .with_column_names(names())
            .is_err());
        assert!(Tensor::new(vec![1, 2], vec![1.0, 2.0])
            .unwrap()
            .with_column_names(vec!["a".into(), " a ".into()])
            .is_err());
        assert!(Tensor::new(vec![1, 2], vec![1.0, 2.0])
            .unwrap()
            .with_column_names(vec!["a".into(), " ".into()])
            .is_err());
    }

    #[test]
    fn nested_array_elements_form_a_rectangular_tensor() {
        let first = Value::from_array_elements(vec![Value::scalar(1.0), Value::scalar(2.0)])
            .expect("row should be valid");
        let second = Value::from_array_elements(vec![Value::scalar(3.0), Value::scalar(4.0)])
            .expect("row should be valid");
        let matrix =
            Value::from_array_elements(vec![first, second]).expect("matrix should be valid");
        let tensor = matrix.as_tensor().expect("matrix should be a tensor");

        assert_eq!(tensor.shape(), &[2, 2]);
        assert_eq!(tensor.elements(), &[1.0, 2.0, 3.0, 4.0]);
        assert_eq!(matrix.to_string(), "[[1,2],[3,4]]");
    }

    #[test]
    fn scalar_operations_are_broadcast_over_tensors() {
        let vector = Value::tensor(vec![2], vec![1.0, 2.0]).expect("vector should be valid");
        let result = vector
            .binary(&Value::scalar(10.0), |left, right| left + right)
            .expect("broadcast should succeed");

        assert_eq!(
            result
                .as_tensor()
                .expect("result should be a tensor")
                .elements(),
            &[11.0, 12.0]
        );
    }
}
