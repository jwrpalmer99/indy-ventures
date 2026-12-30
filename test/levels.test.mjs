import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { effective, slots, recalculate } = await import(
  "../scripts/bastions/levels.js"
);
test("Manual resets the automatic floor", () => {
  assert.equal(effective("highest", [5, 10], 5, 5), 10);
  assert.equal(effective("average", [5, 10], 5, 5), 7);
  assert.equal(effective("lowest", [5, 10], 10, 5), 10);
  assert.equal(effective("highest", [], 10, 5), 10);
  const reset = effective("manual", [5, 10], 10, 4);
  assert.equal(reset, 4);
  assert.equal(effective("lowest", [5, 10], reset, 4), 5);
});
test("site tables and member changes preserve the peak", () => {
  const { r, actors } = world();
  r.defaults.slots = { normalSpecial: "5:2,9:4", ventureSpecial: "5:1" };
  r.sites[A].slots = { ventureSpecial: "5:6" };
  assert.deepEqual(slots(r, r.sites[A], 9), {
    normalSpecial: 4,
    ventureSpecial: 6,
  });
  assert.equal(slots(r, r.sites[B], 9).ventureSpecial, 1);
  actors.get(a).system = { details: { level: 13 } };
  actors.get(b).system = { details: { level: 5 } };
  r.sites[A].mode = "highest";
  recalculate(r, actors);
  r.sites[A].members = [b];
  recalculate(r, actors);
  assert.equal(r.sites[A].level, 13);
});
