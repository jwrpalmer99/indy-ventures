/**
 * Indy Ventures - Save Venture from Actor to Compendium
 * Run as a Script Macro (GM).
 *
 * Flow:
 * 1) Pick an actor (defaults to controlled token actor when possible).
 * 2) Pick one of that actor's venture-enabled facilities.
 * 3) Save to indy-ventures.venture-facilities.
 *    - Updates existing when identifier+name (or name) matches.
 *    - If identifier matches but name differs, creates a new entry with a new identifier.
 */

const MODULE_ID = "indy-ventures";
const PACK_ID = `${MODULE_ID}.venture-facilities`;

function isVentureFacility(item) {
  if (!item || item.documentName !== "Item" || item.type !== "facility") return false;
  return Boolean(item.getFlag(MODULE_ID, "config")?.enabled);
}

function getControlledTokenActor() {
  const controlled = canvas?.tokens?.controlled ?? [];
  const actors = controlled.map(token => token.actor).filter(Boolean);
  if (actors.length === 1) return actors[0];
  return null;
}

function getActorsWithVentures() {
  return game.actors
    .filter(actor => actor.type === "character")
    .filter(actor => (actor.itemTypes?.facility ?? []).some(isVentureFacility))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function getActorVentureFacilities(actor) {
  return (actor?.itemTypes?.facility ?? [])
    .filter(isVentureFacility)
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function chooseFromList({ title, label, choices, initialValue = "" }) {
  const options = choices
    .map(choice => {
      const selected = String(choice.value) === String(initialValue) ? " selected" : "";
      return `<option value="${foundry.utils.escapeHTML(String(choice.value))}"${selected}>${foundry.utils.escapeHTML(String(choice.label))}</option>`;
    })
    .join("");

  const content = `
    <form>
      <div class="form-group">
        <label>${foundry.utils.escapeHTML(label)}</label>
        <div class="form-fields">
          <select name="choice">${options}</select>
        </div>
      </div>
    </form>
  `;

  return new Promise(resolve => {
    new Dialog({
      title,
      content,
      buttons: {
        ok: {
          label: "Select",
          callback: html => resolve(String(html.find('[name="choice"]').val() ?? ""))
        },
        cancel: {
          label: "Cancel",
          callback: () => resolve(null)
        }
      },
      default: "ok",
      close: () => resolve(null)
    }).render(true);
  });
}

function slugifyIdentifier(value, fallback = "venture") {
  const slug = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function getUniqueIdentifier(baseIdentifier, docs) {
  const existing = new Set(
    docs
      .map(doc => String(doc.system?.identifier ?? "").trim())
      .filter(Boolean)
  );

  const base = slugifyIdentifier(baseIdentifier);
  if (!existing.has(base)) return base;

  let index = 2;
  let candidate = `${base}-${index}`;
  while (existing.has(candidate)) {
    index += 1;
    candidate = `${base}-${index}`;
  }
  return candidate;
}

async function saveFacilityToPack({ pack, facility }) {
  const data = facility.toObject();
  delete data._id;
  data.folder = null;
  data.sort = 0;
  data.ownership = { default: 0 };

  // Store a reusable template. Missing state initializes from the configured profit die.
  const flags = data.flags[MODULE_ID];
  delete flags.state;
  delete flags.permissions;
  delete flags.pendingSettlement;
  if (flags.standardBoons) {
    Object.assign(flags.standardBoons, { turnId: "", startedThisTurn: 0, active: [] });
  }

  const docs = await pack.getDocuments();
  const identifier = String(data.system?.identifier ?? "").trim();
  const sameIdentifier = identifier
    ? docs.filter(doc => String(doc.system?.identifier ?? "").trim() === identifier)
    : [];
  const sameIdentifierSameName = sameIdentifier.find(doc => doc.name === data.name);

  if (sameIdentifierSameName) {
    await pack.documentClass.updateDocuments([{ ...data, _id: sameIdentifierSameName.id }], {
      recursive: false,
      pack: pack.collection
    });
    return { action: "updated" };
  }

  if (sameIdentifier.length) {
    const newIdentifier = getUniqueIdentifier(identifier, docs);
    foundry.utils.setProperty(data, "system.identifier", newIdentifier);
    await pack.documentClass.createDocuments([data], {
      pack: pack.collection
    });
    return { action: "created", newIdentifier };
  }

  const sameName = docs.find(doc => doc.name === data.name);
  if (sameName) {
    await pack.documentClass.updateDocuments([{ ...data, _id: sameName.id }], {
      recursive: false,
      pack: pack.collection
    });
    return { action: "updated" };
  }

  await pack.documentClass.createDocuments([data], {
    pack: pack.collection
  });
  return { action: "created" };
}

(async () => {
  if (!game.user.isGM) {
    ui.notifications.error("Only a GM can run this macro.");
    return;
  }

  const pack = game.packs.get(PACK_ID);
  if (!pack) {
    ui.notifications.error(`Compendium not found: ${PACK_ID}`);
    return;
  }

  const actors = getActorsWithVentures();
  if (!actors.length) {
    ui.notifications.warn("No character actors with venture-enabled facilities were found.");
    return;
  }

  const controlledActor = getControlledTokenActor();
  const initialActorId = actors.some(actor => actor.id === controlledActor?.id)
    ? controlledActor.id
    : actors[0].id;

  const actorId = await chooseFromList({
    title: "Select Actor",
    label: "Actor",
    choices: actors.map(actor => ({ value: actor.id, label: actor.name })),
    initialValue: initialActorId
  });
  if (!actorId) return;

  const actor = actors.find(entry => entry.id === actorId);
  if (!actor) {
    ui.notifications.error("Selected actor not found.");
    return;
  }

  const facilities = getActorVentureFacilities(actor);
  if (!facilities.length) {
    ui.notifications.warn(`${actor.name} has no venture-enabled facilities.`);
    return;
  }

  const facilityId = await chooseFromList({
    title: "Select Venture Facility",
    label: "Facility",
    choices: facilities.map(facility => ({ value: facility.id, label: facility.name })),
    initialValue: facilities[0].id
  });
  if (!facilityId) return;

  const facility = facilities.find(entry => entry.id === facilityId);
  if (!facility) {
    ui.notifications.error("Selected facility not found.");
    return;
  }

  const wasLocked = pack.locked;
  try {
    if (wasLocked) await pack.configure({ locked: false });

    const result = await saveFacilityToPack({ pack, facility });
    if (result.action === "updated") {
      ui.notifications.info(`Updated compendium venture: ${facility.name}`);
    } else if (result.newIdentifier) {
      ui.notifications.info(`Added compendium venture copy: ${facility.name} (identifier: ${result.newIdentifier})`);
    } else {
      ui.notifications.info(`Added compendium venture: ${facility.name}`);
    }
  } catch (error) {
    console.error(`${MODULE_ID} | Failed to save venture to compendium`, error);
    ui.notifications.error("Failed to save venture to compendium. Check console for details.");
  } finally {
    if (wasLocked) await pack.configure({ locked: true });
  }
})();
