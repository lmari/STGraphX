use stgraphx_engine::compile_json;

#[test]
fn evaluates_standard_mathematical_constants() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id": 1, "name": "circle", "type": "algebraic", "valueExpression": "2*pi"},
        {"id": 2, "name": "natural", "type": "algebraic", "valueExpression": "log(e)"}
      ],
      "edges": []
    }"#;
    let evaluation = compile_json(model)
        .expect("constants should compile")
        .evaluate()
        .expect("constants should evaluate");

    assert!((evaluation.scalar("circle").unwrap() - 2.0 * std::f64::consts::PI).abs() < 1e-12);
    assert!((evaluation.scalar("natural").unwrap() - 1.0).abs() < 1e-12);
}

#[test]
fn model_variables_keep_precedence_over_constants() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id": 1, "name": "pi", "type": "parameter", "valueExpression": "3"},
        {"id": 2, "name": "value", "type": "algebraic", "valueExpression": "pi + 1"}
      ],
      "edges": [{"id": 1, "from": 1, "to": 2}]
    }"#;
    let evaluation = compile_json(model)
        .expect("model variable should shadow the constant")
        .evaluate()
        .expect("model should evaluate");

    assert_eq!(evaluation.scalar("value"), Some(4.0));
}
