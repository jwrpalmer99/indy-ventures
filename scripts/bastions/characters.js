import { allowed } from "./access.js";
import { registry, characters } from "./registry.js";
import { worldStore } from "./operations.js";
import {
  getPrimaryGmUser,
  getFacilityVenturePermissionLevel,
  isIndyVentureFacility,
} from "../shared-bastion.js";

import { transact, canClaim } from "./rewards.js";
export const openedBy = new WeakMap();
function context(facility, user, character) {
  const hasCap =
    isIndyVentureFacility(facility) ||
    facility.getFlag("indy-ventures", "permissions");
  return {
    user,
    character,
    facility,
    actors: characters(),
    host: facility.actor.uuid,
    cap: hasCap ? getFacilityVenturePermissionLevel(facility, user) : 3,
  };
}
export function eligible(facility, pool) {
  const r = registry(),
    site = r?.sites[facility.actor.uuid];
  return (site?.members ?? []).filter(
    (id) =>
      allowed(r, context(facility, game.user, id), "claim") &&
      (!pool || canClaim(pool, id)),
  );
}
export async function chooseActor(facility, action, pool) {
  const r = registry(),
    actor = facility.actor,
    site = r?.sites[actor.uuid];
  if (!r) return {};
  const identity = {
    revision: r.revision,
    character: actor.uuid,
    id: foundry.utils.randomID(),
  };
  if (!site) return identity;
  const list = eligible(facility, pool);
  if (!list.length) {
    ui.notifications.warn("No eligible member for this action.");
    return null;
  }
  const preferred = openedBy.get(actor);
  const esc = foundry.utils.escapeHTML;
  const options = list
    .map(
      (id) =>
        '<option value="' +
        esc(id) +
        '" ' +
        (id === preferred ? "selected" : "") +
        ">" +
        esc(characters().get(id).name) +
        " (" +
        esc(id) +
        ")</option>",
    )
    .join("");
  const selected = await foundry.applications.api.DialogV2.prompt({
    window: { title: actor.name + " · " + facility.name },
    content:
      "<label>" +
      esc(action) +
      "<select name='member'>" +
      options +
      "</select></label>",
    rejectClose: false,
    ok: {
      label: "Confirm",
      callback: (_, button) => button.form.elements.member.value,
    },
  });
  return selected ? { ...identity, character: selected } : null;
}
export async function act(facility, user, identity, action, work) {
  if (!registry()) return work(null);
  if (!identity?.character || !identity.id)
    throw Error("Reopen the bastion and choose a character.");
  const store = worldStore(() => getPrimaryGmUser()?.id === game.user.id);
  let result;
  await transact(store, context(facility, user, identity.character), {
    id: identity.id,
    revision: identity.revision,
    action,
    write: async (character) => {
      result = await work(character);
    },
  });
  return (
    result ?? { ok: false, message: "Request already handled.", level: "warn" }
  );
}
