use stgraphx_engine::compile_json;

#[test]
fn preserves_first_occurrence_order_for_vector_set_operations() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"left","type":"parameter","valueExpression":"[3,1,3,2]"},
        {"id":2,"name":"right","type":"parameter","valueExpression":"[2,4,1,4]"},
        {"id":3,"name":"distinct","type":"algebraic","valueExpression":"set(left)"},
        {"id":4,"name":"joined","type":"algebraic","valueExpression":"union(left,right)"},
        {"id":5,"name":"common","type":"algebraic","valueExpression":"intersection(left,right)"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":1,"to":4},{"id":3,"from":2,"to":4},
        {"id":4,"from":1,"to":5},{"id":5,"from":2,"to":5}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    let values = |name| {
        evaluation
            .value(name)
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements()
    };

    assert_eq!(values("distinct"), &[3.0, 1.0, 2.0]);
    assert_eq!(values("joined"), &[3.0, 1.0, 2.0, 4.0]);
    assert_eq!(values("common"), &[1.0, 2.0]);
}
