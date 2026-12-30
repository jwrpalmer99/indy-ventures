import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { advance, reconcile } = await import("../scripts/bastions/turns.js");
const { applyExit, previewExit } = await import(
  "../scripts/bastions/departures.js"
);
test("lost GM after B wrote its facilities", async () => {
  const { store, r, actors } = world();
  const written = [],
    ticks = [];
  let history = 0;
  const batch = { id: "batch", revision: 0, selected: [A, B, e], duration: 7 };
  store.history = async () => history++;
  store.native = async (id) => {
    written.push(id);
    if (id === B) store.primary = () => false;
    return id;
  };
  store.process = async (id) => ticks.push(id);
  await assert.rejects(advance(store, batch));
  store.primary = () => true;
  const report = await advance(store, batch);
  assert.deepEqual(report.uncertain, [B]);
  assert.deepEqual(written, [A, B, e]);
  assert.equal(history, 1);
  assert.deepEqual(ticks, [A, e]);
  await assert.rejects(
    applyExit(store, previewExit(r, r.sites[A], [a], B, actors)),
  );
  await reconcile(store, batch.id, B);
  await advance(store, batch);
  assert.deepEqual(written, [A, B, e]);
});
test("empty and duplicate batches advance at most once", async () => {
  const { store } = world();
  let calls = 0;
  store.history = store.native = store.process = async () => ++calls;
  const batch = { id: "id", revision: 0, selected: [] };
  await advance(store, batch);
  assert.equal(calls, 0);
  batch.selected = [A, A];
  await Promise.all([advance(store, batch), advance(store, batch)]);
  assert.equal(calls, 3);
});
