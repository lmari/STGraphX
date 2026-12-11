use stgraphx_engine::compile_json;

#[test]
fn interpolates_piecewise_signals_and_clamps_endpoints() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"cx","type":"parameter","valueExpression":"[0,2,5]"},
        {"id":2,"name":"cy","type":"parameter","valueExpression":"[0,10,4]"},
        {"id":3,"name":"scalar","type":"algebraic","valueExpression":"piecewise(cx,cy,1)"},
        {"id":4,"name":"vector","type":"algebraic","valueExpression":"piecewise(cx,cy,[-1,2,3.5,9])"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3},
        {"id":3,"from":1,"to":4},{"id":4,"from":2,"to":4}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(evaluation.scalar("scalar"), Some(5.0));
    assert_eq!(
        evaluation
            .value("vector")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 10.0, 7.0, 4.0]
    );
}

#[test]
fn interpolates_natural_cubic_splines_and_clamps_endpoints() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"cx","type":"parameter","valueExpression":"[0,1,2]"},
        {"id":2,"name":"cy","type":"parameter","valueExpression":"[0,1,0]"},
        {"id":3,"name":"value","type":"algebraic","valueExpression":"spline(cx,cy,0.5)"},
        {"id":4,"name":"values","type":"algebraic","valueExpression":"spline(cx,cy,[-1,1,3])"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":3},
        {"id":3,"from":1,"to":4},{"id":4,"from":2,"to":4}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert!((evaluation.scalar("value").unwrap() - 0.6875).abs() < 1e-12);
    assert_eq!(
        evaluation
            .value("values")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 0.0]
    );
}
