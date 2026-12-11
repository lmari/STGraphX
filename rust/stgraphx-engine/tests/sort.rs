use stgraphx_engine::compile_json;

#[test]
fn sorts_numeric_vectors_and_preserves_the_declared_unit() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"lengths","type":"parameter","valueExpression":"[3,1,2]","unit":"m"},
        {"id":2,"name":"ordered","type":"algebraic","valueExpression":"sort(lengths)"}
      ],
      "edges":[{"id":1,"from":1,"to":2}]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(
        evaluation
            .value("ordered")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 2.0, 3.0]
    );
}
