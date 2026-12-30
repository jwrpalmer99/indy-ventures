import { emptyRegistry, validate } from "./registry.js";
import { runOnce, saveRegistry, authority } from "./operations.js";
// The ordinary facility guard must still reject player edits and stale cards
// while the active GM is writing the reviewed claim conversion.
const converting = new WeakSet();
export function isMigrationWrite(item, change) {
  const patch = change.flags?.["indy-ventures"];
  return converting.has(item) && patch && Object.keys(patch).length === 1
    && Object.hasOwn(patch, "standardBoons");
}
const read = (room) => room.getFlag("indy-ventures", "standardBoons");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function prepareMigration(store) {
  const legacy = store.legacy;
  if (store.read("registry") || !legacy?.enabled) return null;
  const saved = store.read("operations")?.migration?.plan;
  if (saved) return saved;
  const actor = store.actors.get(legacy.actorUuid);
  if (!actor)
    throw Error("Missing legacy bastion. Restore its actor before migrating.");
  const host = actor.uuid;
  const rooms = actor.itemTypes.facility
    .filter((f) => read(f)?.active?.length)
    .map((room) => ({
      uuid: room.uuid,
      name: room.name,
      before: structuredClone(read(room)),
    }));
  const plan = {
    legacy: structuredClone(legacy),
    host,
    rooms,
    members: {},
    guests: {},
    caps: {},
    claims: {},
    starters: {},
    manual: actor.getFlag?.("indy-ventures", "bastionLevel") ?? null,
  };
  for (const user of store.users) {
    if (user.isGM) continue;
    const level = ["NONE", "LIMITED", "OBSERVER", "OWNER"].indexOf(
      legacy.users?.[user.id] ?? legacy.defaultPermission,
    );
    if (level === 3) {
      const id = user.character?.uuid;
      plan.members[user.id] =
        id !== host &&
        store.actors.has(id) &&
        store.actors.get(id).testUserPermission(user, "OWNER")
          ? id
          : "";
    } else {
      plan.caps[user.id] = Math.max(0, level);
      if (level > 0) plan.guests[user.id] = level;
    }
  }
  for (const { before } of rooms)
    for (const entry of before.active) {
      for (const user of entry.claimedUserIds ?? [])
        plan.claims[user] = plan.members[user] ?? "";
      if (!entry.complete) plan.starters[entry.id] = "";
    }
  return plan;
}
export async function commitMigration(store, plan) {
  const existing = store.read("registry");
  if (existing) {
    const op = store.read("operations")?.migration;
    if (
      existing.lastOperation !== "migration" ||
      !op?.plan ||
      op.stage === "done"
    )
      return;
    // Only the matching registry commit proves that every room was verified.
    return runOnce(
      store,
      "migration",
      0,
      () => {
        throw Error("Migration evidence changed.");
      },
      { scope: "migration", resume: true },
    );
  }
  if (!plan) return;
  const { host, legacy, rooms, claims, members, manual, guests, caps } = plan;
  const r = emptyRegistry();
  r.defaults = {
    sharedOnly: legacy.limitGlobalAdvance !== false,
    slots: legacy.facilitySlots ?? {},
  };
  r.sites[host] = {
    host,
    members: [...new Set(Object.values(members).filter((id) => id !== "skip"))],
    roles: {},
    guests,
    caps,
    manual,
    mode: "manual",
    sync: legacy.syncActorOwnership !== false,
  };
  const actor = store.actors.get(host);
  const changes = rooms.map(({ uuid, before }) => {
    const room = actor.itemTypes.facility.find((f) => f.uuid === uuid);
    const after = {
      ...before,
      active: before.active.map((entry) => ({
        ...entry,
        starter: plan.starters[entry.id] || null,
        claims: (entry.claimedUserIds ?? []).map((uid) => claims[uid]),
        excluded: entry.excluded ?? [],
      })),
    };
    return { room, before, after };
  });
  return runOnce(
    store,
    "migration",
    0,
    async (_, stage) => {
      await stage({ plan, blocked: [host, ...r.sites[host].members] });
      if (!store.read("backup")) await store.write("backup", { legacy, rooms });
      for (const { room, after } of changes) {
        authority(store);
        if (!same(read(room), after)) {
          converting.add(room);
          try {
            await room.setFlag("indy-ventures", "standardBoons", after);
          } finally {
            converting.delete(room);
          }
        }
        if (!same(read(room), after)) throw Error("Could not verify claims");
      }
      r.lastOperation = "migration";
      await saveRegistry(store, r);
    },
    {
      scope: "migration",
      resume: true,
      prepare(_, old) {
        if (!same(store.legacy, legacy) || (old?.plan && !same(old.plan, plan)))
          throw Error("Legacy settings changed.");
        if (
          validate(r, store.actors).length ||
          Object.values(claims).some(
            (id) => !store.actors.has(id) || id === host,
          ) ||
          Object.values(plan.starters).some(
            (id) => id && !r.sites[host].members.includes(id),
          )
        )
          throw Error(
            "Resolve members, starters and previous claims before migration.",
          );
        if (
          actor.itemTypes.facility.filter((f) => read(f)?.active?.length)
            .length !== changes.length ||
          changes.some(
            ({ room, before, after }) =>
              !room || (!same(read(room), before) && !same(read(room), after)),
          )
        )
          throw Error("Orders changed. Preview again.");
      },
    },
  );
}
