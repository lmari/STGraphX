// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use stgraphx_engine::{compile_json, Evaluation, Value};

const FIXTURE: &str = include_str!("fixtures/generated-arrays.json");
const BOUNDED_OSCILLATOR: &str = include_str!("../../../examples/bounded oscillator.json");

#[test]
fn named_matrix_operations_preserve_column_access() {
    let cases: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/named-column-operations.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let expression = case["expression"].as_str().unwrap();
        let model = serde_json::json!({"version":1,"nodes":[
            {"id":1,"name":"m","type":"parameter","valueExpression":"array([\"a\",\"b\"],3,2,$0*10+$1)"},
            {"id":2,"name":"result","type":"algebraic","valueExpression":expression},
            {"id":3,"name":"column","type":"algebraic","valueExpression":"result[\"a\"]"}
        ],"edges":[{"id":1,"from":1,"to":2},{"id":2,"from":2,"to":3}]});
        let evaluation = compile_json(&model.to_string())
            .unwrap()
            .evaluate()
            .unwrap_or_else(|error| panic!("{expression}: {error}"));
        let tensor = evaluation.value("result").unwrap().as_tensor().unwrap();
        assert_eq!(tensor.column_names().unwrap(), &["a", "b"], "{expression}");
        let rows = case["values"].as_array().unwrap();
        let expected = rows
            .iter()
            .flat_map(|row| {
                row.as_array()
                    .unwrap()
                    .iter()
                    .map(|value| value.as_f64().unwrap())
            })
            .collect::<Vec<_>>();
        assert_eq!(tensor.shape(), &[rows.len(), 2], "{expression}");
        assert_eq!(tensor.elements(), expected, "{expression}");
        let column = expected.chunks(2).map(|row| row[0]).collect::<Vec<_>>();
        assert_eq!(
            evaluation
                .value("column")
                .unwrap()
                .as_tensor()
                .unwrap()
                .elements(),
            column,
            "{expression}"
        );
    }
}

#[test]
fn named_matrix_operations_reject_changes_to_columns() {
    for (expression, message) in [
        ("append(m,[1,2,3],1)", "append axis 1"),
        ("removeAt(m,0,1)", "removeAt axis 1"),
        ("resize(m,3,3)", "resize must preserve"),
        ("filter(true,m,\"cols\")", "filter columns"),
        ("filter(true,m)", "filter elements"),
    ] {
        let model = serde_json::json!({"version":1,"nodes":[
            {"id":1,"name":"m","type":"parameter","valueExpression":"array([\"a\",\"b\"],3,2,0)"},
            {"id":2,"name":"result","type":"algebraic","valueExpression":expression}
        ],"edges":[{"id":1,"from":1,"to":2}]});
        let error = compile_json(&model.to_string())
            .unwrap()
            .evaluate()
            .unwrap_err()
            .to_string();
        assert!(error.contains(message), "{expression}: {error}");
    }
}

#[test]
fn named_matrix_columns_are_available_to_expressions() {
    let source = r#"{"version":1,"nodes":[
        {"id":1,"name":"m","type":"parameter","valueExpression":"array([\"a\",\"b\"], 3, 2, $0*10+$1)"},
        {"id":2,"name":"a","type":"algebraic","valueExpression":"m[\"a\"]"},
        {"id":3,"name":"b","type":"algebraic","valueExpression":"col(m,\"b\")"}
    ],"edges":[{"id":1,"from":1,"to":2},{"id":2,"from":1,"to":3}]}"#;
    let evaluation = compile_json(source).unwrap().evaluate().unwrap();
    assert_eq!(
        evaluation
            .value("m")
            .unwrap()
            .as_tensor()
            .unwrap()
            .column_names()
            .unwrap(),
        &["a", "b"]
    );
    assert_evaluation_tensor(&evaluation, "a", &[3], &[0.0, 10.0, 20.0]);
    assert_evaluation_tensor(&evaluation, "b", &[3], &[1.0, 11.0, 21.0]);
}

fn assert_tensor(value: Option<&Value>, shape: &[usize], elements: &[f64]) {
    let tensor = value
        .and_then(Value::as_tensor)
        .expect("value should be a tensor");
    assert_eq!(tensor.shape(), shape);
    assert_eq!(tensor.elements(), elements);
}

fn assert_tensor_close(value: Option<&Value>, shape: &[usize], elements: &[f64], tolerance: f64) {
    let tensor = value
        .and_then(Value::as_tensor)
        .expect("value should be a tensor");
    assert_eq!(tensor.shape(), shape);
    assert_eq!(tensor.elements().len(), elements.len());
    for (actual, expected) in tensor.elements().iter().zip(elements) {
        assert!((actual - expected).abs() <= tolerance);
    }
}

fn assert_evaluation_tensor(
    evaluation: &Evaluation,
    name: &str,
    shape: &[usize],
    elements: &[f64],
) {
    assert_tensor(evaluation.value(name), shape, elements);
}

#[test]
fn evaluates_generated_arrays_append_remove_and_global_parameters() {
    let model = compile_json(FIXTURE).expect("fixture should compile");
    let evaluation = model.evaluate().expect("fixture should evaluate");

    assert_evaluation_tensor(&evaluation, "indices", &[3], &[0.0, 1.0, 2.0]);
    assert_evaluation_tensor(&evaluation, "selected", &[2], &[2.0, 5.0]);
    assert_evaluation_tensor(&evaluation, "generatedGrid", &[2, 2], &[2.0, 5.0, 4.0, 7.0]);
    assert_evaluation_tensor(&evaluation, "joined", &[5], &[-1.0, 0.0, 1.0, 2.0, 3.0]);
    assert_evaluation_tensor(
        &evaluation,
        "rows",
        &[3, 2],
        &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
    );
    assert_evaluation_tensor(
        &evaluation,
        "columns",
        &[2, 3],
        &[1.0, 2.0, 5.0, 3.0, 4.0, 6.0],
    );
    assert_evaluation_tensor(&evaluation, "tailRemoved", &[2], &[0.0, 1.0]);
    assert_evaluation_tensor(&evaluation, "headRemoved", &[2], &[1.0, 2.0]);
    assert_evaluation_tensor(
        &evaluation,
        "tailRowsRemoved",
        &[2, 2],
        &[1.0, 2.0, 3.0, 4.0],
    );
    assert_evaluation_tensor(&evaluation, "headRowsRemoved", &[1, 2], &[5.0, 6.0]);
    assert_evaluation_tensor(
        &evaluation,
        "transposedMatrix",
        &[3, 2],
        &[1.0, 4.0, 2.0, 5.0, 3.0, 6.0],
    );
    assert_evaluation_tensor(&evaluation, "transposedVector", &[3, 1], &[1.0, 2.0, 3.0]);
    assert_evaluation_tensor(&evaluation, "position", &[3], &[0.0, 0.0, 0.0]);

    let simulation = model.simulate().expect("fixture should simulate");
    let final_snapshot = simulation
        .final_snapshot()
        .expect("simulation should produce snapshots");
    assert_tensor(final_snapshot.value("position"), &[3], &[0.5, 0.5, 0.5]);
}

#[test]
fn bounded_oscillator_example_compiles_and_evaluates() {
    let model = compile_json(BOUNDED_OSCILLATOR).expect("bounded oscillator should compile");
    let evaluation = model
        .evaluate()
        .expect("bounded oscillator should evaluate at t0");

    assert_evaluation_tensor(&evaluation, "p", &[2], &[0.1, 0.29]);
    assert_evaluation_tensor(&evaluation, "v", &[2], &[0.0, 0.0]);
    assert_tensor_close(evaluation.value("d"), &[3], &[0.1, 0.19, 0.71], 1e-14);

    let acceleration = evaluation
        .value("a")
        .and_then(Value::as_tensor)
        .expect("acceleration should be a vector");
    let expected = [
        0.02 * (1.0 / 0.1_f64.powi(2) - 1.0 / 0.19_f64.powi(2)),
        0.02 * (1.0 / 0.19_f64.powi(2) - 1.0 / 0.71_f64.powi(2)),
    ];
    assert_eq!(acceleration.shape(), &[2]);
    for (actual, expected) in acceleration.elements().iter().zip(expected) {
        assert!((actual - expected).abs() < 1e-12);
    }
}
