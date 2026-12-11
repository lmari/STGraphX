// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use stgraphx_engine::{compile_json, Value};

#[test]
fn supports_null_as_a_scalar_conditional_result() {
    let source = r#"{
      "version": 1,
      "execution": {"t0": 0, "dt": 1, "t1": 2},
      "nodes": [
        {"id": 1, "name": "result", "type": "algebraic", "valueExpression": "if(time<1,42,null)"}
      ],
      "edges": []
    }"#;

    let simulation = compile_json(source)
        .expect("model should compile")
        .simulate()
        .expect("model should simulate");

    assert_eq!(
        simulation.snapshots()[0].evaluation().scalar("result"),
        Some(42.0)
    );
    assert_eq!(
        simulation.snapshots()[1].evaluation().value("result"),
        Some(&Value::Null)
    );
}

#[test]
fn rejects_null_as_a_state_transition_value() {
    let source = r#"{
      "version": 1,
      "nodes": [
        {"id": 1, "name": "state", "type": "state", "initialState": "1", "stateTransition": "null"}
      ],
      "edges": []
    }"#;

    assert!(compile_json(source)
        .expect("model should compile")
        .simulate()
        .is_err());
}
