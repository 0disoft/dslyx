import ts from "typescript";
import { location, walk, unwrap } from "./modules.mjs";

export const slotTraceBudget = 1024;

const callable = (n) =>
  n && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n));
const receiver = (node, key) =>
  node && ts.isPropertyAccessExpression(node) && !ts.isOptionalChain(node) && node.name.text === key
    ? node.expression
    : undefined;

// Only follow executed statements, literal rows and known DSH lifecycle callbacks.
// Environments use lexical binding identities, never parameter names.
export function traceSlots(fn, graph, path, services, argsAtCall) {
  const ctx = graph.lookup(fn.parameters[0].name);
  const registrations = [],
    reached = new Set(),
    seen = new Set(),
    possible = new Set(),
    active = new Set(),
    changed = graph.writes(fn.getSourceFile());
  let uncertain = false,
    budget = slotTraceBudget;
  function reject(node, reason = "indirect-registration") {
    uncertain = true;
    graph.report(node, reason);
  }
  function resolve(node, env) {
    const value = graph.resolve(node);
    if (value && ts.isIdentifier(value)) {
      const key = graph.lookup(value);
      if (key && changed.has(key)) return;
      if (env.has(key)) return env.get(key);
    }
    return value;
  }
  const text = (n, env) => {
    const v = resolve(n, env);
    return v && ts.isStringLiteralLike(v) ? v.text : undefined;
  };
  function context(n) {
    const target = graph.resolve(n);
    return target && ts.isIdentifier(target) && ctx && !ctx.blocked && graph.lookup(target) === ctx;
  }
  function slots(expr, env) {
    const obj = resolve(expr, env);
    if (!obj) return false;
    if (receiver(obj, "slots")) return context(receiver(obj, "slots"));
    if (ts.isIdentifier(obj)) return context(graph.lookup(obj)?.slotsSource);
    return (
      ts.isCallExpression(obj) &&
      !obj.questionDotToken &&
      context(receiver(obj.expression, "get")) &&
      text(obj.arguments[0], env) === "slots"
    );
  }
  const initial = new Map();
  if (argsAtCall.length && !argsAtCall.some(ts.isSpreadElement)) {
    for (const [i, param] of fn.parameters.entries()) {
      if (!i || !ts.isIdentifier(param.name) || param.dotDotDotToken) continue;
      const key = graph.lookup(param.name);
      if (key && !key.blocked) initial.set(key, graph.resolve(argsAtCall[i] ?? param.initializer));
    }
  }
  walk(fn.body, (n) => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === "register" &&
      slots(n.expression.expression, initial)
    )
      possible.add(n);
  });
  function options(node, env, depth = 0) {
    const obj = resolve(node, env);
    if (
      !obj ||
      depth > 12 ||
      !ts.isObjectLiteralExpression(obj) ||
      changed.has(obj) ||
      graph.writes(obj.getSourceFile()).has(obj)
    )
      return;
    if (--budget < 0) return;
    const props = new Map();
    for (const p of obj.properties) {
      if (ts.isSpreadAssignment(p)) {
        const rest = options(p.expression, env, depth + 1);
        if (!rest) return;
        for (const [key, val] of rest) props.set(key, val);
      } else {
        if (!p.name || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return;
        const key = p.name.text;
        if (["name", "key", "id"].includes(key))
          props.set(
            key,
            text(
              ts.isShorthandPropertyAssignment(p)
                ? p.name
                : ts.isPropertyAssignment(p)
                  ? p.initializer
                  : undefined,
              env,
            ),
          );
      }
    }
    return props;
  }
  function invoke(helper, args, env, route, injected) {
    if (
      !callable(helper) ||
      !helper.body ||
      changed.has(helper) ||
      helper.asteriskToken ||
      helper.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
    )
      return;
    if (active.has(helper)) return reject(helper, "cycle");
    if (active.size >= 32 || --budget < 0) return reject(helper, "analysis-limit");
    const mapped = new Map(env);
    for (const [i, param] of helper.parameters.entries()) {
      if (!ts.isIdentifier(param.name) || param.dotDotDotToken) return;
      const key = graph.lookup(param.name);
      if (!key || key.blocked || changed.has(key)) return;
      mapped.set(key, resolve(args[i] ?? param.initializer, env));
    }
    active.add(helper);
    visit(helper.body, mapped, [...route, location(helper)], injected);
    active.delete(helper);
  }
  function loop(n, env, route, injected) {
    const init = n.initializer,
      rows = resolve(n.expression, env);
    if (
      n.awaitModifier ||
      !ts.isVariableDeclarationList(init) ||
      !(init.flags & ts.NodeFlags.Const) ||
      !rows ||
      !ts.isArrayLiteralExpression(rows) ||
      changed.has(rows) ||
      rows.elements.length > 256
    )
      return;
    const tuple = init.declarations[0]?.name;
    if (tuple && ts.isIdentifier(tuple)) {
      const key = graph.lookup(tuple);
      if (
        !key ||
        key.blocked ||
        changed.has(key) ||
        mayExit(n.statement) ||
        rows.elements.some((e) => ts.isSpreadElement(e) || ts.isOmittedExpression(e))
      )
        return;
      for (const element of rows.elements) {
        if (--budget < 0) return reject(n, "analysis-limit");
        const mapped = new Map(env);
        mapped.set(key, resolve(element, env));
        visit(n.statement, mapped, [...route, location(element)], injected);
      }
      return;
    }
    if (
      !tuple ||
      !ts.isArrayBindingPattern(tuple) ||
      tuple.elements.some(
        (e) =>
          !ts.isBindingElement(e) || !ts.isIdentifier(e.name) || e.initializer || e.dotDotDotToken,
      )
    )
      return;
    const keys = tuple.elements.map((e) => ts.isBindingElement(e) && graph.lookup(e.name));
    if (keys.some((k) => !k || k.blocked)) return;
    if (mayExit(n.statement)) return;
    const tuples = rows.elements.map((el) => resolve(el, env));
    if (
      tuples.some(
        (row) =>
          !row ||
          !ts.isArrayLiteralExpression(row) ||
          changed.has(row) ||
          row.elements.length < keys.length ||
          row.elements.some(ts.isSpreadElement),
      )
    )
      return;
    for (const row of tuples) {
      if (--budget < 0) {
        reject(n, "analysis-limit");
        return;
      }
      const mapped = new Map(env);
      keys.forEach((key, i) => mapped.set(key, resolve(row.elements[i], env)));
      visit(n.statement, mapped, [...route, location(row)], injected);
    }
  }
  function mayExit(node, jumps = true) {
    if (ts.isFunctionLike(node)) return false;
    if (
      ts.isReturnStatement(node) ||
      ts.isThrowStatement(node) ||
      (jumps && (ts.isBreakStatement(node) || ts.isContinueStatement(node)))
    )
      return true;
    return !!ts.forEachChild(node, (child) => mayExit(child, jumps));
  }
  function visit(node, env, route, injected) {
    const n = unwrap(node);
    if (ts.isBlock(n)) {
      for (const statement of n.statements) {
        if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) {
          if (ts.isReturnStatement(statement) && statement.expression)
            visit(statement.expression, env, route, injected);
          break;
        }
        if (ts.isIfStatement(statement)) {
          const guard = statement.expression;
          const serviceGuard =
            !statement.elseStatement &&
            services?.includes("slots") &&
            ts.isPrefixUnaryExpression(guard) &&
            guard.operator === ts.SyntaxKind.ExclamationToken &&
            slots(guard.operand, env) &&
            ts.isReturnStatement(statement.thenStatement);
          if (!serviceGuard && mayExit(statement)) break;
        }
        visit(statement, env, route, injected);
        if (!ts.isIfStatement(statement) && mayExit(statement, false)) break;
      }
      return;
    }
    if (ts.isExpressionStatement(n)) return visit(n.expression, env, route, injected);
    if (ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations)
        if (d.initializer && ts.isCallExpression(d.initializer))
          visit(d.initializer, env, route, injected);
      return;
    }
    if (ts.isForOfStatement(n)) return loop(n, env, route, injected);
    if (ts.isIfStatement(n)) {
      // Both branches install the very same callback. Never select a branch.
      const a = n.thenStatement,
        b = n.elseStatement,
        cond = n.expression;
      if (
        ts.isBinaryExpression(cond) &&
        cond.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
        context(receiver(cond.left, "effect")) &&
        cond.right.getText() === "undefined" &&
        b &&
        ts.isExpressionStatement(a) &&
        ts.isExpressionStatement(b) &&
        ts.isCallExpression(a.expression) &&
        ts.isCallExpression(b.expression) &&
        context(receiver(a.expression.expression, "effect")) &&
        !a.expression.questionDotToken &&
        !b.expression.questionDotToken &&
        a.expression.arguments.length === 1 &&
        !b.expression.arguments.length &&
        graph.resolve(a.expression.arguments[0]) === graph.resolve(b.expression.expression)
      )
        visit(a, env, [...route, location(n)], injected);
      return;
    }
    if (!ts.isCallExpression(n) || n.questionDotToken || ts.isOptionalChain(n.expression)) return;
    reached.add(n);
    const callee = n.expression,
      args = n.arguments;
    if (slots(receiver(callee, "register"), env)) {
      seen.add(n);
      if (args.length < 2) return reject(n, "incomplete-registration");
      const opts = options(args[0], env),
        slot = opts?.get("name"),
        id = opts?.get(slot === "main" ? "key" : "id");
      if (!slot || !id) return reject(n, "dynamic-registration");
      if (injected !== undefined && slot !== injected) return reject(n);
      registrations.push({ slot, id, ...location(n), path: [...route, location(n)] });
      return;
    }
    if (slots(receiver(callee, "inject"), env)) {
      const name = text(args[0], env),
        cb = resolve(args[1], env);
      if (!name || !callable(cb) || cb.parameters.length) return reject(n);
      return invoke(cb, [], env, [...route, location(n)], name);
    }
    if (context(receiver(callee, "effect"))) {
      const cb = resolve(args[0], env);
      if (callable(cb) && !cb.parameters.length)
        invoke(cb, [], env, [...route, location(n)], injected);
      return;
    }
    if (!ts.isIdentifier(callee) || context(args[0]) || args.some(ts.isSpreadElement)) return;
    const helper = graph.resolve(callee);
    if (
      callable(helper) &&
      helper.getSourceFile() === fn.getSourceFile() &&
      helper.pos >= fn.body.pos &&
      helper.end <= fn.body.end
    )
      invoke(helper, args, env, [...route, location(n)], injected);
  }
  if (ctx && !ctx.blocked && !changed.has(ctx)) visit(fn.body, initial, path, undefined);
  for (const n of possible) if (!seen.has(n)) reject(n);
  return { registrations, uncertain, reached };
}
