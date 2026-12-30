import { assertIdle } from "./operations.js";
import { characters, route, validate } from "./registry.js";
import { authority, runOnce, saveRegistry } from "./operations.js";
import { remaining } from "./rewards.js";

export function register(r, host) {
  if (!["personal", "dormant"].includes(route(r, host).kind))
    throw Error("Already registered or enrolled.");
  r.sites[host] = r.dormant[host] ?? {
    host,
    members: [],
    roles: {},
    guests: {},
    mode: "manual",
    sync: true,
  };
  delete r.dormant[host];
}
const active = (room) =>
  room.getFlag("indy-ventures", "standardBoons")?.active ?? [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function previewExit(
  r,
  site,
  members,
  destination,
  actors = characters(),
  remove = false,
) {
  if (
    !members.every((id) => site.members.includes(id)) ||
    destination === site.host ||
    (destination && !r.sites[destination]) ||
    (remove && (destination || members.length !== site.members.length))
  )
    throw Error("Invalid departure");
  if (validate(r, actors).length)
    throw Error("Repair missing actors before changing membership.");
  const changes = actors
    .get(site.host)
    .itemTypes.facility.map((room) => {
      const before = structuredClone(active(room)),
        cancel = [],
        lost = [],
        after = [];
      for (const entry of before) {
        if (!entry.complete && members.includes(entry.starter)) {
          cancel.push(entry);
          continue;
        }
        if (entry.complete && !entry.collected && remaining(entry) > 0) {
          const excluded = [
            ...new Set([...(entry.excluded ?? []), ...members]),
          ];
          lost.push(entry);
          after.push({ ...entry, excluded });
        } else after.push(entry);
      }
      return { uuid: room.uuid, name: room.name, before, after, cancel, lost };
    })
    .filter((x) => x.before.length);
  return {
    id: globalThis.foundry?.utils.randomID?.() ?? crypto.randomUUID(),
    source: site.host,
    members: [...members],
    destination,
    revision: r.revision,
    changes,
    remove,
  };
}
function move(r, exit) {
  const { source, members, destination, remove } = exit;
  const site = r.sites[source];
  site.members = site.members.filter((id) => !members.includes(id));
  for (const id of members) delete site.roles?.[id];
  if (destination) r.sites[destination].members.push(...members);
  if (remove) {
    r.dormant[source] = {
      ...site,
      members: [],
      roles: {},
      guests: {},
      caps: {},
    };
    delete r.sites[source];
  }
}
export async function applyExit(store, exit) {
  const { source, destination, id, revision } = exit;
  const old = store.read("operations")?.[id];
  if (old?.exit) exit = old.exit;
  return runOnce(
    store,
    id,
    revision,
    async (r, stage) => {
      await stage({
        exit,
        blocked: [source, destination, ...exit.members].filter(Boolean),
      });
      for (const change of exit.changes) {
        authority(store);
        const room = store.actors
          .get(source)
          .itemTypes.facility.find((f) => f.uuid === change.uuid);
        if (!room || room.getFlag("indy-ventures", "pendingSettlement"))
          throw Error("Reconcile the room first.");
        if (same(active(room), change.after)) continue;
        if (!same(active(room), change.before))
          throw Error("Orders changed. Review before continuing.");
        await room.setFlag("indy-ventures", "standardBoons", {
          ...room.getFlag("indy-ventures", "standardBoons"),
          active: change.after,
        });
        if (!same(active(room), change.after))
          throw Error("Departure was not saved.");
      }
      move(r, exit);
      r.lastOperation = id;
      await saveRegistry(store, r);
    },
    {
      scope: "exit:" + source,
      resume: true,
      prepare(r, old) {
        assertIdle(store, id);
        if (old?.exit) return;
        const fresh = previewExit(
          r,
          r.sites[source],
          exit.members,
          destination,
          store.actors,
          exit.remove,
        );
        if (!same(fresh.changes, exit.changes))
          throw Error("Orders changed. Preview again.");
      },
    },
  );
}
