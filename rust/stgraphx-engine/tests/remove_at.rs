use stgraphx_engine::compile_json;

#[test]
fn removes_vector_items_and_matrix_rows_or_columns() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"vector","type":"parameter","valueExpression":"[1,2,3]"},
        {"id":2,"name":"matrix","type":"parameter","valueExpression":"[[1,2,3],[4,5,6]]"},
        {"id":3,"name":"vectorOut","type":"algebraic","valueExpression":"removeAt(vector,-2)"},
        {"id":4,"name":"rowsOut","type":"algebraic","valueExpression":"removeAt(matrix,0)"},
        {"id":5,"name":"columnsOut","type":"algebraic","valueExpression":"removeAt(matrix,1,1)"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":4},{"id":3,"from":2,"to":5}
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

    assert_eq!(values("vectorOut"), &[1.0, 3.0]);
    assert_eq!(values("rowsOut"), &[4.0, 5.0, 6.0]);
    assert_eq!(values("columnsOut"), &[1.0, 3.0, 4.0, 6.0]);
}
