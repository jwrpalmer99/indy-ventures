import test from "node:test";
import assert from "node:assert/strict";
import { world, A, B, a, b, c, d, e, p, q, g, gm } from "./world.mjs";
const { prepareMigration, commitMigration } = await import(
  "../scripts/bastions/migration.js"
);
function legacy() {
  const { store, actors } = world();
  delete store.data.registry;
  store.users = [{ ...p, character: actors.get(a) }, { ...g }];
  store.legacy = {
    enabled: true,
    actorUuid: A,
    defaultPermission: "OBSERVER",
    users: { p: "OWNER" },
    limitGlobalAdvance: true,
  };
  let data = {
    active: [
      {
        id: "legacy",
        complete: true,
        rewardsAvailable: 4,
        claimedUserIds: ["p", "p"],
      },
    ],
  };
  const room = {
    uuid: "room",
    getFlag: (_, key) => (key === "standardBoons" ? data : null),
    setFlag: async (_, k, v) => {
      data = v;
    },
  };
  actors.get(A).itemTypes.facility = [room];
  return { store, room };
}
test("duplicate paid claims survive two migrations", async () => {
  const { store, room } = legacy();
  const plan = prepareMigration(store);
  plan.members.p = a;
  plan.claims.p = a;
  await commitMigration(store, plan);
  const snapshot = structuredClone(store.data);
  await commitMigration(store, plan);
  assert.deepEqual(store.data, snapshot);
  assert.deepEqual(room.getFlag("", "standardBoons").active[0].claims, [a, a]);
  assert.equal(store.data.registry.defaults.sharedOnly, true);
  assert.equal(store.data.registry.sites[A].guests[g.id], 2);
  assert.equal(
    store.data.backup.rooms[0].before.active[0].claimedUserIds.length,
    2,
  );
});
test("missing, disabled, unresolved and interrupted migration", async () => {
  const { store, room } = legacy();
  store.legacy.enabled = false;
  assert.equal(prepareMigration(store), null);
  store.legacy.enabled = true;
  store.legacy.actorUuid = "Actor.x";
  assert.throws(() => prepareMigration(store));
  store.legacy.actorUuid = A;
  store.users[0].character = null;
  const plan = prepareMigration(store);
  await assert.rejects(commitMigration(store, plan));
  plan.members.p = a;
  plan.claims.p = b;
  const set = room.setFlag;
  room.setFlag = async () => {
    throw Error("offline");
  };
  await assert.rejects(commitMigration(store, plan));
  assert.ok(!store.data.registry);
  room.setFlag = set;
  await commitMigration(store, plan);
  assert.deepEqual(room.getFlag("", "standardBoons").active[0].claims, [b, b]);
});
