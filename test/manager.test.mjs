import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { edit, chooseSites, view } = await import(
  "../scripts/bastions/manager.js"
);
test("both editors, one revision", async () => {
  const { store, r, actors } = world();
  let refreshed = false;
  await edit(store, 0, (reg) => (reg.sites[A].location = "Sharn"));
  await assert.rejects(
    edit(
      store,
      0,
      (reg) => (reg.sites[A].location = "stale"),
      () => (refreshed = true),
    ),
  );
  assert.equal(refreshed, true);
  assert.equal(store.data.registry.revision, 1);
  assert.equal(store.data.registry.sites[A].location, "Sharn");
  assert.equal(await chooseSites(r, [A, B, e], actors, async () => null), null);
  assert.equal(view(r, actors, A, []).selected.host, A);
});
test("membership validation and a missing character leave data intact", async () => {
  const { store } = world();
  await assert.rejects(edit(store, 0, (r) => r.sites[A].members.push(c)));
  assert.equal(store.data.registry.revision, 0);
});
