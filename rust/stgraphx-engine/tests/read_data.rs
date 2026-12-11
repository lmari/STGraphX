use stgraphx_engine::compile_json;

#[test]
fn reads_numeric_cells_and_ranges_from_the_caller_supplied_cache() {
    let model = r#"{
      "version":1,
      "execution":{"t0":0,"t1":1,"dt":1},
      "readDataCache":{"data/book.xlsx":{"Dati":{"1:1":10,"1:2":11,"2:1":20,"2:2":21}}},
      "nodes":[
        {"id":1,"name":"cell","type":"algebraic","valueExpression":"readData(\"data/book.xlsx\",\"Dati\",time+1,2)"},
        {"id":2,"name":"range","type":"algebraic","valueExpression":"readData(\"data/book.xlsx\",\"Dati\",1,1,2,2)"}
      ],"edges":[]
    }"#;
    let simulation = compile_json(model).unwrap().simulate().unwrap();
    assert_eq!(simulation.snapshots()[0].scalar("cell"), Some(11.0));
    assert_eq!(simulation.snapshots()[1].scalar("cell"), Some(21.0));
    let range = simulation.snapshots()[0]
        .value("range")
        .unwrap()
        .as_tensor()
        .unwrap();
    assert_eq!(range.shape(), &[2, 2]);
    assert_eq!(range.elements(), &[10.0, 11.0, 20.0, 21.0]);
}

#[test]
fn rejects_missing_or_non_numeric_cells() {
    let model = r#"{"version":1,"readDataCache":{"data/book.xlsx":{"Dati":{"1:1":1}}},"nodes":[{"id":1,"name":"x","type":"algebraic","valueExpression":"readData(\"data/book.xlsx\",\"Dati\",2,1)"}],"edges":[]}"#;
    assert!(compile_json(model).unwrap().evaluate().is_err());
}
