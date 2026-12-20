/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 * Copyright (c) 2026 Luca Mari
 */

(function initGuidedFunctionEditorCoreModule(globalScope, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
    return;
  }
  globalScope.STGraphXGuidedFunctionEditorCore = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function createGuidedFunctionEditorCoreExports() {
  function isIdentifierCharacter(character) {
    return /[A-Za-z0-9_]/.test(character || "");
  }

  function matchingParenthesis(source, openIndex) {
    let depth = 0;
    let quote = "";
    let escaped = false;
    for (let index = openIndex; index < source.length; index += 1) {
      const character = source[index];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (character === "\\") {
          escaped = true;
        } else if (character === quote) {
          quote = "";
        }
        continue;
      }
      if (character === "\"" || character === "'") {
        quote = character;
      } else if (character === "(") {
        depth += 1;
      } else if (character === ")") {
        depth -= 1;
        if (depth === 0) {
          return index;
        }
      }
    }
    return -1;
  }

  function findCallAtCursor(expression, name, cursor) {
    const source = String(expression ?? "");
    const functionName = String(name ?? "").trim();
    const position = Math.max(0, Math.min(Number(cursor) || 0, source.length));
    if (!functionName) {
      return null;
    }
    let bestMatch = null;
    for (let start = 0; start <= source.length - functionName.length; start += 1) {
      if (source.slice(start, start + functionName.length) !== functionName) {
        continue;
      }
      if (isIdentifierCharacter(source[start - 1]) || isIdentifierCharacter(source[start + functionName.length])) {
        continue;
      }
      let open = start + functionName.length;
      while (/\s/.test(source[open] || "")) {
        open += 1;
      }
      if (source[open] !== "(") {
        continue;
      }
      const close = matchingParenthesis(source, open);
      if (close < 0 || position < start || position > close + 1) {
        continue;
      }
      const match = {
        start,
        end: close + 1,
        argument: source.slice(open + 1, close).trim(),
      };
      if (!bestMatch || match.end - match.start < bestMatch.end - bestMatch.start) {
        bestMatch = match;
      }
    }
    return bestMatch;
  }

  function findBareFunctionNameAtCursor(expression, name, cursor) {
    const source = String(expression ?? "");
    const functionName = String(name ?? "").trim();
    const position = Math.max(0, Math.min(Number(cursor) || 0, source.length));
    if (!functionName) {
      return null;
    }
    for (let start = 0; start <= source.length - functionName.length; start += 1) {
      const end = start + functionName.length;
      if (source.slice(start, end) !== functionName) {
        continue;
      }
      if (isIdentifierCharacter(source[start - 1]) || isIdentifierCharacter(source[end])) {
        continue;
      }
      if (position >= start && position <= end) {
        return { start, end };
      }
    }
    return null;
  }

  function findEmptyOpenCallAtCursor(expression, name, cursor) {
    const source = String(expression ?? "");
    const functionName = String(name ?? "").trim();
    const position = Math.max(0, Math.min(Number(cursor) || 0, source.length));
    if (!functionName) {
      return null;
    }
    for (let start = 0; start <= source.length - functionName.length; start += 1) {
      const nameEnd = start + functionName.length;
      if (source.slice(start, nameEnd) !== functionName) {
        continue;
      }
      if (isIdentifierCharacter(source[start - 1]) || isIdentifierCharacter(source[nameEnd])) {
        continue;
      }
      let open = nameEnd;
      while (/\s/.test(source[open] || "")) {
        open += 1;
      }
      if (source[open] !== "(" || position < open + 1 || position > source.length) {
        continue;
      }
      if (matchingParenthesis(source, open) >= 0 || source.slice(open + 1, position).trim()) {
        continue;
      }
      return { start, end: position };
    }
    return null;
  }

  function splitTopLevelArguments(argumentText) {
    const source = String(argumentText ?? "");
    if (!source.trim()) {
      return [];
    }
    const parts = [];
    let start = 0;
    let quote = "";
    let escaped = false;
    let depth = 0;
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (character === "\\") {
          escaped = true;
        } else if (character === quote) {
          quote = "";
        }
        continue;
      }
      if (character === "\"" || character === "'") {
        quote = character;
      } else if (character === "(" || character === "[" || character === "{") {
        depth += 1;
      } else if (character === ")" || character === "]" || character === "}") {
        depth = Math.max(0, depth - 1);
      } else if (character === "," && depth === 0) {
        parts.push(source.slice(start, index).trim());
        start = index + 1;
      }
    }
    parts.push(source.slice(start).trim());
    return parts;
  }

  function applyFunctionCall(expression, name, argumentsList, selectionStart = 0, selectionEnd = selectionStart) {
    const source = String(expression ?? "");
    const functionName = String(name ?? "").trim();
    const argumentsText = Array.isArray(argumentsList)
      ? argumentsList.map((argument) => String(argument ?? "").trim())
      : [];
    while (argumentsText.length > 0 && !argumentsText[argumentsText.length - 1]) {
      argumentsText.pop();
    }
    const start = Math.max(0, Math.min(Number(selectionStart) || 0, source.length));
    const end = Math.max(start, Math.min(Number(selectionEnd) || start, source.length));
    const call = findCallAtCursor(source, functionName, start);
    const bareName = call ? null : findBareFunctionNameAtCursor(source, functionName, start);
    const emptyOpenCall = call || bareName ? null : findEmptyOpenCallAtCursor(source, functionName, start);
    const replacement = `${functionName}(${argumentsText.join(", ")})`;
    const rangeStart = call?.start ?? bareName?.start ?? emptyOpenCall?.start ?? start;
    const rangeEnd = call?.end ?? bareName?.end ?? emptyOpenCall?.end ?? end;
    const nextExpression = `${source.slice(0, rangeStart)}${replacement}${source.slice(rangeEnd)}`;
    const caret = rangeStart + replacement.length - 1;
    return {
      expression: nextExpression,
      selectionStart: caret,
      selectionEnd: caret,
      replaced: Boolean(call || bareName || emptyOpenCall),
    };
  }

  function applySingleArgumentCall(expression, name, argument, selectionStart = 0, selectionEnd = selectionStart) {
    return applyFunctionCall(expression, name, [argument], selectionStart, selectionEnd);
  }

  return {
    applyFunctionCall,
    applySingleArgumentCall,
    findBareFunctionNameAtCursor,
    findCallAtCursor,
    findEmptyOpenCallAtCursor,
    splitTopLevelArguments,
  };
});
