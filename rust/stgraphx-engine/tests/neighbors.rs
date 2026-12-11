use stgraphx_engine::compile_json;

#[test]
fn returns_matrix_neighbors_with_boundary_and_toroidal_options() {
    let model = r#"{
      "version":1,
      "nodes":[
        {"id":1,"name":"corner","type":"algebraic","valueExpression":"neighbors([[1,2,3],[4,5,6],[7,8,9]],0,0)"},
        {"id":2,"name":"cross","type":"algebraic","valueExpression":"neighbors([[1,2,3],[4,5,6],[7,8,9]],1,1,0)"},
        {"id":3,"name":"wrapped","type":"algebraic","valueExpression":"neighbors([[1,2],[3,4]],0,0,1,1)"}
      ],"edges":[]
    }"#;
    let result = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(
        result
            .value("corner")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 4.0, 5.0]
    );
    assert_eq!(
        result
            .value("cross")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 4.0, 6.0, 8.0]
    );
    assert_eq!(
        result
            .value("wrapped")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[4.0, 3.0, 2.0]
    );
}
