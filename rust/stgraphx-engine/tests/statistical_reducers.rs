use stgraphx_engine::compile_json;

#[test]
fn calculates_median_and_mode_for_vectors_and_matrix_axes() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"vector","type":"parameter","valueExpression":"[3,1,4,2]"},
        {"id":2,"name":"matrix","type":"parameter","valueExpression":"[[3,1],[1,4],[1,2]]"},
        {"id":3,"name":"vectorMedian","type":"algebraic","valueExpression":"median(vector)"},
        {"id":4,"name":"columnMedian","type":"algebraic","valueExpression":"median(matrix,0)"},
        {"id":5,"name":"rowMode","type":"algebraic","valueExpression":"mode(matrix,1)"},
        {"id":6,"name":"columnStdev","type":"algebraic","valueExpression":"stdev(matrix,0)"},
        {"id":7,"name":"correlation","type":"algebraic","valueExpression":"correlation(vector,[2,4,8,6])"}
      ],
      "edges":[
        {"id":1,"from":1,"to":3},{"id":2,"from":2,"to":4},{"id":3,"from":2,"to":5},
        {"id":4,"from":2,"to":6},{"id":5,"from":1,"to":7}
      ]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();

    assert_eq!(evaluation.scalar("vectorMedian"), Some(2.5));
    assert_eq!(
        evaluation
            .value("columnMedian")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 2.0]
    );
    assert_eq!(
        evaluation
            .value("rowMode")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[1.0, 1.0, 1.0]
    );
    let stdev = evaluation
        .value("columnStdev")
        .unwrap()
        .as_tensor()
        .unwrap()
        .elements();
    assert!((stdev[0] - 0.942_809_041_582_063_4).abs() < 1e-12);
    assert!((stdev[1] - 1.247_219_128_924_647).abs() < 1e-12);
    assert!((evaluation.scalar("correlation").unwrap() - 0.4).abs() < 1e-12);
}
