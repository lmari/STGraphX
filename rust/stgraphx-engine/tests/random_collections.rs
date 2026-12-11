use stgraphx_engine::compile_json;

#[test]
fn chooses_and_shuffles_collections_with_the_seeded_generator() {
    let model = r#"{
      "version": 1,
      "execution":{"randomSeed":123},
      "nodes": [
        {"id":1,"name":"choice","type":"algebraic","valueExpression":"choice([10,20,30])"},
        {"id":2,"name":"shuffled","type":"algebraic","valueExpression":"shuffle([1,2,3,4])"}
      ],
      "edges":[]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(evaluation.scalar("choice"), Some(20.0));
    assert_eq!(
        evaluation
            .value("shuffled")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 2.0, 3.0, 4.0]
    );
    let matrix_model = r#"{
      "version": 1,
      "execution":{"randomSeed":123},
      "nodes":[{"id":1,"name":"row","type":"algebraic","valueExpression":"choice([[1,2],[3,4]])"}],
      "edges":[]
    }"#;
    let matrix_evaluation = compile_json(matrix_model).unwrap().evaluate().unwrap();
    assert_eq!(
        matrix_evaluation
            .value("row")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 2.0]
    );
}
