use stgraphx_engine::compile_json;

#[test]
fn evaluates_uniform_sampling_density_cumulative_and_quantile() {
    let model = r#"{
      "version": 1,
      "execution":{"randomSeed":123456789},
      "nodes": [
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"uniform([2,6])"},
        {"id":2,"name":"density","type":"algebraic","valueExpression":"uniform([2,6],4)"},
        {"id":3,"name":"cumulative","type":"algebraic","valueExpression":"uniform([2,6],[1,4,7],1)"},
        {"id":4,"name":"quantile","type":"algebraic","valueExpression":"uniform([2,6],0.25,2)"}
      ],
      "edges":[]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert!((evaluation.scalar("sample").unwrap() - 5.883_088_446_222_246).abs() < 1e-12);
    assert_eq!(evaluation.scalar("density"), Some(0.25));
    assert_eq!(
        evaluation
            .value("cumulative")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.5, 1.0]
    );
    assert_eq!(evaluation.scalar("quantile"), Some(3.0));
}
