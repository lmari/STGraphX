// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use stgraphx_engine::compile_json;

#[test]
fn evaluates_an_algebraic_submodel_with_bound_inputs() {
    let source = r#"{
      "version": 1,
      "execution": {"t0": 0, "dt": 1, "t1": 0},
      "nodes": [
        {"id": 1, "name": "source", "type": "parameter", "valueExpression": "2"},
        {"id": 2, "name": "plant", "type": "submodel", "modelPath": "plant.json", "inputBindings": {"input": "source+1"}},
        {"id": 3, "name": "result", "type": "algebraic", "output": true, "valueExpression": "plant.output*3"}
      ],
      "edges": [],
      "submodels": {
        "plant.json": {
          "version": 1,
          "nodes": [
            {"id": 1, "name": "input", "type": "parameter", "input": true, "valueExpression": "0"},
            {"id": 2, "name": "output", "type": "algebraic", "output": true, "valueExpression": "input*2"}
          ],
          "edges": []
        }
      }
    }"#;

    let model = compile_json(source).expect("submodel bundle should compile");
    assert_eq!(model.node_count(), 2, "only parent variables are exposed");
    assert_eq!(model.evaluate().unwrap().scalar("result"), Some(18.0));
}

#[test]
fn evaluates_parameter_chains_from_a_bound_submodel_input() {
    let source = r#"{
      "version": 1,
      "execution": {"t0": 0, "dt": 1, "t1": 0},
      "nodes": [
        {"id": 1, "name": "source", "type": "parameter", "valueExpression": "2"},
        {"id": 2, "name": "plant", "type": "submodel", "modelPath": "plant.json", "inputBindings": {"input": "source"}},
        {"id": 3, "name": "result", "type": "algebraic", "output": true, "valueExpression": "plant.output"}
      ],
      "edges": [],
      "submodels": {
        "plant.json": {
          "version": 1,
          "nodes": [
            {"id": 1, "name": "input", "type": "parameter", "input": true, "valueExpression": "0"},
            {"id": 2, "name": "derived", "type": "parameter", "valueExpression": "input*2"},
            {"id": 3, "name": "output", "type": "algebraic", "output": true, "valueExpression": "derived"}
          ],
          "edges": []
        }
      }
    }"#;

    let model = compile_json(source).expect("bound parameter chains should compile");
    assert_eq!(model.evaluate().unwrap().scalar("result"), Some(4.0));
}

#[test]
fn advances_state_inside_a_submodel_with_the_parent_time_base() {
    let source = r#"{
      "version": 1,
      "execution": {"t0": 0, "dt": 1, "t1": 2},
      "nodes": [
        {"id": 1, "name": "rate", "type": "parameter", "valueExpression": "2"},
        {"id": 2, "name": "plant", "type": "submodel", "modelPath": "plant.json", "inputBindings": {"input": "rate"}},
        {"id": 3, "name": "level", "type": "algebraic", "output": true, "valueExpression": "plant.level"}
      ],
      "edges": [],
      "submodels": {
        "plant.json": {
          "version": 1,
          "nodes": [
            {"id": 1, "name": "input", "type": "parameter", "input": true, "valueExpression": "0"},
            {"id": 2, "name": "level", "type": "state", "output": true, "initialState": "input", "stateTransition": "this+input"}
          ],
          "edges": []
        }
      }
    }"#;

    let model = compile_json(source).expect("stateful submodel bundle should compile");
    let simulation = model.simulate().expect("submodel should simulate");
    let levels = simulation
        .snapshots()
        .iter()
        .map(|snapshot| snapshot.scalar("level"))
        .collect::<Vec<_>>();
    assert_eq!(levels, vec![Some(2.0), Some(4.0), Some(6.0)]);
}

#[test]
fn accepts_feedback_between_submodels_when_the_loop_contains_states() {
    let source = r#"{
      "version": 1,
      "execution": {"t0": 0, "dt": 1, "t1": 2},
      "nodes": [
        {"id": 1, "name": "aModel", "type": "submodel", "modelPath": "a.json", "inputBindings": {"fromB": "bModel.stateB"}},
        {"id": 2, "name": "bModel", "type": "submodel", "modelPath": "b.json", "inputBindings": {"fromA": "aModel.stateA"}},
        {"id": 3, "name": "a", "type": "algebraic", "output": true, "valueExpression": "aModel.stateA"},
        {"id": 4, "name": "b", "type": "algebraic", "output": true, "valueExpression": "bModel.stateB"}
      ],
      "edges": [],
      "submodels": {
        "a.json": {"version": 1, "nodes": [
          {"id": 1, "name": "fromB", "type": "parameter", "input": true, "valueExpression": "0"},
          {"id": 2, "name": "stateA", "type": "state", "output": true, "initialState": "0", "stateTransition": "this+fromB"}
        ], "edges": []},
        "b.json": {"version": 1, "nodes": [
          {"id": 1, "name": "fromA", "type": "parameter", "input": true, "valueExpression": "0"},
          {"id": 2, "name": "stateB", "type": "state", "output": true, "initialState": "1", "stateTransition": "this+fromA"}
        ], "edges": []}
      }
    }"#;

    let model = compile_json(source).expect("state-mediated feedback should compile");
    let simulation = model.simulate().expect("feedback should simulate");
    let values = simulation
        .snapshots()
        .iter()
        .map(|snapshot| (snapshot.scalar("a"), snapshot.scalar("b")))
        .collect::<Vec<_>>();
    assert_eq!(
        values,
        vec![
            (Some(0.0), Some(1.0)),
            (Some(1.0), Some(1.0)),
            (Some(2.0), Some(2.0))
        ]
    );
}
