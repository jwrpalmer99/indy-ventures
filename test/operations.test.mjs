import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { runOnce } = await import("../scripts/bastions/operations.js");
test("duplicate GM requests and stale saves", async () => {
  const { store } = world();
  let writes = 0;
  const write = async () => {
    writes++;
  };
  await Promise.all([1, 2].map(() => runOnce(store, "request", 0, write)));
  await runOnce({ ...store }, "request", 0, write);
  await assert.rejects(runOnce(store, "stale", -1, write), /revision/i);
  await assert.rejects(
    runOnce(store, "request", 0, write, { scope: "other" }),
    /identity/i,
  );
  assert.equal(writes, 1);
});
test("loss of GM authority leaves receipt for review", async () => {
  const { store } = world();
  await assert.rejects(
    runOnce(store, "lost", 0, async () => {
      store.primary = () => false;
    }),
    /GM/,
  );
  await assert.rejects(
    runOnce({ ...store, primary: () => true }, "lost", 0, async () => {}),
    /review/,
  );
});
