import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { scaffold } from "../src/scaffold.mjs";
import { migrate } from "../bin/migrate-rc5.mjs";

test("conversion is read-only, preserves literal dotted keys and never executes dynamic code", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "dslyx-migration-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "dsh-flat");
  await scaffold("create", dir, "settings", true);
  const file = join(dir, "dslyx/definition.mjs"),
    record = join(dir, ".dslyx/settings.json");
  const data = JSON.parse(readFileSync(record, "utf8"));
  data.generatedBy = "0.1.0-rc.5";
  writeFileSync(record, JSON.stringify(data));
  const text = `export const categories=([{id:"main",label:"Main",items:[
    {id:"switch",label:"Switch",type:"toggle",default:false},
    {id:"a.b",when:"switch",label:"Limit",type:"number",default:10}
  ]}]);
  (categories);
  export const messages={en:{}};`;
  writeFileSync(file, text);
  const converted = migrate(dir);
  assert.equal(readFileSync(file, "utf8"), text);
  assert.match(converted, /"path":\s*\[\s*"a.b"\s*\]/);
  assert.match(converted, /"when":\s*\{\s*"key": "switch"/);
  writeFileSync(file, text.replace("default:10", "default:unavailableFunction()"));
  assert.throws(() => migrate(dir), /Dynamic/);
  writeFileSync(file, text.replace('"a.b"', '"switch"'));
  assert.throws(() => migrate(dir), /duplicate id/);
  writeFileSync(file, text);
  writeFileSync(join(dir, "client.mjs"), "// custom mount");
  assert.throws(() => migrate(dir), /client.mjs/);
});
