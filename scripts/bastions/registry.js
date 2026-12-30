import { MODULE_ID, SETTINGS } from "../constants.js";
export function emptyRegistry() {
  return { version: 2, revision: 0, defaults: {}, sites: {}, dormant: {} };
}
export function registry() {
  const raw = game.settings.get(MODULE_ID, SETTINGS.registry);
  if (!raw) return null;
  const r = JSON.parse(raw);
  if (r.version !== 2) throw new Error("Unsupported bastion registry.");
  return r;
}
export function characters() {
  return new Map(
    game.actors
      .filter(
        (actor) => actor.type === "character" && !actor.isToken && !actor.pack,
      )
      .map((actor) => [actor.uuid, actor]),
  );
}
export function validate(r, actors) {
  if (
    r?.version !== 2 ||
    !Number.isInteger(r.revision) ||
    !r.sites ||
    !r.dormant ||
    !r.defaults
  )
    return ["Invalid bastion registry"];
  const errors = [],
    seen = new Set();
  for (const [key, site] of [
    ...Object.entries(r.sites),
    ...Object.entries(r.dormant),
  ]) {
    if (
      key !== site.host ||
      !Array.isArray(site.members) ||
      (r.dormant[key] && site.members?.length)
    )
      errors.push("Invalid registration " + key);
    for (const uuid of [key, ...(site.members ?? [])]) {
      const actor = actors.get(uuid);
      if (
        !/^Actor\.[a-zA-Z0-9]+$/.test(uuid) ||
        actor?.uuid !== uuid ||
        actor.type !== "character" ||
        actor.isToken ||
        actor.pack
      )
        errors.push("Missing world character " + uuid);
      if (seen.has(uuid)) errors.push("Duplicate bastion role " + uuid);
      seen.add(uuid);
    }
  }
  return errors;
}
export function route(r, uuid) {
  if (r?.dormant[uuid]) return { kind: "dormant", host: null };
  if (r?.sites[uuid]) return { kind: "shared", host: uuid };
  const site = Object.values(r?.sites ?? {}).find((s) =>
    s.members.includes(uuid),
  );
  return site
    ? { kind: "member", host: site.host }
    : { kind: "personal", host: uuid };
}
let lastRaw, lastMigration;
export function pendingMigration(r = registry()) {
  if (r && r.lastOperation !== "migration") return null;
  const raw = globalThis.game?.settings?.get(MODULE_ID, SETTINGS.operations);
  if (!raw) return null;
  if (raw !== lastRaw) {
    lastMigration = JSON.parse(raw).migration;
    lastRaw = raw;
  }
  return lastMigration?.stage !== "done" ? lastMigration?.blocked : null;
}
export function sleeping(actor, r = registry()) {
  if (actor && pendingMigration(r)?.includes(actor.uuid)) return true;
  return !!actor && route(r, actor.uuid).host !== actor.uuid;
}
