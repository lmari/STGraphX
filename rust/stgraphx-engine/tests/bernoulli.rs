use stgraphx_engine::compile_json;

#[test]
fn evaluates_bernoulli_mass_cumulative_quantile_and_seeded_samples() {
    let model = r#"{
      "version": 1,
      "execution":{"randomSeed":123456789},
      "nodes": [
        {"id":1,"name":"sample","type":"algebraic","valueExpression":"bernoulli([0.3])"},
        {"id":2,"name":"mass","type":"algebraic","valueExpression":"bernoulli([0.3],[-1,0,1,2])"},
        {"id":3,"name":"cumulative","type":"algebraic","valueExpression":"bernoulli([0.3],[-1,0,0.5,1],1)"},
        {"id":4,"name":"quantile","type":"algebraic","valueExpression":"bernoulli([0.3],[0,0.7,0.71,1],2)"}
      ],
      "edges":[]
    }"#;
    let compiled = compile_json(model).unwrap();
    let first = compiled.evaluate().unwrap();
    let second = compiled.evaluate().unwrap();

    assert!([Some(0.0), Some(1.0)].contains(&first.scalar("sample")));
    assert_eq!(first.scalar("sample"), second.scalar("sample"));
    assert_eq!(
        first.value("mass").unwrap().as_tensor().unwrap().elements(),
        &[0.0, 0.7, 0.3, 0.0]
    );
    assert_eq!(
        first
            .value("cumulative")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.7, 0.7, 1.0]
    );
    assert_eq!(
        first
            .value("quantile")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 0.0, 1.0, 1.0]
    );
}
