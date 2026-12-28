import test from "node:test";
import assert from "node:assert/strict";
import { matrix } from "../scripts/visual/check.mjs";
import { encode, parseState } from "../playground/state.mjs";

test("both sample pages have 36 unique, replayable combinations", () => {
  const cases = [...matrix()];
  assert.equal(cases.length, 72);
  for (const example of ["peak", "breeder"]) {
    const states = cases.filter((state) => state.example === example);
    assert.equal(new Set(states.map(encode)).size, 36);
    for (const state of states) assert.deepEqual(parseState(encode(state)), state);
  }
});
