use stgraphx_engine::compile_json;

#[test]
fn evaluates_matrix_structure_functions() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"matrix","type":"parameter","valueExpression":"[[1,2],[3,4]]"},
        {"id":2,"name":"firstRow","type":"algebraic","valueExpression":"row(matrix,0)"},
        {"id":3,"name":"lastColumn","type":"algebraic","valueExpression":"col(matrix,1)"},
        {"id":4,"name":"rows","type":"algebraic","valueExpression":"nrows(matrix)"},
        {"id":5,"name":"columns","type":"algebraic","valueExpression":"ncols(matrix)"},
        {"id":6,"name":"rowSet","type":"algebraic","valueExpression":"setRow(matrix,1,9)"},
        {"id":7,"name":"columnSet","type":"algebraic","valueExpression":"setCol(matrix,0,[7,8])"},
        {"id":8,"name":"appended","type":"algebraic","valueExpression":"appendRow(matrix,[5,6])"},
        {"id":9,"name":"removed","type":"algebraic","valueExpression":"removeRow(matrix,0)"},
        {"id":10,"name":"resizedVector","type":"algebraic","valueExpression":"resize([1,2],4)"},
        {"id":11,"name":"resizedMatrix","type":"algebraic","valueExpression":"resize(matrix,3,1)"}
      ],
      "edges":[
        {"id":1,"from":1,"to":2},{"id":2,"from":1,"to":3},{"id":3,"from":1,"to":4},
        {"id":4,"from":1,"to":5},{"id":5,"from":1,"to":6},{"id":6,"from":1,"to":7},
        {"id":7,"from":1,"to":8},{"id":8,"from":1,"to":9},
        {"id":9,"from":1,"to":11}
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
            .to_vec()
    };
    assert_eq!(values("firstRow"), vec![1.0, 2.0]);
    assert_eq!(values("lastColumn"), vec![2.0, 4.0]);
    assert_eq!(evaluation.scalar("rows"), Some(2.0));
    assert_eq!(evaluation.scalar("columns"), Some(2.0));
    assert_eq!(values("rowSet"), vec![1.0, 2.0, 9.0, 9.0]);
    assert_eq!(values("columnSet"), vec![7.0, 2.0, 8.0, 4.0]);
    assert_eq!(values("appended"), vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    assert_eq!(values("removed"), vec![3.0, 4.0]);
    assert_eq!(values("resizedVector"), vec![1.0, 2.0, 0.0, 0.0]);
    assert_eq!(values("resizedMatrix"), vec![1.0, 3.0, 0.0]);
}
