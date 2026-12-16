use stgraphx_engine::compile_json;

#[test]
fn sums_convert_prefixed_lengths_to_the_declared_output_unit() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"metres","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"centimetres","type":"parameter","valueExpression":"1","unit":"cm"},
        {"id":3,"name":"total","type":"algebraic","valueExpression":"metres+centimetres","unit":"m"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3}]
    }"#;
    assert_eq!(
        compile_json(model)
            .unwrap()
            .evaluate()
            .unwrap()
            .scalar("total"),
        Some(1.01)
    );
}

#[test]
fn declared_compound_unit_controls_the_result_scale() {
    let model = r#"{
      "version": 1,
      "unitDefinitions":[{"symbol":"h","expression":"3600*s"}],
      "nodes": [
        {"id":1,"name":"power","type":"parameter","valueExpression":"1","unit":"kW"},
        {"id":2,"name":"duration","type":"parameter","valueExpression":"1","unit":"h"},
        {"id":3,"name":"energy","type":"algebraic","valueExpression":"power*duration","unit":"kW*h"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3}]
    }"#;
    let energy = compile_json(model)
        .unwrap()
        .evaluate()
        .unwrap()
        .scalar("energy")
        .unwrap();
    assert!((energy - 1.0).abs() < 1e-12);
}

#[test]
fn inferred_units_are_available_to_downstream_expressions() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"metres","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"centimetres","type":"parameter","valueExpression":"1","unit":"cm"},
        {"id":3,"name":"partial","type":"algebraic","valueExpression":"metres+centimetres"},
        {"id":4,"name":"total","type":"algebraic","valueExpression":"partial+centimetres","unit":"m"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3},
        {"id":3,"from":3,"to":4},{"id":4,"from":2,"to":4}
      ]
    }"#;
    assert_eq!(
        compile_json(model)
            .unwrap()
            .evaluate()
            .unwrap()
            .scalar("total"),
        Some(1.02)
    );
}

#[test]
fn comparisons_powers_roots_and_integrals_respect_scales() {
    let model = r#"{
      "version": 1,
      "execution":{"t0":0,"dt":1,"t1":1,"timeUnit":"s"},
      "nodes": [
        {"id":1,"name":"oneMetre","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"hundredCentimetres","type":"parameter","valueExpression":"100","unit":"cm"},
        {"id":3,"name":"same","type":"algebraic","valueExpression":"oneMetre==hundredCentimetres"},
        {"id":4,"name":"area","type":"algebraic","valueExpression":"hundredCentimetres^2","unit":"m^2"},
        {"id":5,"name":"side","type":"algebraic","valueExpression":"sqrt(area)","unit":"m"},
        {"id":6,"name":"speed","type":"parameter","valueExpression":"100","unit":"cm/s"},
        {"id":7,"name":"distance","type":"state","initialState":"1","stateTransition":"integral(speed)","unit":"m"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3},
        {"id":3,"from":2,"to":4},{"id":4,"from":4,"to":5},{"id":5,"from":6,"to":7}
      ]
    }"#;
    let simulation = compile_json(model).unwrap().simulate().unwrap();
    let result = simulation.final_snapshot().unwrap();
    assert_eq!(result.scalar("same"), Some(1.0));
    assert_eq!(result.scalar("area"), Some(1.0));
    assert_eq!(result.scalar("side"), Some(1.0));
    assert_eq!(result.scalar("distance"), Some(2.0));
}

#[test]
fn conditionals_and_arrays_normalize_compatible_units() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"metres","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"centimetres","type":"parameter","valueExpression":"100","unit":"cm"},
        {"id":3,"name":"chosen","type":"algebraic","valueExpression":"if(0,metres,centimetres)","unit":"m"},
        {"id":4,"name":"values","type":"algebraic","valueExpression":"[metres,centimetres]","unit":"m"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3},
        {"id":3,"from":1,"to":4},{"id":4,"from":2,"to":4}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(evaluation.scalar("chosen"), Some(1.0));
    assert_eq!(
        evaluation
            .value("values")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 1.0]
    );
}

#[test]
fn unit_preserving_functions_and_minimum_normalize_arguments() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"metres","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"negativeCentimetres","type":"parameter","valueExpression":"-50","unit":"cm"},
        {"id":3,"name":"magnitude","type":"algebraic","valueExpression":"abs(negativeCentimetres)","unit":"m"},
        {"id":4,"name":"minimum","type":"algebraic","valueExpression":"min(metres,magnitude)","unit":"m"}
      ],
      "edges":[
        {"id":1,"from":2,"to":3},{"id":2,"from":1,"to":4},{"id":3,"from":3,"to":4}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(evaluation.scalar("magnitude"), Some(0.5));
    assert_eq!(evaluation.scalar("minimum"), Some(0.5));
}

#[test]
fn strict_compilation_rejects_incompatible_declared_units() {
    let model = r#"{
      "version": 1,
      "execution":{"strictDefinitions":true},
      "nodes": [
        {"id":1,"name":"length","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"duration","type":"parameter","valueExpression":"1","unit":"s"},
        {"id":3,"name":"invalid","type":"algebraic","valueExpression":"length+duration","unit":"m"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3}]
    }"#;
    assert!(compile_json(model).is_err());
}

#[test]
fn non_strict_unit_checks_report_without_blocking_execution() {
    let model = r#"{
      "version": 1,
      "execution":{"checkUnits":true,"strictDefinitions":false},
      "nodes": [
        {"id":1,"name":"length","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"duration","type":"parameter","valueExpression":"1","unit":"s"},
        {"id":3,"name":"result","type":"algebraic","valueExpression":"length+duration","unit":"m"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3}]
    }"#;
    assert_eq!(
        compile_json(model)
            .unwrap()
            .evaluate()
            .unwrap()
            .scalar("result"),
        Some(2.0)
    );
}

#[test]
fn disabled_unit_checks_allow_incompatible_units() {
    let model = r#"{
      "version": 1,
      "execution":{"checkUnits":false},
      "nodes": [
        {"id":1,"name":"length","type":"parameter","valueExpression":"1","unit":"m"},
        {"id":2,"name":"duration","type":"parameter","valueExpression":"1","unit":"s"},
        {"id":3,"name":"result","type":"algebraic","valueExpression":"length+duration","unit":"m"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3}]
    }"#;
    assert_eq!(
        compile_json(model)
            .unwrap()
            .evaluate()
            .unwrap()
            .scalar("result"),
        Some(2.0)
    );
}

#[test]
fn user_dimensions_starting_with_a_prefix_are_not_scaled() {
    let model = r#"{
      "version": 1,
      "execution":{"t0":0,"dt":1,"t1":1,"timeUnit":"mese"},
      "nodes": [
        {"id":1,"name":"stock","type":"state","initialState":"2","stateTransition":"this+rate*dt","unit":"Mt"},
        {"id":2,"name":"rate","type":"parameter","valueExpression":"0.4","unit":"Mt/mese"}
      ],
      "edges":[{"id":1,"from":2,"to":1}]
    }"#;
    let simulation = compile_json(model).unwrap().simulate().unwrap();
    assert_eq!(
        simulation.final_snapshot().unwrap().scalar("stock"),
        Some(2.4)
    );
}
