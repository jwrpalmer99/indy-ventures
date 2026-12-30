import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { allowed, restore } = await import("../scripts/bastions/access.js");
test("one site observer and manual override", () => {
  const { ctx, r } = world();
  r.sites[A].guests[g.id] = 2;
  assert.ok(allowed(r, ctx(p, a, A), "order"));
  assert.ok(allowed(r, ctx(g, null, A), "view"));
  for (const op of ["order", "answer", "spend", "claim"])
    assert.ok(!allowed(r, ctx(g, null, A), op));
  for (const x of [
    ctx(g, null, B),
    ctx(p, a, B),
    ctx(p, a, a),
    ctx(gm, null, A),
  ])
    assert.ok(!allowed(r, x, "claim"));
  assert.ok(!allowed(r, { ...ctx(p, a, A), cap: 2 }, "claim"));
  r.sites[A].roles[a] = 2;
  assert.ok(!allowed(r, ctx(p, a, A), "spend"));
  assert.ok(allowed(r, ctx(p, b, A), "spend"));
  assert.equal(restore(0, 3, 2), 2);
  assert.equal(restore(0, 3, 3), 0);
});
