// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Copyright (c) 2026 Luca Mari

use serde_json::{Map, Value};
use stgraphx_engine::compile_json;
use stgraphx_engine::engine_info;

fn normalize_relative_path(parent_path: &str, child_path: &str) -> String {
    let mut parts = parent_path
        .rsplit_once('/')
        .map(|(directory, _)| {
            directory
                .split('/')
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let normalized_child_path = child_path.replace('\\', "/");
    for part in normalized_child_path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

fn collect_submodels(
    document: &Value,
    document_path: &str,
    root_directory: &std::path::Path,
    documents: &mut Map<String, Value>,
    visiting: &mut Vec<String>,
) -> Result<(), String> {
    let nodes = document
        .get("nodes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for node in nodes {
        if node.get("type").and_then(Value::as_str) != Some("submodel") {
            continue;
        }
        let raw_path = node.get("modelPath").and_then(Value::as_str).unwrap_or("");
        let relative_path = normalize_relative_path(document_path, raw_path);
        if relative_path.is_empty() {
            return Err("a submodel node has an empty modelPath".to_string());
        }
        if visiting.contains(&relative_path) {
            let mut cycle = visiting.clone();
            cycle.push(relative_path);
            return Err(format!(
                "recursive submodel reference: {}",
                cycle.join(" -> ")
            ));
        }
        if documents.contains_key(&relative_path) {
            continue;
        }
        let source_path = root_directory.join(&relative_path);
        let source = std::fs::read_to_string(&source_path)
            .map_err(|error| format!("cannot read '{}': {error}", source_path.display()))?;
        let child: Value = serde_json::from_str(&source)
            .map_err(|error| format!("invalid JSON in '{}': {error}", source_path.display()))?;
        documents.insert(relative_path.clone(), child.clone());
        visiting.push(relative_path.clone());
        collect_submodels(&child, &relative_path, root_directory, documents, visiting)?;
        visiting.pop();
    }
    Ok(())
}

fn bundled_source(path: &str) -> Result<String, String> {
    let source =
        std::fs::read_to_string(path).map_err(|error| format!("cannot read '{path}': {error}"))?;
    let mut root: Value = serde_json::from_str(&source)
        .map_err(|error| format!("invalid JSON in '{path}': {error}"))?;
    let root_directory = std::path::Path::new(path)
        .parent()
        .unwrap_or_else(|| std::path::Path::new("."));
    let mut documents = Map::new();
    collect_submodels(&root, "", root_directory, &mut documents, &mut Vec::new())?;
    if !documents.is_empty() {
        root.as_object_mut()
            .ok_or_else(|| "the root model must be a JSON object".to_string())?
            .insert("submodels".to_string(), Value::Object(documents));
    }
    serde_json::to_string(&root).map_err(|error| format!("cannot serialize model bundle: {error}"))
}

fn run() -> Result<(), String> {
    let mut arguments = std::env::args().skip(1);
    let Some(path) = arguments.next() else {
        let info = engine_info();
        println!("{} {}", info.name, info.version);
        println!("usage: stgraphx-cli <model.json>");
        return Ok(());
    };
    if arguments.next().is_some() {
        return Err("expected exactly one model path".to_string());
    }

    let source = bundled_source(&path)?;
    let model = compile_json(&source).map_err(|error| error.to_string())?;
    let simulation = model.simulate().map_err(|error| error.to_string())?;
    let final_snapshot = simulation
        .final_snapshot()
        .ok_or_else(|| "the simulation produced no snapshots".to_string())?;
    println!("time={}", final_snapshot.time());
    for node in final_snapshot.evaluation().values() {
        println!("{}={}", node.name, node.value);
    }
    Ok(())
}

fn main() {
    if let Err(message) = run() {
        eprintln!("error: {message}");
        std::process::exit(1);
    }
}
