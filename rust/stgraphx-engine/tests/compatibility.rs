// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use stgraphx_engine::check_compatibility_json;

#[test]
fn reports_multiple_unsupported_functions_without_running_expressions() {
    let source = r#"{"version":1,"execution":{"integrator":"rk4"},"nodes":[
      {"id":1,"name":"a","type":"algebraic","valueExpression":"if(0,agents(3),sin(1))"},
      {"id":2,"name":"b","type":"algebraic","valueExpression":"kMeansFit(1)+other(2)"},
      {"id":3,"name":"s","type":"state","initialState":"0","stateTransition":"integral(1)+integral(2)"}
    ],"localFunctions":[{"name":"f","params":["x"],"expression":"unknown(x)"}],"edges":[]}"#;
    let issues = check_compatibility_json(source).unwrap();
    assert_eq!(issues.len(), 5);
    assert!(issues
        .iter()
        .any(|issue| issue.subject == "a" && issue.detail == "agents"));
    assert!(issues
        .iter()
        .any(|issue| issue.subject == "b" && issue.detail == "kMeansFit"));
    assert!(issues
        .iter()
        .any(|issue| issue.subject == "b" && issue.detail == "other"));
    assert!(issues
        .iter()
        .any(|issue| issue.subject == "s" && issue.code == "multipleIntegrals"));
    assert!(issues
        .iter()
        .any(|issue| issue.subject == "f" && issue.field == "localFunction"));
}

#[test]
fn recognizes_local_functions_and_reports_submodel_nodes() {
    let source = r#"{"version":1,"nodes":[
      {"id":1,"name":"plant","type":"submodel","modelPath":"plant.json"}
    ],"edges":[],"submodels":{"plant.json":{"version":1,"nodes":[
      {"id":1,"name":"x","type":"algebraic","valueExpression":"f(1)+missing(2)"}
    ],"localFunctions":[{"name":"f","params":["v"],"expression":"sin(v)"}],"edges":[]}}}"#;
    let issues = check_compatibility_json(source).unwrap();
    assert_eq!(issues.len(), 1);
    assert_eq!(issues[0].subject, "plant__x");
    assert_eq!(issues[0].detail, "missing");
}

#[test]
fn supported_expressions_do_not_generate_diagnostics() {
    let source = r#"{"version":1,"nodes":[
      {"id":1,"name":"m","type":"parameter","valueExpression":"array([\"a\",\"b\"],2,2,rand())"},
      {"id":2,"name":"y","type":"algebraic","valueExpression":"col(m,\"a\")"}
    ],"edges":[]}"#;
    assert!(check_compatibility_json(source).unwrap().is_empty());
}
