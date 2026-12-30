import { MODULE_ID } from "./constants.js";
import { getPrimaryGmUser, getVentureSummaryWhisperUserIds, withFacilityVentureLock } from "./shared-bastion.js";

// Rooms can share a wallet, a turn quota and a chat card. Use a common write queue
// on the active GM. Roll prompts are dispatched before taking this lock.
export function serializeWrites(work) {
  return withFacilityVentureLock("settlements", work);
}

export async function updateCurrency(actor, changes) {
  await actor.update(changes);
  for (const [path, expected] of Object.entries(changes)) {
    if (Number(foundry.utils.getProperty(actor, path)) !== expected) {
      throw new Error("Could not verify currency for " + actor.name + ".");
    }
  }
}

// Raw module socket messages do not authenticate the supplied user ID.
// A private, short-lived message provides the server's create hook userId instead.
export async function sendActionRequest(payload) {
  const request = await ChatMessage.implementation.create({
    content: "Indy Ventures",
    whisper: [payload.gmUserId],
    sound: null,
    flags: { [MODULE_ID]: { actionRequest: payload } }
  }, { render: false });
  if (!request) throw new Error("Unable to send the request to the GM.");
}

// Deliver prompts only to the intended controller. Responses return through
// sendActionRequest so the GM uses the Foundry create hook's authenticated user.
export async function sendPrompt(prompt, failed) {
  let message;
  try {
    message = await ChatMessage.implementation.create({
      content: "Indy Ventures",
      whisper: [prompt.targetUserId],
      sound: null,
      flags: { [MODULE_ID]: { prompt: { ...prompt, gmUserId: game.user.id } } }
    }, { render: false });
  } catch {
    return failed();
  }
  if (!message) return failed();
  try { await message.delete({ render: false }); }
  catch { ui.notifications.warn("An Indy Ventures prompt could not be removed."); }
}

export async function postBastionRoll(roll, data, facility, privateFallback = false) {
  const viewers = facility?.actor && getVentureSummaryWhisperUserIds(facility.actor, [{facilityUuid:facility.uuid}]);
  if (!viewers && !privateFallback) return roll.toMessage(data);

  // Public roll mode clears a supplied whisper. Apply the audience after
  // Roll prepares the document, preserving more restrictive native roll modes.
  const prepared = await roll.toMessage(data, { create: false });
  const audience = viewers ?? game.users.filter(u=>u.isGM).map(u=>u.id);
  const recipients = prepared.whisper?.length
    ? prepared.whisper.filter(id=>audience.includes(id?.id??id))
    : audience;
  if (!recipients.length) throw Error("No permitted recipients for this roll.");
  return ChatMessage.implementation.create({...prepared, whisper: recipients});
}

const marker = "pendingSettlement";

export function pendingSettlement(facility) {
  return facility.getFlag(MODULE_ID, marker);
}

export function assertAvailable(facility) {
  const pending = pendingSettlement(facility);
  if (pending) throw new Error(facility.name + " needs GM review of " + pending.action + " (" + pending.id + ").");
}

// Foundry cannot atomically commit a wallet, an embedded document and an item grant.
// A saved marker survives loss of the GM or an acknowledgement. Never guess whether
// an external grant succeeded. A GM can inspect the stage and reconcile before unlocking.
export async function settle(facility, details, work) {
  assertAvailable(facility);
  const entry = { ...details, id: foundry.utils.randomID(), user: game.user.id };
  const stage = async name => {
    if (getPrimaryGmUser()?.id !== game.user.id) throw new Error("The active GM changed.");
    await facility.update({ ["flags." + MODULE_ID + "." + marker]: { ...entry, stage: name } });
    const saved = pendingSettlement(facility);
    if (saved?.id !== entry.id || saved.stage !== name) throw new Error("Unable to record transaction.");
  };
  await stage("started");
  try {
    const result = await work(stage);
    await facility.unsetFlag(MODULE_ID, marker);
    assertAvailable(facility);
    return result;
  } catch (error) {
    ui.notifications?.warn?.(facility.name + " needs GM review before another transaction (" + entry.id + ").");
    throw error;
  }
}

export async function acknowledgeSettlement(facility, id) {
  if (!game.user.isGM || !id) throw new Error("A GM and transaction ID are required.");
  return serializeWrites(async () => {
    if (pendingSettlement(facility)?.id !== id) throw new Error("Transaction changed.");
    await facility.unsetFlag(MODULE_ID, marker);
    assertAvailable(facility);
  });
}
