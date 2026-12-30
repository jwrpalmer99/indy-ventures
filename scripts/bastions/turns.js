import { authority, exclusive, record, assertIdle } from "./operations.js";
import { route } from "./registry.js";
export function selectSites(r, eligible, selected = null) {
  return [...new Set(eligible)].filter((id) => {
    if (route(r, id).host !== id) return false;
    if (selected !== null) return selected.includes(id);
    const site = r.sites[id];
    return site ? site.members.length > 0 : !r.defaults.sharedOnly;
  });
}
export function durationOwners(r, host) {
  if (route(r, host).host !== host) return [];
  return [...new Set([host, ...(r.sites[host]?.members ?? [])])];
}

// The durable reservation excludes roster edits while native code or a player is answering.
// Only receipt writes use the GM queue. Never hold it across a native call or prompt.
const running = new Map();
export function advance(store, batch) {
  if (running.has(batch.id)) return running.get(batch.id);
  const work = runBatch(store, batch).finally(() => running.delete(batch.id));
  running.set(batch.id, work);
  return work;
}
async function runBatch(store, batch) {
  const report = { completed: [], skipped: [], failed: [], uncertain: [] };
  const { id, revision } = batch;
  if (!batch.selected.length) return report;
  const op = await exclusive(async () => {
    authority(store);
    const r = store.read("registry");
    const old = store.read("operations")?.[id];
    if (old) {
      if (JSON.stringify(old.batch) !== JSON.stringify(batch))
        throw Error("Batch identity changed");
      if (old.stage === "done") return old;
    }
    assertIdle(store, id);
    if (r.revision !== revision)
      throw Error("Roster changed before advancement.");
    if (old) return old;
    const hosts = selectSites(r, [...store.actors.keys()], batch.selected);
    if (!hosts.length) return null;
    const entry = { batch, stage: "reserved", blocked: hosts, sites: {} };
    await record(store, id, entry);
    return entry;
  });
  if (!op) return report;
  const save = () => exclusive(() => record(store, id, op));
  if (op.stage === "history") {
    report.uncertain.push("history");
    return report;
  }
  if (op.stage === "reserved") {
    op.stage = "history";
    await save();
    await store.history(batch);
    op.stage = "running";
    await save();
  }
  for (const host of op.blocked) {
    if (op.sites[host]?.stage === "done") {
      report.skipped.push(host);
      continue;
    }
    if (op.sites[host]) {
      report.uncertain.push(host);
      continue;
    }
    if (!store.actors.has(host)) {
      report.failed.push(host);
      continue;
    }
    const state = (op.sites[host] = { stage: "native" });
    await save();
    try {
      const message = await store.native(host, batch);
      state.message = message?.uuid;
      state.stage = "processing";
      await save();
      await store.process(host, message, batch);
      authority(store);
      state.stage = "done";
      await save();
      report.completed.push(host);
    } catch (error) {
      authority(store);
      state.stage = "review";
      state.error = String(error.message);
      await save();
      report.uncertain.push(host);
    }
  }
  if (
    !report.uncertain.length &&
    !report.failed.length &&
    op.stage !== "done"
  ) {
    op.stage = "done";
    await save();
  }
  return report;
}
// The GM has inspected history or manually completed the indicated site.
export function reconcile(store, id, host) {
  return exclusive(async () => {
    const op = store.read("operations")?.[id];
    if (!op?.batch || running.has(id) || op.stage === "done")
      throw Error("Batch unavailable.");
    if (host === "history" && op.stage === "history") op.stage = "running";
    else if (op.sites[host]) op.sites[host].stage = "done";
    else throw Error("Unknown batch entry.");
    await record(store, id, op);
  });
}
