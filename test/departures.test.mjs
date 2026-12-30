import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { previewExit, applyExit, register } = await import(
  "../scripts/bastions/departures.js"
);
const { canClaim } = await import("../scripts/bastions/rewards.js");
function seed() {
  const { store, r, actors } = world();
  let changes = 0;
  const order = {
    id: "paid",
    starter: a,
    hirelingsRequired: 2,
    costGp: 10,
    remainingTurns: 2,
  };
  const pool = {
    id: "stock",
    complete: true,
    claims: [],
    rewardsAvailable: 3,
    restrictToOnePerPlayer: false,
  };
  const rooms = (actors.get(A).itemTypes.facility = [
    [order, { ...order, id: "other", starter: b }],
    [pool],
  ].map((active, i) => ({
    uuid: "room" + i,
    getFlag: (_, k) => (k === "standardBoons" ? { active } : null),
    setFlag: async (_, k, v) => {
      changes++;
      active = v.active;
    },
  })));
  const preview = () => previewExit(r, r.sites[A], [a], B, actors);
  return { store, r, actors, rooms, preview, changes: () => changes };
}
test("forfeiture follows the completed instance", async () => {
  const { preview, changes, store, rooms } = seed();
  const exit = preview();
  assert.equal(changes(), 0);
  assert.equal(exit.changes[0].cancel[0].hirelingsRequired, 2);
  await applyExit(store, exit);
  await applyExit(store, exit);
  assert.equal(changes(), 2);
  assert.deepEqual(store.data.registry.sites[B].members, [c, d, a]);
  const pool = rooms[1].getFlag("", "standardBoons").active[0];
  assert.equal(pool.rewardsAvailable, 3);
  assert.ok(!canClaim(pool, a));
  assert.ok(canClaim(pool, b));
  assert.ok(canClaim({ ...pool, id: "new", excluded: [] }, a));
  assert.equal(rooms[0].getFlag("", "standardBoons").active[0].starter, b);
});
test("resume after first cancellation; remove and restore empty", async () => {
  const { actors, store, rooms, r, changes } = seed();
  const exit = previewExit(r, r.sites[A], [a, b], null, actors, true);
  const save = rooms[1].setFlag;
  rooms[1].setFlag = async () => {
    throw Error("stop");
  };
  await assert.rejects(applyExit(store, exit));
  rooms[1].setFlag = save;
  await applyExit(store, exit);
  assert.equal(changes(), 2);
  const result = store.data.registry;
  assert.ok(result.dormant[A]);
  register(result, A);
  assert.deepEqual(result.sites[A].members, []);
});
test("stale exit requires a new preview", async () => {
  const { preview, store, rooms, changes } = seed();
  const exit = preview();
  rooms[1].getFlag("", "standardBoons").active[0].claims.push(a);
  await assert.rejects(applyExit(store, exit));
  assert.equal(changes(), 0);
});
