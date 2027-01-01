import ts from "typescript";
import z from "@deepseek-ai/schemastery";
import { createTwoFilesPatch } from "diff";
import { isDeepStrictEqual as equal } from "node:util";
import { safePath } from "../src/project-files.mjs";
import { readOptionalFile } from "../src/check-file.mjs";
import { digest } from "../src/ownership.mjs";
import { unwrap, createGraph, walk, mutationRoot } from "../src/modules.mjs";
import { compareSchemas } from "../src/schema-diff.mjs";
import { readSchema } from "../src/schema-source.mjs";
import { common } from "../src/messages.mjs";
import { createConfig } from "../src/schema.mjs";

const file = "dslyx/definition.mjs";
const locked = "읽기 전용 · 계산식이나 동적 정의가 있습니다. 정적 리터럴만 편집할 수 있습니다.";
function check(ok, message = locked) {
  if (!ok) throw Error(message);
}
function declaration(name, text, key) {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  check(!source["parseDiagnostics"].length);
  for (const stmt of source.statements) {
    if (!ts.isVariableStatement(stmt) || !(stmt.declarationList.flags & ts.NodeFlags.Const))
      continue;
    for (const item of stmt.declarationList.declarations)
      if (item.name.getText() === key && item.initializer) {
        if (key === "categories")
          check(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
        const value = unwrap(item.initializer);
        if (key !== "categories") {
          const graph = createGraph(() => undefined);
          walk(source, (node) =>
            check(
              mutationRoot(node, graph) !== value,
              "읽기 전용 · " + key + " 선언 이후의 변경을 확인하세요.",
            ),
          );
        }
        return value;
      }
  }
  throw Error(locked);
}
function keys(node) {
  check(ts.isObjectLiteralExpression(node));
  return node.properties.map((p) => {
    check(p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)));
    return p.name.text;
  });
}
function prop(obj, key) {
  return unwrap(obj.properties.find((p) => p.name.text === key)?.initializer);
}
function literal(node) {
  node = unwrap(node);
  if (ts.isArrayLiteralExpression(node)) node.elements.forEach(literal);
  else if (ts.isObjectLiteralExpression(node)) {
    keys(node);
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) throw Error(locked);
      literal(p.initializer);
    }
  } else
    check(
      ts.isStringLiteralLike(node) ||
        ts.isNumericLiteral(node) ||
        [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(
          node.kind,
        ) ||
        (ts.isPrefixUnaryExpression(node) &&
          node.operator === ts.SyntaxKind.MinusToken &&
          ts.isNumericLiteral(node.operand)),
    );
}

function snapshot(root) {
  const read = (name) => readOptionalFile(safePath(root, name));
  const text = read(file),
    settings = read("dslyx/settings.mjs"),
    host = read("index.js");
  check(
    text && settings && host,
    "읽기 전용 · settings 템플릿의 정의, 렌더러, 호스트 파일을 확인하세요.",
  );
  const dependencies = new Map();
  const schema = readSchema(safePath(root, file), text, dependencies);
  const hash = digest(JSON.stringify([text, settings, host, ...dependencies]));
  function recheck() {
    check(
      text === read(file) && settings === read("dslyx/settings.mjs") && host === read("index.js") &&
        [...dependencies].every(([path, content]) => read("dslyx/" + path) === content),
      "원본이 변경되었습니다. 새로고침 후 다시 편집하세요.",
    );
  }
  return { text, settings, host, hash, schema, recheck };
}
function inspect(root, hash = undefined) {
  const source = snapshot(root);
  if (hash !== undefined)
    check(hash === source.hash, "원본이 변경되었습니다. 새로고침 후 다시 편집하세요.");
  const { schema } = source;
  check(!schema.partial && !schema.review.length);
  const tree = declaration(file, source.text, "categories");
  literal(tree);
  check(ts.isArrayLiteralExpression(tree));
  const custom = keys(declaration("settings.mjs", source.settings, "renderers"));
  const reserved = keys(declaration("index.js", source.host, "hostOnly"));
  source.recheck();
  const labels = Object.assign(
    {},
    common.en,
    common.ko,
    ...Object.values(schema.messages ?? {}),
    schema.messages?.en,
    schema.messages?.ko,
  );
  const categories = structuredClone(schema.categories);
  const groups = categories.map((c, g) => ({
    id: c.id,
    repeat: !!c.repeat,
    ...(c.repeat && { storage: c.repeat }),
    items: c.items.map((field, index) => ({
      field,
      index,
      ...(field.type === "select" && {
        origins: field.options.map((_, i) => i),
        fixedOptions: ambiguousOptions(
          prop(unwrap(prop(unwrap(tree.elements[g]), "items").elements[index]), "options"),
        ),
      }),
      reason: custom.includes(field.id)
        ? "사용자 렌더러"
        : field.binding.row !== undefined
          ? "행 바인딩"
          : "",
    })),
  }));
  return {
    source,
    schema,
    tree,
    categories,
    custom,
    reserved,
    model: { groups, labels, hash: source.hash },
  };
}
export function openFields(root) {
  return inspect(root).model;
}

function replace(text, edits, offset = 0) {
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0]))
    text = text.slice(0, start - offset) + value + text.slice(end - offset);
  return text;
}
function append(list, parts, space = " ") {
  const end = list.end;
  return [
    end,
    end,
    (list.length && !list.hasTrailingComma ? "," : "") +
      space +
      parts.join("," + space) +
      (list.hasTrailingComma ? "," : ""),
  ];
}
// Comments inside a row travel with it. Between rows, ownership is ambiguous.
function ambiguousOptions(array) {
  if (!array || !ts.isArrayLiteralExpression(array)) return true;
  const text = array.getSourceFile().text;
  let cursor = array.getStart() + 1;
  for (const row of array.elements) {
    if (/[^,\s]/.test(text.slice(cursor, row.getStart()))) return true;
    cursor = row.end;
  }
  return /[^,\s]/.test(text.slice(cursor, array.end - 1));
}

function renderOptions(array, old, options, origins) {
  const rows = array.elements;
  check(Array.isArray(origins) && origins.length === options.length, "선택지 원본을 확인하세요.");
  const seen = new Set();
  const parts = options.map((option, i) => {
    const origin = origins[i];
    if (origin === null) return JSON.stringify(option);
    check(
      Number.isInteger(origin) && rows[origin] && !seen.has(origin),
      "선택지 원본이 잘못되었습니다.",
    );
    seen.add(origin);
    const row = rows[origin];
    const edits = [];
    for (const k of ["label", "value"]) {
      if (old[origin][k] === option[k]) continue;
      const token = prop(unwrap(row), k);
      check(token);
      edits.push([token.getStart(), token.end, JSON.stringify(option[k])]);
    }
    return replace(row.getText(), edits, row.getStart());
  });
  const edits = [];
  for (const [i, row] of rows.entries()) {
    if (i === parts.length) {
      edits.push([rows[i - 1].end, rows.at(-1).end, ""]);
      break;
    }
    edits.push([row.getStart(), row.end, parts[i]]);
  }
  if (parts.length > rows.length) {
    const indent = array.getSourceFile().text.slice(array.getStart() + 1, rows[0].getStart());
    edits.push([
      rows.at(-1).end,
      rows.at(-1).end,
      "," + indent + parts.slice(rows.length).join("," + indent),
    ]);
  }
  return replace(array.getText(), edits, array.getStart());
}

function render(node, old, field, origins) {
  const edits = [],
    extra = [];
  function change(obj, key, value) {
    const token = prop(obj, key);
    if (token) edits.push([token.getStart(), token.end, JSON.stringify(value)]);
    else extra.push(key + ": " + JSON.stringify(value));
  }
  for (const key of Object.keys(field)) {
    if (equal(old[key], field[key])) continue;
    if (key === "options") {
      const options = prop(node, key);
      edits.push([
        options.getStart(),
        options.end,
        renderOptions(options, old.options, field.options, origins),
      ]);
    } else change(node, key, field[key]);
  }
  if (extra.length) edits.push(append(node.properties, extra));
  return replace(node.getText(), edits, node.getStart());
}
const limits = {
  number: ["integer", "min", "max"],
  text: ["required", "maxLength"],
  select: ["options"],
  toggle: [],
};
export function fieldPatch(root, draft) {
  return previewFields(root, draft).patch;
}

export function previewFields(root, { hash, groups }) {
  check(typeof hash === "string");
  const { model, tree, categories, source, schema, custom, reserved } = inspect(root, hash);
  check(Array.isArray(groups) && groups.length === categories.length);
  const edits = [];
  categories.forEach((category, g) => {
    const original = model.groups[g].items,
      items = groups[g].items;
    check(Array.isArray(items));
    if (category.repeat) {
      const { items: columns, ...metadata } = groups[g];
      check(
        equal(metadata, { id: category.id, repeat: true, storage: category.repeat }),
        "반복 그룹 ID와 행·순서 저장 경로는 읽기 전용입니다.",
      );
      check(
        columns.length === original.length && columns.every((column, i) => column.index === i),
        "반복 열의 개수와 순서는 읽기 전용입니다.",
      );
    }
    const nodes = prop(unwrap(tree.elements[g]), "items").elements;
    const seen = new Set(),
      extra = [];
    category.items = items.map(({ index, field, origins }, i) => {
      const previous = index === null ? null : original[index];
      if (index !== null) {
        check(Number.isInteger(index) && previous && !seen.has(index));
        seen.add(index);
        if (previous.reason) {
          check(index === i && equal(previous.field, field), "읽기 전용 필드입니다.");
          return field;
        }
      }
      check(
        typeof field.type === "string" &&
          Object.hasOwn(limits, field.type) &&
          !custom.includes(field.id),
      );
      const allowed = ["label", "default", ...limits[field.type]];
      if (!previous) {
        allowed.push("id", "type", "binding");
        check(
          typeof field.id === "string" &&
            field.binding &&
            Object.keys(field.binding).every((k) => ["key", "path"].includes(k)),
          "ID와 명시적인 binding이 필요합니다.",
        );
        check(!reserved.includes(field.binding.path?.[0]), "호스트 전용 저장 경로와 겹칩니다.");
      }
      const old = previous?.field ?? {};
      if (field.type === "select") {
        check(
          Array.isArray(field.options) && field.options.length,
          "선택지를 하나 이상 남겨 주세요.",
        );
        check(
          field.options.some(
            (o) => o?.value === field.default && typeof field.default === "string",
          ),
          field.id + " · 목록에서 새 기본값을 선택하세요.",
        );
        if (previous?.fixedOptions)
          check(
            equal(origins, previous.origins),
            "주석이 있는 목록은 선택지 개수와 순서를 변경할 수 없습니다.",
          );
      }
      check(Object.hasOwn(field, "default"), "기본값을 입력하세요.");
      check(
        Object.keys(old).every((k) => Object.hasOwn(field, k)) &&
          Object.keys(field).every((k) => allowed.includes(k) || equal(old[k], field[k])),
        "기존 ID, 유형, 바인딩과 표시 조건은 읽기 전용입니다.",
      );
      const label = (k) =>
        check(
          typeof k === "string" && Object.hasOwn(model.labels, k),
          "등록된 번역 키를 선택하세요.",
        );
      if (field.label !== old.label || !previous) label(field.label);
      if (field.type === "select")
        for (const option of field.options) {
          check(Object.keys(option).every((k) => ["value", "label"].includes(k)));
          label(option.label);
        }
      const output = previous
        ? render(unwrap(nodes[index]), old, field, origins)
        : JSON.stringify(field);
      if (i < nodes.length) {
        const target = unwrap(nodes[i]);
        if (output !== target.getText()) edits.push([target.getStart(), target.end, output]);
      } else extra.push(output);
      return field;
    });
    check(seen.size === original.length, "기존 필드는 삭제할 수 없습니다.");
    if (extra.length) {
      const newline = source.text.includes("\r\n") ? "\r\n" : "\n";
      const indent = nodes.length
        ? source.text.slice(0, nodes[0].getStart()).split("\n").at(-1)
        : "";
      edits.push(append(nodes, extra, /^\s*$/.test(indent) ? newline + indent : " "));
    }
  });
  // Runs validateCategories and validates every default with the shared host rules.
  createConfig(z, categories);
  const result = replace(source.text, edits);
  if (result === source.text) return { patch: "", impact: null };
  literal(declaration(file, result, "categories"));
  const next = readSchema(safePath(root, file), result);
  check(!next.partial && !next.review.length);
  const patch = createTwoFilesPatch("a/" + file, "b/" + file, source.text, result, "", "");
  source.recheck();
  let report;
  try {
    report = compareSchemas(schema, next);
  } catch {
    // Only the optional comparison may fail open. Parsing and locks ran above.
    return { patch, impact: null };
  }
  const { status, counts, changes } = report;
  // Keep paths, option values and other schema details out of the extra summary.
  const impact = {
    status,
    counts,
    changes: changes.map(({ risk, code, after, before }) => ({
      risk,
      code,
      id: after?.id ?? before?.id ?? null,
    })),
  };
  return { patch, impact };
}

export async function respondFields(root, req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    if (req.method === "GET") return res.end(JSON.stringify(openFields(root)));
    let size = 0;
    const chunks = [];
    for await (const part of req) {
      size += part.length;
      check(size <= 512 * 1024, "편집 요청이 512 KiB를 초과합니다.");
      chunks.push(part);
    }
    const draft = JSON.parse(Buffer.concat(chunks).toString());
    res.end(JSON.stringify(previewFields(root, draft)));
  } catch (error) {
    res.writeHead(400).end(JSON.stringify({ error: error.message }));
  }
}
