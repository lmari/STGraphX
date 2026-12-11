use stgraphx_engine::compile_json;

#[test]
fn evaluates_exponential_density_cumulative_quantile_and_seeded_samples() {
    let model = r#"{
      "version": 1,
      "execution":{"randomSeed":123456789},
      "nodes": [
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"exponential([2])"},
        {"id":2,"name":"density","type":"algebraic","valueExpression":"exponential([2],1)"},
        {"id":3,"name":"cumulative","type":"algebraic","valueExpression":"exponential([2],[0,1],1)"},
        {"id":4,"name":"quantile","type":"algebraic","valueExpression":"exponential([2],0.5,2)"}
      ],
      "edges":[]
    }"#;
    let compiled = compile_json(model).unwrap();
    let first = compiled.evaluate().unwrap();
    let second = compiled.evaluate().unwrap();

    assert!(first.scalar("sample").unwrap().is_finite());
    assert!(first.scalar("sample").unwrap() > 0.0);
    assert_eq!(first.scalar("sample"), second.scalar("sample"));
    assert!((first.scalar("density").unwrap() - 2.0 * (-2.0f64).exp()).abs() < 1e-12);
    assert_eq!(
        first
            .value("cumulative")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0 - (-2.0f64).exp()]
    );
    assert!((first.scalar("quantile").unwrap() - std::f64::consts::LN_2 / 2.0).abs() < 1e-12);
}
