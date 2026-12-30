import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { selectSites, durationOwners } = await import(
  "../scripts/bastions/turns.js"
);
test("two towns and an apartment", () => {
  const { r } = world(),
    all = [A, B, a, b, c, d, e, A];
  assert.deepEqual(selectSites(r, all, null), [A, B, e]);
  assert.deepEqual(selectSites(r, all, [B]), [B]);
  assert.deepEqual(selectSites(r, all, []), []);
  assert.deepEqual(durationOwners(r, A), [A, a, b]);
  assert.deepEqual(durationOwners(r, e), [e]);
  r.defaults.sharedOnly = true;
  assert.deepEqual(selectSites(r, all, null), [A, B]);
  r.sites[B].members = [];
  assert.deepEqual(selectSites(r, all, null), [A]);
  assert.deepEqual(selectSites(r, all, [B]), [B]);
  delete r.sites[A];
  r.dormant[A] = { host: A, members: [] };
  assert.deepEqual(selectSites(r, all, [A]), []);
  assert.deepEqual(durationOwners(r, A), []);
});
