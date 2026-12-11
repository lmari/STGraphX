use stgraphx_engine::compile_json;

#[test]
fn fits_linear_and_polynomial_regressions() {
    let model = r#"{"version":1,"nodes":[
      {"id":1,"name":"line","type":"algebraic","valueExpression":"linearRegression([0,1,2,3],[2,5,8,11])"},
      {"id":2,"name":"quadratic","type":"algebraic","valueExpression":"polynomialRegression([-2,-1,0,1,2],[9,2,1,6,17],2)"}
    ],"edges":[]}"#;
    let result = compile_json(model).unwrap().evaluate().unwrap();
    assert_close(
        result
            .value("line")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 3.0, 1.0, 0.0],
    );
    assert_close(
        result
            .value("quadratic")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 2.0, 3.0, 1.0, 0.0],
    );
}

#[test]
fn rejects_degenerate_regression_inputs() {
    let model = r#"{"version":1,"nodes":[{"id":1,"name":"x","type":"algebraic","valueExpression":"linearRegression([1,1],[2,3])"}],"edges":[]}"#;
    assert!(compile_json(model).unwrap().evaluate().is_err());
}

fn assert_close(actual: &[f64], expected: &[f64]) {
    assert_eq!(actual.len(), expected.len());
    assert!(
        actual
            .iter()
            .zip(expected)
            .all(|(a, e)| (a - e).abs() < 1e-10),
        "expected {expected:?}, found {actual:?}"
    );
}
