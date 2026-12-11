use stgraphx_engine::compile_json;

#[test]
fn evaluates_extended_vectorized_math_functions() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"values","type":"parameter","valueExpression":"[-1.5,0,1.5]"},
        {"id":2,"name":"rounded","type":"algebraic","valueExpression":"round(values)"},
        {"id":3,"name":"positive","type":"algebraic","valueExpression":"pos(values)"},
        {"id":4,"name":"angles","type":"algebraic","valueExpression":"[asin(1),acos(1),atan(1),atan2(1,1)]"},
        {"id":5,"name":"hyperbolic","type":"algebraic","valueExpression":"[sinh(0),cosh(0),tanh(0)]"}
      ],
      "edges":[{"id":1,"from":1,"to":2},{"id":2,"from":1,"to":3}]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(
        evaluation
            .value("rounded")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[-1.0, 0.0, 2.0]
    );
    assert_eq!(
        evaluation
            .value("positive")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.0, 1.5]
    );
    let angles = evaluation
        .value("angles")
        .unwrap()
        .as_tensor()
        .unwrap()
        .elements();
    assert!((angles[0] - std::f64::consts::FRAC_PI_2).abs() < 1e-12);
    assert_eq!(angles[1], 0.0);
    assert!((angles[2] - std::f64::consts::FRAC_PI_4).abs() < 1e-12);
    assert!((angles[3] - std::f64::consts::FRAC_PI_4).abs() < 1e-12);
    assert_eq!(
        evaluation
            .value("hyperbolic")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 0.0]
    );
}
