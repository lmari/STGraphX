use stgraphx_engine::{compile_json, Value};

#[test]
fn reduces_vectors_and_matrix_axes() {
    let model = r#"{"version":1,"nodes":[
        {"id":1,"name":"total","type":"algebraic","valueExpression":"reduce(+, [1,2,3], 10)"},
        {"id":2,"name":"columns","type":"algebraic","valueExpression":"reduce(*, [[1,2],[3,4]], 0, 2)"},
        {"id":3,"name":"rows","type":"algebraic","valueExpression":"reduce(max, [[1,2],[3,4]], 1)"},
        {"id":4,"name":"power","type":"algebraic","valueExpression":"reduce(pow,[2,3,2])"},
        {"id":5,"name":"less","type":"algebraic","valueExpression":"reduce(<,[1,3,2])"},
        {"id":6,"name":"logicalAnd","type":"algebraic","valueExpression":"reduce(&&,[1,2,3])"},
        {"id":7,"name":"logicalOr","type":"algebraic","valueExpression":"reduce(||,[0,0,7])"},
        {"id":8,"name":"equal","type":"algebraic","valueExpression":"reduce(==,[1,1,1])"},
        {"id":9,"name":"strict","type":"algebraic","valueExpression":"reduce(===,[1,1,1])"},
        {"id":10,"name":"unequal","type":"algebraic","valueExpression":"reduce(!=,[1,2,1])"},
        {"id":11,"name":"strictUnequal","type":"algebraic","valueExpression":"reduce(!==,[1,2,1])"},
        {"id":12,"name":"nullInit","type":"algebraic","valueExpression":"reduce(+,[1,2],null)"},
        {"id":13,"name":"emptyInit","type":"algebraic","valueExpression":"reduce(+,[],null)"},
        {"id":14,"name":"nullMatrix","type":"algebraic","valueExpression":"reduce(+,[[1,2],[3,4]],0,null)"}
    ],"edges":[]}"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(evaluation.value("total").unwrap().as_scalar(), Some(16.0));
    assert_eq!(evaluation.value("power").unwrap().as_scalar(), Some(64.0));
    assert_eq!(evaluation.scalar("less"), Some(1.0));
    assert_eq!(evaluation.scalar("logicalAnd"), Some(3.0));
    assert_eq!(evaluation.scalar("logicalOr"), Some(7.0));
    assert_eq!(evaluation.scalar("equal"), Some(1.0));
    assert_eq!(evaluation.scalar("strict"), Some(0.0));
    assert_eq!(evaluation.scalar("unequal"), Some(0.0));
    assert_eq!(evaluation.scalar("strictUnequal"), Some(1.0));
    assert_eq!(evaluation.scalar("nullInit"), Some(3.0));
    assert_eq!(evaluation.value("emptyInit"), Some(&Value::Null));
    assert_eq!(
        evaluation
            .value("nullMatrix")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[4.0, 6.0]
    );
    assert_eq!(
        evaluation
            .value("columns")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[6.0, 16.0]
    );
    assert_eq!(
        evaluation
            .value("rows")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[2.0, 4.0]
    );
}

#[test]
fn local_reducer_and_recursive_dependencies() {
    let source = r#"{"version":1,"localFunctions":[{"name":"combine","params":["a","b"],"expression":"a*2+b"}],"nodes":[{"id":1,"name":"result","type":"algebraic","valueExpression":"reduce(combine,[1,2,3],0)"},{"id":2,"name":"matrix","type":"algebraic","valueExpression":"reduce(combine,[[1,2],[3,4]],1,0)"}],"edges":[]}"#;
    let result = compile_json(source).unwrap().evaluate().unwrap();
    assert_eq!(result.scalar("result"), Some(11.0));
    assert_eq!(
        result
            .value("matrix")
            .unwrap()
            .as_tensor()
            .unwrap()
            .elements(),
        &[4.0, 10.0]
    );
    let cycle = r#"{"version":1,"localFunctions":[{"name":"f","params":["a","b"],"expression":"reduce(f,[a,b])"}],"nodes":[]}"#;
    assert!(compile_json(cycle).is_err());
}
