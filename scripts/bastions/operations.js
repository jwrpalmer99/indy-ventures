import { recalculate } from "./levels.js";
import { MODULE_ID, SETTINGS } from "../constants.js";
import { characters, emptyRegistry, validate } from "./registry.js";
let tail = Promise.resolve();
export function exclusive(work) {
  const next = tail.then(work);
  tail = next.catch(() => {});
  return next;
}
export function worldStore(primary) {
  return {
    primary,
    get actors() {
      return characters();
    },
    read(key) {
      const raw = game.settings.get(MODULE_ID, SETTINGS[key]);
      return raw ? JSON.parse(raw) : null;
    },
    async write(key, value) {
      if (!primary()) throw Error("Active GM required");
      const raw = JSON.stringify(value);
      await game.settings.set(MODULE_ID, SETTINGS[key], raw);
      if (game.settings.get(MODULE_ID, SETTINGS[key]) !== raw)
        throw Error("Could not save " + key);
    },
  };
}
export function authority(store) {
  if (!store.primary()) throw Error("Active GM required");
}
export async function saveRegistry(store, r) {
  authority(store);
  assertIdle(store, r.lastOperation);
  recalculate(r, store.actors);
  const errors = validate(r, store.actors);
  if (errors.length) throw Error(errors.join(", "));
  const current = store.read("registry");
  if ((current?.revision ?? 0) !== r.revision) throw Error("Stale revision");
  r.revision++;
  await store.write("registry", r);
}
export async function record(store, id, entry) {
  authority(store);
  const ops = store.read("operations") ?? {};
  ops[id] = entry;
  await store.write("operations", ops);
}
// Work that spans documents must leave its recovery evidence until the final receipt.
export function runOnce(
  store,
  id,
  revision,
  work,
  { scope = "gm", resume = false, prepare } = {},
) {
  return exclusive(async () => {
    authority(store);
    if (!id || typeof id !== "string" || id in Object.prototype)
      throw Error("Invalid request");
    const old = store.read("operations")?.[id];
    if (old && (old.scope !== scope || old.revision !== revision))
      throw Error("Request identity mismatch");
    if (old?.stage === "done") return "done";
    if (old && !resume) throw Error("Operation needs GM review");
    const r = store.read("registry") ?? emptyRegistry();
    if (old && resume && r.lastOperation === id) {
      await record(store, id, { ...old, stage: "done" });
      return "done";
    }
    if (r.revision !== revision)
      throw Error("Stale registry revision. Reopen the manager.");
    await prepare?.(r, old);
    const receipt = old ?? { scope, revision, stage: "started" };
    const stage = async (patch) =>
      record(store, id, Object.assign(receipt, patch));
    if (!old) await stage({});
    await work(r, stage, receipt);
    await stage({ stage: "done" });
    return "done";
  });
}

export function assertIdle(store, except) {
  for (const [id, op] of Object.entries(store.read("operations") ?? {})) {
    if (id !== except && op.stage !== "done" && op.blocked?.length)
      throw Error("Finish or reconcile the previous bastion operation first.");
  }
}
