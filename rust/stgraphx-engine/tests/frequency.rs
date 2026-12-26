use stgraphx_engine::compile_json;

#[test]
fn builds_category_and_equal_width_frequency_tables() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"values","type":"parameter","valueExpression":"[0,1,1,2]"},
        {"id":2,"name":"categories","type":"algebraic","valueExpression":"frequency(values)"},
        {"id":3,"name":"bins","type":"algebraic","valueExpression":"frequency(values,2)"},
        {"id":4,"name":"explicit","type":"algebraic","valueExpression":"frequency(values,[2,0,9],\"categories\")"},
        {"id":5,"name":"edges","type":"algebraic","valueExpression":"frequency(values,[0,1,2],\"edges\")"},
        {"id":6,"name":"nullMode","type":"algebraic","valueExpression":"frequency(values,2,if(1,null,0))"}
      ],
      "edges":[{"id":1,"from":1,"to":2},{"id":2,"from":1,"to":3},{"id":3,"from":1,"to":4},{"id":4,"from":1,"to":5},{"id":5,"from":1,"to":6}]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(
        evaluation
            .value("categories")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.0, 1.0, 1.0, 2.0, 2.0, 1.0]
    );
    assert_eq!(
        evaluation
            .value("bins")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.5, 1.0, 1.5, 3.0]
    );
    assert_eq!(
        evaluation
            .value("nullMode")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.5, 1.0, 1.5, 3.0]
    );
    assert_eq!(
        evaluation
            .value("explicit")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 1.0, 0.0, 1.0, 9.0, 0.0]
    );
    assert_eq!(
        evaluation
            .value("edges")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[0.5, 1.0, 1.5, 3.0]
    );
}
