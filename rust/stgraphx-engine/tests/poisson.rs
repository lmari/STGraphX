use stgraphx_engine::compile_json;

#[test]
fn evaluates_poisson_mass_cumulative_quantile_and_seeded_samples() {
    let model = r#"{"version":1,"execution":{"randomSeed":123456789},"nodes":[
      {"id":1,"name":"sample","type":"algebraic","valueExpression":"poisson([2])"},
      {"id":2,"name":"mass","type":"algebraic","valueExpression":"poisson([2],[-1,0,1,2])"},
      {"id":3,"name":"cdf","type":"algebraic","valueExpression":"poisson([2],[-1,0,1,2],1)"},
      {"id":4,"name":"quantile","type":"algebraic","valueExpression":"poisson([2],[0,0.14,0.15,1],2)"}
    ],"edges":[]}"#;
    let compiled = compile_json(model).unwrap();
    let first = compiled.evaluate().unwrap();
    let second = compiled.evaluate().unwrap();
    assert!(first.scalar("sample").unwrap() >= 0.0);
    assert_eq!(first.scalar("sample"), second.scalar("sample"));
    assert_close(
        first.value("mass").unwrap().as_tensor().unwrap().elements(),
        &[
            0.0,
            0.1353352832366127,
            0.2706705664732254,
            0.2706705664732254,
        ],
    );
    assert_close(
        first.value("cdf").unwrap().as_tensor().unwrap().elements(),
        &[
            0.0,
            0.1353352832366127,
            0.4060058497098381,
            0.6766764161830635,
        ],
    );
    assert_eq!(
        first
            .value("quantile")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 1.0, 100.0]
    );
}

fn assert_close(actual: &[f64], expected: &[f64]) {
    assert!(
        actual
            .iter()
            .zip(expected)
            .all(|(a, e)| (a - e).abs() < 1e-12),
        "expected {expected:?}, found {actual:?}"
    );
}
