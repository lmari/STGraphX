use stgraphx_engine::compile_json;

#[test]
fn evaluates_gaussian_density_cumulative_quantile_and_seeded_samples() {
    let model = r#"{
      "version":1,
      "execution":{"randomSeed":123456789},
      "nodes":[
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"gaussian([2,3])"},
        {"id":2,"name":"density","type":"algebraic","valueExpression":"gaussian([0,1],0)"},
        {"id":3,"name":"cumulative","type":"algebraic","valueExpression":"gaussian([0,1],[-1,0,1],1)"},
        {"id":4,"name":"quantile","type":"algebraic","valueExpression":"gaussian([0,1],[0.5,0.975],2)"}
      ],"edges":[]
    }"#;
    let compiled = compile_json(model).unwrap();
    let first = compiled.evaluate().unwrap();
    let second = compiled.evaluate().unwrap();
    assert!(first.scalar("sample").unwrap().is_finite());
    assert_eq!(first.scalar("sample"), second.scalar("sample"));
    assert_close(
        first.scalar("density").unwrap(),
        1.0 / (2.0 * std::f64::consts::PI).sqrt(),
        1e-12,
    );
    let cdf = first
        .value("cumulative")
        .unwrap()
        .as_tensor()
        .unwrap()
        .elements();
    assert_close(cdf[0], 0.158_655, 1e-5);
    assert_close(cdf[1], 0.5, 1e-8);
    assert_close(cdf[2], 0.841_345, 1e-5);
    let quantile = first
        .value("quantile")
        .unwrap()
        .as_tensor()
        .unwrap()
        .elements();
    assert_close(quantile[0], 0.0, 1e-12);
    assert_close(quantile[1], 1.959_964, 1e-5);
}

#[test]
fn rejects_invalid_gaussian_quantiles() {
    let model = r#"{"version":1,"nodes":[{"id":1,"name":"x","type":"algebraic","valueExpression":"gaussian([0,1],1,2)"}],"edges":[]}"#;
    assert!(compile_json(model).unwrap().evaluate().is_err());
}

fn assert_close(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() < tolerance,
        "expected {expected}, found {actual}"
    );
}
