import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { canClaim, transact } = await import("../scripts/bastions/rewards.js");
test("one entitlement per character across users, stock and revision checks", async () => {
  const { store, ctx } = world();
  const pool = {
    complete: true,
    claims: [],
    excluded: [],
    rewardsAvailable: 2,
  };
  const buy = (user, character, id, revision = 0) =>
    transact(store, ctx(user, character, A), {
      id,
      revision,
      action: "claim",
      pool,
      write() {
        pool.claims.push(character);
      },
    });
  assert.equal(await buy(p, a, "first"), "done");
  await assert.rejects(buy(q, a, "second"));
  await assert.rejects(buy(p, b, "stale", -1));
  await assert.rejects(buy(p, c, "other"));
  const tries = await Promise.allSettled([
    buy(p, b, "third"),
    buy(p, b, "fourth"),
  ]);
  assert.equal(tries.filter((x) => x.status === "fulfilled").length, 1);
  assert.deepEqual(pool.claims, [a, b]);
  assert.ok(!canClaim(pool, b));
});
