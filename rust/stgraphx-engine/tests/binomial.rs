use stgraphx_engine::compile_json;

#[test]
fn evaluates_binomial_mass_cumulative_quantile_and_seeded_samples() {
    let model = r#"{
      "version": 1,
      "execution":{"randomSeed":123456789},
      "nodes": [
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"binomial([3,0.5])"},
        {"id":2,"name":"mass","type":"algebraic","valueExpression":"binomial([3,0.5],[-1,0,1,2,3,4])"},
        {"id":3,"name":"cumulative","type":"algebraic","valueExpression":"binomial([3,0.5],[-1,0,1,3],1)"},
        {"id":4,"name":"quantile","type":"algebraic","valueExpression":"binomial([3,0.5],[0,0.125,0.126,1],2)"}
      ],
      "edges":[]
    }"#;
    let compiled = compile_json(model).unwrap();
    let first = compiled.evaluate().unwrap();
    let second = compiled.evaluate().unwrap();

    let sample = first.scalar("sample").unwrap();
    assert!((0.0..=3.0).contains(&sample));
    assert_eq!(Some(sample), second.scalar("sample"));
    assert_close(
        first.value("mass").unwrap().as_tensor().unwrap().elements(),
        &[0.0, 0.125, 0.375, 0.375, 0.125, 0.0],
    );
    assert_close(
        first
            .value("cumulative")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.125, 0.5, 1.0],
    );
    assert_close(
        first
            .value("quantile")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.0, 1.0, 3.0],
    );
}

fn assert_close(actual: &[f64], expected: &[f64]) {
    assert_eq!(actual.len(), expected.len());
    assert!(
        actual
            .iter()
            .zip(expected)
            .all(|(actual, expected)| (actual - expected).abs() < 1e-12),
        "expected {expected:?}, found {actual:?}"
    );
}

#[test]
fn rejects_invalid_binomial_parameters() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"binomial([2.5,0.5])"}
      ],
      "edges":[]
    }"#;
    let compiled = compile_json(model).unwrap();
    assert!(compiled.evaluate().is_err());
}
