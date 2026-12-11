use stgraphx_engine::compile_json;

#[test]
fn finds_first_minimum_and_maximum_indices_in_vectors_and_matrices() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"vector","type":"parameter","valueExpression":"[2,7,7,4]"},
        {"id":2,"name":"matrix","type":"parameter","valueExpression":"[[3,1],[1,4]]"},
        {"id":3,"name":"vectorMaximum","type":"algebraic","valueExpression":"argmax(vector)"},
        {"id":4,"name":"matrixMinimum","type":"algebraic","valueExpression":"argmin(matrix)"}
      ],
      "edges":[{"id":1,"from":1,"to":3},{"id":2,"from":2,"to":4}]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(evaluation.scalar("vectorMaximum"), Some(1.0));
    assert_eq!(
        evaluation
            .value("matrixMinimum")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0]
    );
}
