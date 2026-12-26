// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use stgraphx_engine::{check_compatibility_json, compile_json, Value};

const FIXTURE: &str = include_str!("fixtures/records.json");
const ARRAY_FIXTURE: &str = include_str!("fixtures/record-arrays.json");

#[test]
fn evaluates_arrays_of_records_and_operations() {
    assert!(check_compatibility_json(ARRAY_FIXTURE).unwrap().is_empty());
    let result = compile_json(ARRAY_FIXTURE).unwrap().evaluate().unwrap();
    let Value::List(records) = result.value("d").unwrap() else {
        panic!("expected a list")
    };
    assert_eq!(records.len(), 3);
    assert_eq!(result.scalar("first"), Some(0.0));
    assert_eq!(result.scalar("last"), Some(20.0));
    assert_eq!(result.scalar("length"), Some(3.0));
    assert_eq!(result.scalar("gridValue"), Some(10.0));
    assert_eq!(result.scalar("gridCoordinate"), Some(10.0));
    assert_eq!(
        result
            .value("gridSize")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 2.0]
    );
    assert_eq!(
        result
            .value("gridMapped")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 10.0, 11.0]
    );
    assert_eq!(
        result
            .value("mapped")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 2.0]
    );
    for (name, length) in [
        ("selected", 2),
        ("sliced", 2),
        ("filtered", 2),
        ("extended", 4),
        ("changed", 3),
        ("shortened", 2),
        ("removed", 2),
    ] {
        let Value::List(values) = result.value(name).unwrap() else {
            panic!("{name} must be a list")
        };
        assert_eq!(values.len(), length, "{name}");
    }
}

#[test]
fn record_array_state_can_grow_from_empty() {
    let model = compile_json(include_str!("fixtures/record-array-state.json")).unwrap();
    let simulation = model.simulate().unwrap();
    let last = simulation.final_snapshot().unwrap();
    assert_eq!(last.scalar("countHistory"), Some(3.0));
    let Value::List(items) = last.value("history").unwrap() else {
        panic!("expected a list")
    };
    assert_eq!(items.len(), 3);
}

#[test]
fn evaluates_records_and_field_access() {
    assert!(check_compatibility_json(FIXTURE).unwrap().is_empty());
    let result = compile_json(FIXTURE).unwrap().evaluate().unwrap();
    let Value::Record(fields) = result.value("n1").unwrap() else {
        panic!("expected a record")
    };
    assert_eq!(fields["a"].as_scalar(), Some(123.0));
    assert_eq!(
        fields["b"].as_tensor().unwrap().elements(),
        &[0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0]
    );
    assert_eq!(result.scalar("n2"), Some(129.0));
}

#[test]
fn rejects_duplicate_or_unsafe_fields() {
    for expression in ["{a:1,a:2}", "{constructor:1}", "{__proto__:1}"] {
        let model = serde_json::json!({"version":1,"nodes":[{"id":1,"name":"n1","type":"algebraic","valueExpression":expression}],"edges":[]});
        assert!(compile_json(&model.to_string()).is_err(), "{expression}");
    }
}

#[test]
fn record_fields_and_string_literals_are_preserved_in_submodels() {
    let source = r#"{"version":1,"nodes":[
      {"id":1,"name":"plant","type":"submodel","modelPath":"plant.json"},
      {"id":2,"name":"y","type":"algebraic","valueExpression":"plant.out.a"}
    ],"edges":[{"id":1,"from":1,"to":2}],"submodels":{"plant.json":{"version":1,"nodes":[
      {"id":1,"name":"a","type":"parameter","valueExpression":"5"},
      {"id":2,"name":"out","type":"algebraic","output":true,"valueExpression":"{a:a, other:{a:2}}"}
    ],"edges":[{"id":1,"from":1,"to":2}]}}}"#;
    let result = compile_json(source).unwrap().evaluate().unwrap();
    assert_eq!(result.scalar("y"), Some(5.0));
}

#[test]
fn named_matrix_inside_record_keeps_its_schema_for_column_access() {
    let source = r#"{"version":1,"nodes":[
      {"id":1,"name":"d","type":"algebraic","valueExpression":"{inner:{data:array([\"x\",\"y\"],2,2,$0*10+$1)}}"},
      {"id":2,"name":"x","type":"algebraic","valueExpression":"col(d.inner.data,\"x\")"}
    ],"edges":[{"id":1,"from":1,"to":2}]}"#;
    let result = compile_json(source).unwrap().evaluate().unwrap();
    assert_eq!(
        result.value("x").unwrap().as_tensor().unwrap().elements(),
        &[0.0, 10.0]
    );
}
