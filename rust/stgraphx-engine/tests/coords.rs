use stgraphx_engine::compile_json;

#[test]
fn returns_coordinates_for_non_zero_and_selected_matrix_values() {
    let model = r#"{
      "version":1,
      "nodes":[
        {"id":1,"name":"nonZero","type":"algebraic","valueExpression":"coords([[0,2,0],[3,0,2]])"},
        {"id":2,"name":"selected","type":"algebraic","valueExpression":"coords([[0,2,0],[3,0,2]],2)"}
      ],"edges":[]
    }"#;
    let result = compile_json(model).unwrap().evaluate().unwrap();
    let non_zero = result.value("nonZero").unwrap().as_tensor().unwrap();
    assert_eq!(non_zero.shape(), &[3, 2]);
    assert_eq!(non_zero.elements(), &[0.0, 1.0, 1.0, 0.0, 1.0, 2.0]);
    let selected = result.value("selected").unwrap().as_tensor().unwrap();
    assert_eq!(selected.shape(), &[2, 2]);
    assert_eq!(selected.elements(), &[0.0, 1.0, 1.0, 2.0]);
}
