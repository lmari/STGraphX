// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

use stgraphx_engine::compile_json;

#[test]
fn filters_matrix_rows_and_columns_by_vector_predicates() {
    let model = r#"{
      "version": 1,
      "nodes": [
        {"id":1,"name":"matrix","type":"parameter","valueExpression":"[[1,2,3],[4,5,6],[7,8,9]]"},
        {"id":2,"name":"rows","type":"algebraic","valueExpression":"filter(sum($value)>10,matrix,\"rows\")"},
        {"id":3,"name":"columns","type":"algebraic","valueExpression":"filter(sum($value)>12,matrix,\"cols\")"}
      ],
      "edges":[{"id":1,"from":1,"to":2},{"id":2,"from":1,"to":3}]
    }"#;
    let evaluation = compile_json(model).unwrap().evaluate().unwrap();
    assert_eq!(
        format!("{}", evaluation.value("rows").unwrap()),
        "[[4,5,6],[7,8,9]]"
    );
    assert_eq!(
        format!("{}", evaluation.value("columns").unwrap()),
        "[[2,3],[5,6],[8,9]]"
    );
}
