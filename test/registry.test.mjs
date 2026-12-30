import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { validate, route } = await import("../scripts/bastions/registry.js");
test("same names, unique identities", () => {
  const { r, actors } = world();
  assert.deepEqual(
    [a, c, e].map((id) => route(r, id).host),
    [A, B, e],
  );
  assert.deepEqual(validate(r, actors), []);
  for (const id of [a, A, "Scene.X.Token.Y", "Actor.missing"]) {
    const copy = structuredClone(r);
    copy.sites[B].members.push(id);
    assert.ok(validate(copy, actors).length);
  }
  delete r.sites[A];
  r.dormant[A] = { host: A, members: [] };
  assert.equal(route(r, A).host, null);
});
