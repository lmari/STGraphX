use stgraphx_engine::compile_json;

#[test]
fn builds_binary_grids_with_inferred_and_explicit_dimensions() {
    let model = r#"{"version":1,"nodes":[
      {"id":1,"name":"inferred","type":"algebraic","valueExpression":"grid([0,1,1],[2,0,2])"},
      {"id":2,"name":"explicit","type":"algebraic","valueExpression":"grid([1],[2],[3,4])"}
    ],"edges":[]}"#;
    let result = compile_json(model).unwrap().evaluate().unwrap();
    let inferred = result.value("inferred").unwrap().as_tensor().unwrap();
    assert_eq!(inferred.shape(), &[2, 3]);
    assert_eq!(inferred.elements(), &[0.0, 0.0, 1.0, 1.0, 0.0, 1.0]);
    let explicit = result.value("explicit").unwrap().as_tensor().unwrap();
    assert_eq!(explicit.shape(), &[3, 4]);
    assert_eq!(explicit.elements()[6], 1.0);
}

#[test]
fn rejects_coordinate_collisions() {
    let model = r#"{"version":1,"nodes":[{"id":1,"name":"x","type":"algebraic","valueExpression":"grid([0,0],[1,1])"}],"edges":[]}"#;
    assert!(compile_json(model).unwrap().evaluate().is_err());
}
