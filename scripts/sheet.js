import { isMigrationWrite } from "./bastions/migration.js";
import { acknowledgeSettlement, pendingSettlement } from "./settlement.js";
import { DICE_STEPS, MODULE_ID, SETTINGS, TEMPLATE_PATHS } from "./constants.js";
import {
  prepareFacilitySheetContext,
  sanitizeConfigPatchForUpdate,
  sanitizeStatePatchForUpdate
} from "./config.js";
import { parseBoonsText, parseBoonPerTurnLimit, parseBoonPurchaseWhen, resolveRewardDocumentSync } from "./utils.js";
import { moduleLog } from "./logger.js";
import {
  canManageFacilityVenture,
  getSharedBastionLevel,
  getSharedBastionFacilitySlotLimits,
  getSharedBastionSpecialFacilityLimitStatus,
  isSharedBastionActor,
  isIndyVentureFacility,
  sanitizeFacilityVenturePermissionsPatch
} from "./shared-bastion.js";

const BOON_TEXTAREA_SELECTOR = `textarea[name="flags.${MODULE_ID}.config.boonsText"]`;
const TIDY_MODULE_ID = "tidy5e-sheet";
const TIDY_ITEM_DETAILS_SELECTOR = '[data-tab-contents-for="details"], [data-tab="details"].tab-content, [data-tab="details"] .tab-content';
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const bastionContextBySheet = new WeakMap();
let tidyIntegrationRegistered = false;

function resolveHtmlRoot(sheet, html) {
  if (html instanceof HTMLElement) return html;
  if (Array.isArray(html) && (html[0] instanceof HTMLElement)) return html[0];
  if (html?.jquery && (html[0] instanceof HTMLElement)) return html[0];
  if (sheet?.element instanceof HTMLElement) return sheet.element;
  return null;
}

function resolveDroppedUuid(data) {
  if (data?.uuid) return data.uuid;
  const id = data?.id ?? data?._id;
  if (data?.pack && id) return `Compendium.${data.pack}.${id}`;
  return "";
}

function getVentureModifierFromEffect(effect) {
  if (!effect) return null;
  const rawFlagData = effect.getFlag(MODULE_ID, "ventureModifier");
  const fromFlags = (rawFlagData && (typeof rawFlagData === "object")) ? foundry.utils.deepClone(rawFlagData) : {};
  const fromChanges = {};
  for (const change of effect.changes ?? []) {
    const key = String(change?.key ?? "");
    const prefix = `flags.${MODULE_ID}.ventureModifier.`;
    if (!key.startsWith(prefix)) continue;
    const subKey = key.slice(prefix.length);
    foundry.utils.setProperty(fromChanges, subKey, change?.value);
  }
  // Flags are authoritative for runtime values like remainingTurns.
  const merged = foundry.utils.mergeObject(fromChanges, fromFlags, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });
  if (!merged || (typeof merged !== "object") || (Object.keys(merged).length === 0)) return null;
  return merged;
}

function asBool(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "y", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "n", "off", ""].includes(normalized)) return false;
    return false;
  }
  return Boolean(value);
}

function asInt(value, fallback = 0) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildVentureModifierSummary(modifier, effect = null) {
  if (!modifier || (typeof modifier !== "object")) return "";
  const lines = [];
  const scope = asBool(modifier.applyToAllVentures)
    ? game.i18n.localize("INDYVENTURES.EffectSummary.ScopeAll")
    : game.i18n.localize("INDYVENTURES.EffectSummary.ScopeThis");
  lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.Scope")}: ${scope}`);

  const profitDieStep = asInt(modifier.profitDieStep, 0);
  if (profitDieStep) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.ProfitDieStep")}: ${profitDieStep > 0 ? "+" : ""}${profitDieStep}`);
  if (modifier.profitDieOverride) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.ProfitDieOverride")}: ${modifier.profitDieOverride}`);
  if (modifier.minProfitDie) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.MinProfitDie")}: ${modifier.minProfitDie}`);

  const lossDieStep = asInt(modifier.lossDieStep, 0);
  if (lossDieStep) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.LossDieStep")}: ${lossDieStep > 0 ? "+" : ""}${lossDieStep}`);
  if (modifier.lossDieOverride) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.LossDieOverride")}: ${modifier.lossDieOverride}`);
  if (modifier.maxLossDie) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.MaxLossDie")}: ${modifier.maxLossDie}`);
  const successThresholdOverride = asInt(modifier.successThresholdOverride, 0);
  if (successThresholdOverride > 0) {
    lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.SuccessThresholdOverride")}: ${successThresholdOverride}`);
  }

  const profitRollBonus = asInt(modifier.profitRollBonus, 0);
  if (profitRollBonus) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.ProfitRollBonus")}: ${profitRollBonus > 0 ? "+" : ""}${profitRollBonus}`);

  const remainingTurnsRaw = modifier.remainingTurns;
  const hasRemainingTurns = (remainingTurnsRaw !== undefined) && (remainingTurnsRaw !== null) && (String(remainingTurnsRaw).trim() !== "");
  if (hasRemainingTurns) {
    lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.RemainingTurns")}: ${Math.max(asInt(remainingTurnsRaw, 0), 0)}`);
  }
  const durationFormula = String(modifier.durationFormula ?? "").trim();
  if (durationFormula) lines.push(`${game.i18n.localize("INDYVENTURES.EffectSummary.DurationFormula")}: ${durationFormula}`);
  if (String(modifier.bastionDurationType ?? "").trim() === "nextBastionTurn") {
    lines.push(game.i18n.localize("INDYVENTURES.EffectSummary.BastionDurationNextTurn"));
  }
  if (!asBool(modifier.consumePerTurn ?? true)) {
    lines.push(game.i18n.localize("INDYVENTURES.EffectSummary.NoConsume"));
  }
  if (effect?.getFlag?.(MODULE_ID, "ventureModifierTemplate") === true) {
    lines.push(game.i18n.localize("INDYVENTURES.EffectSummary.TemplateNote"));
  }

  if (lines.length <= 1) lines.push(game.i18n.localize("INDYVENTURES.EffectSummary.NoChanges"));
  return lines.join("\n");
}

function bindActiveEffectModifierSummary(sheet, html) {
  const effect = sheet?.object;
  if (!effect || (effect.documentName !== "ActiveEffect")) return;
  const modifier = getVentureModifierFromEffect(effect);
  if (!modifier) return;

  const root = resolveHtmlRoot(sheet, html);
  if (!root || root.querySelector(".indy-venture-modifier-summary")) return;

  const doc = root.ownerDocument;
  const target = root.querySelector("form") ?? root;
  if (!target) return;

  const wrapper = doc.createElement("div");
  wrapper.classList.add("form-group", "indy-venture-modifier-summary");

  const label = doc.createElement("label");
  label.textContent = game.i18n.localize("INDYVENTURES.EffectSummary.Label");

  const fields = doc.createElement("div");
  fields.classList.add("form-fields");

  const summary = doc.createElement("textarea");
  summary.readOnly = true;
  summary.classList.add("indy-venture-modifier-summary-text");
  summary.rows = 6;
  summary.value = buildVentureModifierSummary(modifier, effect);

  fields.append(summary);
  wrapper.append(label, fields);

  const header = target.querySelector(".sheet-header, header");
  if (header?.after) header.after(wrapper);
  else {
    const firstGroup = target.querySelector(".form-group");
    if (firstGroup) firstGroup.before(wrapper);
    else target.prepend(wrapper);
  }
}

function buildUuidLink(data) {
  const uuid = resolveDroppedUuid(data);
  if (!uuid) return "";
  const label = String(data?.name ?? data?.data?.name ?? uuid).replace(/[{}]/g, "").trim() || uuid;
  return `@UUID[${uuid}]{${label}}`;
}

function insertAtCursor(textarea, text) {
  const current = textarea.value ?? "";
  const start = Number.isInteger(textarea.selectionStart) ? textarea.selectionStart : current.length;
  const end = Number.isInteger(textarea.selectionEnd) ? textarea.selectionEnd : start;
  const nextValue = `${current.slice(0, start)}${text}${current.slice(end)}`;

  textarea.value = nextValue;
  const cursor = start + text.length;
  textarea.selectionStart = cursor;
  textarea.selectionEnd = cursor;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.focus();
}

function normalizeLimitText(value) {
  const raw = String(value ?? "").trim();
  if (!raw || (raw === "1")) return "";
  const limit = parseBoonPerTurnLimit(raw, 1);
  if (limit === null) return "unlimited";
  return String(limit);
}

function normalizeGroupLimitText(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const limit = parseBoonPerTurnLimit(raw, null);
  if (limit === null) return "";
  return String(limit);
}

function buildRewardReference(uuid, label = "") {
  const rewardUuid = String(uuid ?? "").trim();
  if (!rewardUuid) return "";
  const safeLabel = String(label ?? "").replace(/[{}]/g, "").trim();
  if (!safeLabel) return rewardUuid;
  return `@UUID[${rewardUuid}]{${safeLabel}}`;
}

function normalizeRewardReferenceText(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const match = raw.match(/^@UUID\[([^\]]+)](?:\{([^}]+)})?$/i);
  if (match) {
    const uuid = String(match[1] ?? "").trim();
    const label = String(match[2] ?? "").trim();
    if (!uuid) return "";
    if (label) return buildRewardReference(uuid, label);
    const doc = resolveRewardDocumentSync(uuid);
    return buildRewardReference(uuid, doc?.name ?? "");
  }

  const doc = resolveRewardDocumentSync(raw);
  return buildRewardReference(raw, doc?.name ?? "");
}

function normalizePurchaseWhenText(value) {
  return parseBoonPurchaseWhen(value, "default");
}

function getBoonPurchaseWhenOptions() {
  return [
    { value: "default", label: game.i18n.localize("INDYVENTURES.BoonPurchaseWhen.Default") },
    { value: "loss", label: game.i18n.localize("INDYVENTURES.BoonPurchaseWhen.Loss") },
    { value: "profit", label: game.i18n.localize("INDYVENTURES.BoonPurchaseWhen.Profit") }
  ];
}

function getDieSelectOptions() {
  return ["", ...DICE_STEPS];
}

function normalizeDieSelectValue(value) {
  const die = String(value ?? "").trim().toLowerCase();
  return DICE_STEPS.includes(die) ? die : "";
}

function asIntegerOr(value, fallback = 0) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asNonNegativeIntegerOrNull(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const parsed = Number.parseInt(text, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(parsed, 0);
}

function asPositiveIntegerOrNull(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const parsed = Number.parseInt(text, 10);
  if (!Number.isFinite(parsed) || (parsed < 1)) return null;
  return parsed;
}

function escapeHtmlAttribute(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildModifierBuilderDialogContent(initialName) {
  const dieOptions = getDieSelectOptions()
    .map(die => {
      const label = die || game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderNone");
      return `<option value="${die}">${label}</option>`;
    })
    .join("");

  const value = escapeHtmlAttribute(initialName);
  return `
    <div class="indy-boon-modifier-scroll">
      <form class="indy-boon-modifier-form" data-indy-modifier-form>
        <p class="hint">${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderHelp")}</p>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderEffectName")}</label>
          <div class="form-fields">
            <input type="text" name="name" value="${value}" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderScope")}</label>
          <div class="form-fields">
            <label><input type="checkbox" name="applyToAllVentures" /> ${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderScopeAll")}</label>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderProfitDieStep")}</label>
          <div class="form-fields">
            <input type="number" name="profitDieStep" step="1" value="0" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderProfitDieOverride")}</label>
          <div class="form-fields">
            <select name="profitDieOverride">${dieOptions}</select>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderMinProfitDie")}</label>
          <div class="form-fields">
            <select name="minProfitDie">${dieOptions}</select>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderLossDieStep")}</label>
          <div class="form-fields">
            <input type="number" name="lossDieStep" step="1" value="0" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderLossDieOverride")}</label>
          <div class="form-fields">
            <select name="lossDieOverride">${dieOptions}</select>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderMaxLossDie")}</label>
          <div class="form-fields">
            <select name="maxLossDie">${dieOptions}</select>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderSuccessThresholdOverride")}</label>
          <div class="form-fields">
            <input type="number" name="successThresholdOverride" min="1" step="1" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderProfitRollBonus")}</label>
          <div class="form-fields">
            <input type="number" name="profitRollBonus" step="1" value="0" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderDurationMode")}</label>
          <div class="form-fields">
            <select name="durationMode">
              <option value="standard">${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderDurationModeStandard")}</option>
              <option value="nextBastionTurn">${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderDurationModeNextBastionTurn")}</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderRemainingTurns")}</label>
          <div class="form-fields">
            <input type="number" name="remainingTurns" min="1" step="1" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderDurationFormula")}</label>
          <div class="form-fields">
            <input type="text" name="durationFormula" placeholder="1d6" />
          </div>
        </div>
        <div class="form-group">
          <label>${game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderConsumePerTurn")}</label>
          <div class="form-fields">
            <input type="checkbox" name="consumePerTurn" checked />
          </div>
        </div>
      </form>
    </div>
  `;
}

function readModifierBuilderDataFromForm(form) {
  if (!form) return null;
  const data = new FormData(form);
  return {
    name: String(data.get("name") ?? "").trim(),
    applyToAllVentures: data.get("applyToAllVentures") !== null,
    profitDieStep: asIntegerOr(data.get("profitDieStep"), 0),
    profitDieOverride: normalizeDieSelectValue(data.get("profitDieOverride")),
    minProfitDie: normalizeDieSelectValue(data.get("minProfitDie")),
    lossDieStep: asIntegerOr(data.get("lossDieStep"), 0),
    lossDieOverride: normalizeDieSelectValue(data.get("lossDieOverride")),
    maxLossDie: normalizeDieSelectValue(data.get("maxLossDie")),
    successThresholdOverride: asPositiveIntegerOrNull(data.get("successThresholdOverride")),
    profitRollBonus: asIntegerOr(data.get("profitRollBonus"), 0),
    durationMode: String(data.get("durationMode") ?? "standard").trim() || "standard",
    remainingTurns: asNonNegativeIntegerOrNull(data.get("remainingTurns")),
    durationFormula: String(data.get("durationFormula") ?? "").trim(),
    consumePerTurn: data.get("consumePerTurn") !== null
  };
}

function resolveModifierBuilderForm(event, button) {
  if (button?.form) return button.form;

  const eventTarget = event?.currentTarget ?? event?.target ?? null;
  if (eventTarget?.closest) {
    const appRoot = eventTarget.closest(".application, .app, .window-app");
    const fromRoot = appRoot?.querySelector?.("[data-indy-modifier-form]");
    if (fromRoot) return fromRoot;
  }

  const activeWindow = ui.windows ? Object.values(ui.windows).at(-1) : null;
  const activeElement = activeWindow?.element?.[0] ?? activeWindow?.element ?? null;
  const fromActive = activeElement?.querySelector?.("[data-indy-modifier-form]");
  if (fromActive) return fromActive;

  return document.querySelector("[data-indy-modifier-form]");
}

function readModifierBuilderDataFromLegacyHtml(html) {
  if (!html?.find) return null;
  const read = name => html.find(`[name='${name}']`).val();
  const checked = name => html.find(`[name='${name}']`).is(":checked");
  return {
    name: String(read("name") ?? "").trim(),
    applyToAllVentures: checked("applyToAllVentures"),
    profitDieStep: asIntegerOr(read("profitDieStep"), 0),
    profitDieOverride: normalizeDieSelectValue(read("profitDieOverride")),
    minProfitDie: normalizeDieSelectValue(read("minProfitDie")),
    lossDieStep: asIntegerOr(read("lossDieStep"), 0),
    lossDieOverride: normalizeDieSelectValue(read("lossDieOverride")),
    maxLossDie: normalizeDieSelectValue(read("maxLossDie")),
    successThresholdOverride: asPositiveIntegerOrNull(read("successThresholdOverride")),
    profitRollBonus: asIntegerOr(read("profitRollBonus"), 0),
    durationMode: String(read("durationMode") ?? "standard").trim() || "standard",
    remainingTurns: asNonNegativeIntegerOrNull(read("remainingTurns")),
    durationFormula: String(read("durationFormula") ?? "").trim(),
    consumePerTurn: checked("consumePerTurn")
  };
}

function buildModifierChangeRows(modifier) {
  const mode = CONST?.ACTIVE_EFFECT_MODES?.OVERRIDE ?? 5;
  const priority = 20;
  const changeKeys = new Set([
    "enabled",
    "applyToAllVentures",
    "facilityId",
    "profitDieStep",
    "profitDieOverride",
    "minProfitDie",
    "lossDieStep",
    "lossDieOverride",
    "maxLossDie",
    "successThresholdOverride",
    "profitRollBonus",
    "durationFormula",
    "consumePerTurn",
    "bastionDurationType"
  ]);
  const entries = Object.entries(modifier ?? {}).filter(([key, value]) => {
    if (!changeKeys.has(key)) return false;
    if (value === undefined || value === null) return false;
    if (typeof value === "string") return value.trim() !== "";
    return true;
  });
  return entries.map(([key, value]) => ({
    key: `flags.${MODULE_ID}.ventureModifier.${key}`,
    mode,
    value: String(value),
    priority
  }));
}

function buildVentureModifierData(input, facilityId = "") {
  const modifier = {
    enabled: true,
    consumePerTurn: Boolean(input.consumePerTurn)
  };
  if (input.applyToAllVentures) modifier.applyToAllVentures = true;
  else if (facilityId) modifier.facilityId = facilityId;
  if (input.profitDieStep) modifier.profitDieStep = input.profitDieStep;
  if (input.profitDieOverride) modifier.profitDieOverride = input.profitDieOverride;
  if (input.minProfitDie) modifier.minProfitDie = input.minProfitDie;
  if (input.lossDieStep) modifier.lossDieStep = input.lossDieStep;
  if (input.lossDieOverride) modifier.lossDieOverride = input.lossDieOverride;
  if (input.maxLossDie) modifier.maxLossDie = input.maxLossDie;
  if (input.successThresholdOverride) modifier.successThresholdOverride = input.successThresholdOverride;
  if (input.profitRollBonus) modifier.profitRollBonus = input.profitRollBonus;
  const durationMode = String(input.durationMode ?? "standard").trim().toLowerCase();
  if (durationMode === "nextbastionturn") {
    modifier.bastionDurationType = "nextBastionTurn";
    modifier.remainingTurns = 1;
    modifier.consumePerTurn = true;
  } else {
    if ((input.remainingTurns !== null) && (input.remainingTurns > 0)) modifier.remainingTurns = input.remainingTurns;
    if (input.durationFormula) modifier.durationFormula = input.durationFormula;
  }
  return modifier;
}

function hasMeaningfulVentureModifier(input) {
  return Boolean(
    input.profitDieStep
    || input.profitDieOverride
    || input.minProfitDie
    || input.lossDieStep
    || input.lossDieOverride
    || input.maxLossDie
    || input.successThresholdOverride
    || input.profitRollBonus
  );
}

async function promptModifierEffectConfig(initialName) {
  const title = game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderTitle");
  const content = buildModifierBuilderDialogContent(initialName);
  const confirmLabel = game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderCreate");

  if (foundry.applications?.api?.DialogV2?.prompt) {
    return foundry.applications.api.DialogV2.prompt({
      window: { title, resizable: true },
      content,
      rejectClose: false,
      ok: {
        label: confirmLabel,
        callback: (event, button) => {
          const form = resolveModifierBuilderForm(event, button);
          return readModifierBuilderDataFromForm(form);
        }
      }
    });
  }

  if (foundry.applications?.api?.Dialog?.prompt) {
    return foundry.applications.api.Dialog.prompt({
      window: { title, resizable: true },
      content,
      ok: {
        label: confirmLabel,
        callback: (event, button) => {
          const form = resolveModifierBuilderForm(event, button);
          return readModifierBuilderDataFromForm(form);
        }
      }
    });
  }

  return Dialog.prompt({
    title,
    content,
    options: {
      resizable: true,
      width: 640,
      height: "auto"
    },
    callback: html => readModifierBuilderDataFromLegacyHtml(html)
  });
}

function buildBoonLine(row) {
  const name = String(row.name ?? "").trim();
  if (!name) return null;

  const cost = Math.max(Number.parseInt(String(row.cost ?? "0"), 10) || 0, 0);
  const description = String(row.description ?? "").trim();
  const reward = normalizeRewardReferenceText(row.reward);
  const limit = normalizeLimitText(row.limit);
  const purchaseWhen = normalizePurchaseWhenText(row.purchaseWhen);
  const group = String(row.group ?? "").trim();
  const groupLimit = normalizeGroupLimitText(row.groupLimit);

  // Keep descriptions distinct from trailing numbers and purchase-window keywords.
  const parts = [name, String(cost), "text=" + encodeURIComponent(description)];
  if (reward) parts.push(reward);
  if (row.scope === "party") parts.push("scope=party");
  if (row.rewardImg) parts.push("img=" + row.rewardImg);
  if (limit) parts.push(limit);
  if (purchaseWhen !== "default") parts.push(purchaseWhen);
  if (group) parts.push(`group=${group}`);
  if (group && groupLimit) parts.push(`group-limit=${groupLimit}`);
  return parts.join(" | ");
}

function serializeBoonRows(root) {
  const rows = Array.from(root.querySelectorAll(".indy-boon-row"));
  const lines = rows
    .map(row => buildBoonLine({
      scope: row.dataset.scope,
      rewardImg: row.dataset.rewardImg,
      name: row.querySelector(".boon-name")?.value,
      cost: row.querySelector(".boon-cost")?.value,
      description: row.querySelector(".boon-description")?.value,
      reward: row.querySelector(".boon-reward")?.value,
      limit: row.querySelector(".boon-limit")?.value,
      purchaseWhen: row.querySelector(".boon-purchase-when")?.value,
      group: row.querySelector(".boon-group")?.value,
      groupLimit: row.querySelector(".boon-group-limit")?.value
    }))
    .filter(Boolean);
  return lines.join("\n");
}

function createBoonRowElement(doc, values = {}) {
  const row = doc.createElement("div");
  row.classList.add("indy-boon-row");
  row.dataset.scope = values.scope ?? "single";
  row.dataset.rewardImg = values.rewardImg ?? "";
  row.dataset.boonId = String(values.rowId ?? foundry.utils.randomID());

  const makeInput = ({ cls, type = "text", placeholder, value = "", min = null, step = null }) => {
    const input = doc.createElement("input");
    input.type = type;
    input.classList.add(cls);
    input.placeholder = placeholder;
    input.value = value;
    if (min !== null) input.min = String(min);
    if (step !== null) input.step = String(step);
    return input;
  };

  row.append(makeInput({
    cls: "boon-name",
    placeholder: game.i18n.localize("INDYVENTURES.BoonEditor.Name"),
    value: values.name ?? ""
  }));
  row.append(makeInput({
    cls: "boon-cost",
    type: "number",
    placeholder: game.i18n.localize("INDYVENTURES.BoonEditor.Cost"),
    value: values.cost ?? 0,
    min: 0,
    step: 1
  }));
  row.append(makeInput({
    cls: "boon-description",
    placeholder: game.i18n.localize("INDYVENTURES.BoonEditor.Description"),
    value: values.description ?? ""
  }));
  const rewardCell = doc.createElement("div");
  rewardCell.classList.add("boon-reward-cell");
  rewardCell.append(makeInput({
    cls: "boon-reward",
    placeholder: game.i18n.localize("INDYVENTURES.BoonEditor.RewardPlaceholder"),
    value: values.reward ?? ""
  }));
  const buildReward = doc.createElement("button");
  buildReward.type = "button";
  buildReward.dataset.action = "buildBoonModifierReward";
  buildReward.classList.add("boon-build-effect", "icon", "fa-solid", "fa-wand-magic-sparkles");
  buildReward.ariaLabel = game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderOpen");
  rewardCell.append(buildReward);
  row.append(rewardCell);
  row.append(makeInput({
    cls: "boon-limit",
    placeholder: game.i18n.localize("INDYVENTURES.BoonEditor.LimitPlaceholder"),
    value: values.limit ?? ""
  }));

  const purchaseWhenSelect = doc.createElement("select");
  purchaseWhenSelect.classList.add("boon-purchase-when");
  const selectedValue = normalizePurchaseWhenText(values.purchaseWhen);
  for (const option of getBoonPurchaseWhenOptions()) {
    const element = doc.createElement("option");
    element.value = option.value;
    element.textContent = option.label;
    element.selected = option.value === selectedValue;
    purchaseWhenSelect.append(element);
  }
  row.append(purchaseWhenSelect);

  const groupInput = makeInput({
    cls: "boon-group",
    value: values.group ?? ""
  });
  groupInput.type = "hidden";
  row.append(groupInput);

  const groupLimitInput = makeInput({
    cls: "boon-group-limit",
    value: values.groupLimit ?? ""
  });
  groupLimitInput.type = "hidden";
  row.append(groupLimitInput);

  const remove = doc.createElement("button");
  remove.type = "button";
  remove.dataset.action = "removeBoonRow";
  remove.classList.add("boon-remove", "icon", "fa-solid", "fa-trash");
  remove.ariaLabel = game.i18n.localize("INDYVENTURES.BoonEditor.Remove");
  row.append(remove);

  return row;
}

function getBoonRows(root) {
  return Array.from(root.querySelectorAll(".indy-boon-row"));
}

function ensureBoonRowIds(root) {
  for (const row of getBoonRows(root)) {
    if (!row.dataset.boonId) row.dataset.boonId = foundry.utils.randomID();
  }
}

function normalizeGroupName(value) {
  return String(value ?? "").trim();
}

function createBoonGroupState(root) {
  ensureBoonRowIds(root);
  const state = { groups: [], nextId: 1 };
  const byName = new Map();

  for (const row of getBoonRows(root)) {
    const groupInput = row.querySelector(".boon-group");
    const groupLimitInput = row.querySelector(".boon-group-limit");
    const groupName = normalizeGroupName(groupInput?.value);
    const groupLimit = normalizeGroupLimitText(groupLimitInput?.value);
    if (!groupName) {
      row.dataset.groupId = "";
      if (groupInput) groupInput.value = "";
      if (groupLimitInput) groupLimitInput.value = "";
      continue;
    }

    const key = groupName.toLowerCase();
    let group = byName.get(key);
    if (!group) {
      group = { id: `group-${state.nextId++}`, name: groupName, limit: groupLimit };
      byName.set(key, group);
      state.groups.push(group);
    } else if (!group.limit && groupLimit) {
      group.limit = groupLimit;
    }
    row.dataset.groupId = group.id;
  }

  return state;
}

function getBoonGroupState(root) {
  if (!root._indyBoonGroups) {
    root._indyBoonGroups = createBoonGroupState(root);
  }
  return root._indyBoonGroups;
}

function getGroupById(state, groupId) {
  return state.groups.find(group => group.id === groupId) ?? null;
}

function syncRowGroupFields(root) {
  const state = getBoonGroupState(root);
  const groupsById = new Map(state.groups.map(group => [group.id, group]));
  for (const row of getBoonRows(root)) {
    const groupInput = row.querySelector(".boon-group");
    const groupLimitInput = row.querySelector(".boon-group-limit");
    const groupId = String(row.dataset.groupId ?? "");
    const group = groupsById.get(groupId);
    if (!group) {
      row.dataset.groupId = "";
      if (groupInput) groupInput.value = "";
      if (groupLimitInput) groupLimitInput.value = "";
      continue;
    }
    if (groupInput) groupInput.value = group.name;
    if (groupLimitInput) groupLimitInput.value = normalizeGroupLimitText(group.limit);
  }
}

function getBoonRowName(row) {
  return String(row.querySelector(".boon-name")?.value ?? "").trim()
    || game.i18n.localize("INDYVENTURES.BoonEditor.UnnamedBoon");
}

function createBoonChip(doc, row) {
  const chip = doc.createElement("button");
  chip.type = "button";
  chip.classList.add("indy-boon-chip");
  chip.draggable = true;
  chip.dataset.boonId = String(row.dataset.boonId ?? "");
  chip.textContent = getBoonRowName(row);
  return chip;
}

function createGroupCard(doc, group, memberRows, isUngrouped = false) {
  const card = doc.createElement("article");
  card.classList.add("indy-boon-group-card");

  const header = doc.createElement("div");
  header.classList.add("indy-boon-group-card-header");
  if (isUngrouped) {
    const title = doc.createElement("strong");
    title.textContent = game.i18n.localize("INDYVENTURES.BoonEditor.UngroupedTitle");
    header.append(title);
  } else {
    const nameInput = doc.createElement("input");
    nameInput.type = "text";
    nameInput.classList.add("indy-boon-group-name");
    nameInput.dataset.groupId = group.id;
    nameInput.value = group.name;
    nameInput.placeholder = game.i18n.localize("INDYVENTURES.BoonEditor.GroupPlaceholder");
    header.append(nameInput);

    const limitInput = doc.createElement("input");
    limitInput.type = "text";
    limitInput.classList.add("indy-boon-group-limit");
    limitInput.dataset.groupId = group.id;
    limitInput.value = normalizeGroupLimitText(group.limit);
    limitInput.placeholder = game.i18n.localize("INDYVENTURES.BoonEditor.GroupLimitPlaceholder");
    header.append(limitInput);

    const removeButton = doc.createElement("button");
    removeButton.type = "button";
    removeButton.dataset.action = "removeBoonGroup";
    removeButton.dataset.groupId = group.id;
    removeButton.classList.add("icon", "fa-solid", "fa-trash");
    removeButton.ariaLabel = game.i18n.localize("INDYVENTURES.BoonEditor.Remove");
    header.append(removeButton);
  }
  card.append(header);

  const dropZone = doc.createElement("div");
  dropZone.classList.add("indy-boon-group-drop");
  dropZone.dataset.groupId = isUngrouped ? "" : group.id;
  if (memberRows.length) {
    for (const row of memberRows) dropZone.append(createBoonChip(doc, row));
  } else {
    const empty = doc.createElement("span");
    empty.classList.add("indy-boon-group-empty");
    empty.textContent = game.i18n.localize("INDYVENTURES.BoonEditor.NoBoonsInGroup");
    dropZone.append(empty);
  }
  card.append(dropZone);
  return card;
}

function renderBoonGroupCards(root) {
  const container = root.querySelector("[data-boon-groups]");
  if (!container) return;
  const doc = container.ownerDocument;
  const details = root.querySelector("[data-boon-groups-details]");
  const countLabel = root.querySelector("[data-boon-groups-count]");
  const state = getBoonGroupState(root);
  syncRowGroupFields(root);

  const rows = getBoonRows(root);
  const groupedRows = new Map(state.groups.map(group => [group.id, []]));
  const ungroupedRows = [];
  for (const row of rows) {
    const groupId = String(row.dataset.groupId ?? "");
    if (groupedRows.has(groupId)) groupedRows.get(groupId).push(row);
    else ungroupedRows.push(row);
  }

  container.innerHTML = "";
  container.append(createGroupCard(doc, null, ungroupedRows, true));
  for (const group of state.groups) {
    container.append(createGroupCard(doc, group, groupedRows.get(group.id) ?? []));
  }

  if (countLabel) {
    countLabel.textContent = game.i18n.format("INDYVENTURES.BoonEditor.GroupCount", { count: state.groups.length });
  }
  if (details) {
    if (state.groups.length === 0) {
      details.open = false;
    } else if (details.dataset.indyGroupsInitialized !== "true") {
      details.open = true;
    }
    details.dataset.indyGroupsInitialized = "true";
  }
}

function addBoonGroup(root) {
  const state = getBoonGroupState(root);
  const number = state.groups.length + 1;
  state.groups.push({
    id: `group-${state.nextId++}`,
    name: game.i18n.format("INDYVENTURES.BoonEditor.GroupDefaultName", { number }),
    limit: ""
  });
  const details = root.querySelector("[data-boon-groups-details]");
  if (details) {
    details.open = true;
    details.dataset.indyGroupsInitialized = "true";
  }
  renderBoonGroupCards(root);
}

function removeBoonGroup(root, groupId) {
  const state = getBoonGroupState(root);
  state.groups = state.groups.filter(group => group.id !== groupId);
  for (const row of getBoonRows(root)) {
    if (String(row.dataset.groupId ?? "") === groupId) row.dataset.groupId = "";
  }
  renderBoonGroupCards(root);
}

function assignBoonToGroup(root, boonId, groupId) {
  const state = getBoonGroupState(root);
  const row = getBoonRows(root).find(entry => String(entry.dataset.boonId ?? "") === boonId);
  if (!row) return;
  if (!groupId || !getGroupById(state, groupId)) row.dataset.groupId = "";
  else row.dataset.groupId = groupId;
  renderBoonGroupCards(root);
}

function updateBoonGroupName(root, groupId, value) {
  const state = getBoonGroupState(root);
  const group = getGroupById(state, groupId);
  if (!group) return;
  const nextName = normalizeGroupName(value);
  if (!nextName) return renderBoonGroupCards(root);

  const duplicate = state.groups.find(entry => (entry.id !== groupId) && (entry.name.toLowerCase() === nextName.toLowerCase()));
  if (duplicate) {
    for (const row of getBoonRows(root)) {
      if (String(row.dataset.groupId ?? "") === groupId) row.dataset.groupId = duplicate.id;
    }
    state.groups = state.groups.filter(entry => entry.id !== groupId);
    return renderBoonGroupCards(root);
  }

  group.name = nextName;
  renderBoonGroupCards(root);
}

function updateBoonGroupLimit(root, groupId, value) {
  const group = getGroupById(getBoonGroupState(root), groupId);
  if (!group) return;
  group.limit = normalizeGroupLimitText(value);
  renderBoonGroupCards(root);
}

function bindBoonEditorDialog(root) {
  if (!root) return;

  getBoonGroupState(root);
  renderBoonGroupCards(root);
  if (root.dataset.indyVentureBoonDialogBound === "true") return;
  root.dataset.indyVentureBoonDialogBound = "true";

  root.addEventListener("dragover", event => {
    const rewardInput = event.target.closest(".boon-reward");
    if (!rewardInput) return;
    const data = TextEditor.getDragEventData(event);
    if (!["Item", "ActiveEffect"].includes(data?.type)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });

  root.addEventListener("drop", event => {
    const rewardInput = event.target.closest(".boon-reward");
    if (rewardInput) {
      const data = TextEditor.getDragEventData(event);
      if (!["Item", "ActiveEffect"].includes(data?.type)) return;
      event.preventDefault();
      const uuidLink = buildUuidLink(data);
      if (!uuidLink) {
        ui.notifications.warn("INDYVENTURES.Errors.BoonDropMissingUuid", { localize: true });
        return;
      }
      rewardInput.value = uuidLink;
      rewardInput.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }

    const groupDrop = event.target.closest(".indy-boon-group-drop");
    if (!groupDrop) return;
    const boonId = String(event.dataTransfer?.getData("text/plain") ?? "");
    if (!boonId) return;
    event.preventDefault();
    groupDrop.classList.remove("is-over");
    assignBoonToGroup(root, boonId, String(groupDrop.dataset.groupId ?? ""));
  });

  root.addEventListener("dragstart", event => {
    const chip = event.target.closest(".indy-boon-chip");
    if (!chip) return;
    const boonId = String(chip.dataset.boonId ?? "");
    if (!boonId) return;
    event.dataTransfer?.setData("text/plain", boonId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  });

  root.addEventListener("dragover", event => {
    const groupDrop = event.target.closest(".indy-boon-group-drop");
    if (!groupDrop) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    groupDrop.classList.add("is-over");
  });

  root.addEventListener("dragleave", event => {
    const groupDrop = event.target.closest(".indy-boon-group-drop");
    if (!groupDrop) return;
    const related = event.relatedTarget;
    if (related instanceof HTMLElement && groupDrop.contains(related)) return;
    groupDrop.classList.remove("is-over");
  });

  root.addEventListener("change", event => {
    const groupName = event.target.closest(".indy-boon-group-name");
    if (groupName) {
      updateBoonGroupName(root, String(groupName.dataset.groupId ?? ""), groupName.value);
      return;
    }

    const groupLimit = event.target.closest(".indy-boon-group-limit");
    if (groupLimit) {
      updateBoonGroupLimit(root, String(groupLimit.dataset.groupId ?? ""), groupLimit.value);
      return;
    }

    if (event.target.closest(".boon-name")) {
      renderBoonGroupCards(root);
    }
  });
}

class BoonEditorApplication extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    actions: {
      addBoonRow: BoonEditorApplication.#onAddRow,
      addBoonGroup: BoonEditorApplication.#onAddGroup,
      buildBoonModifierReward: BoonEditorApplication.#onBuildModifierReward,
      removeBoonGroup: BoonEditorApplication.#onRemoveGroup,
      removeBoonRow: BoonEditorApplication.#onRemoveRow,
      saveBoonEditor: BoonEditorApplication.#onSave,
      cancelBoonEditor: BoonEditorApplication.#onCancel
    },
    classes: ["dnd5e2", "indy-ventures", "indy-boon-editor-app"],
    position: {
      width: 1120
    },
    tag: "section",
    window: {
      title: "INDYVENTURES.BoonEditor.Title",
      resizable: true
    }
  };

  static PARTS = {
    content: {
      template: TEMPLATE_PATHS.boonEditor
    }
  };

  #textarea;
  #rows;
  #facility;
  #saved = false;

  constructor({ textarea, rows, facility }) {
    super();
    this.#textarea = textarea;
    this.#rows = rows;
    this.#facility = facility;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      boons: this.#rows,
      purchaseWhenOptions: getBoonPurchaseWhenOptions()
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    bindBoonEditorDialog(this.element);
  }

  static #onAddRow(event, target) {
    const root = this.element;
    const rows = root?.querySelector?.("[data-boon-rows]");
    if (!rows) return;
    rows.append(createBoonRowElement(root.ownerDocument));
    renderBoonGroupCards(root);
  }

  static #onAddGroup(event, target) {
    const root = this.element;
    if (!root) return;
    addBoonGroup(root);
  }

  static async #onBuildModifierReward(event, target) {
    const row = target.closest(".indy-boon-row");
    const rewardInput = row?.querySelector?.(".boon-reward");
    if (!row || !rewardInput) return;

    const facility = this.#facility ?? null;
    if (!facility?.createEmbeddedDocuments) {
      ui.notifications.warn("INDYVENTURES.Errors.BoonModifierNoFacility", { localize: true });
      return;
    }

    const boonName = String(row.querySelector(".boon-name")?.value ?? "").trim();
    const initialName = boonName || game.i18n.localize("INDYVENTURES.BoonEditor.ModifierBuilderDefaultName");
    const input = await promptModifierEffectConfig(initialName);
    if (!input) {
      moduleLog("Boon modifier builder: no input returned from dialog", {
        facility: facility.name,
        boonName: boonName || null
      });
      return;
    }

    if (!hasMeaningfulVentureModifier(input)) {
      ui.notifications.warn("INDYVENTURES.Errors.BoonModifierNoChanges", { localize: true });
      return;
    }

    const effectData = {
      name: String(input.name ?? "").trim() || initialName,
      img: "icons/magic/symbols/rune-sigil-green-purple.webp",
      origin: facility.uuid,
      disabled: true,
      transfer: false,
      changes: [],
      flags: {
        [MODULE_ID]: {
          ventureModifier: buildVentureModifierData(input, facility.id),
          ventureModifierTemplate: true
        }
      }
    };
    effectData.changes = buildModifierChangeRows(effectData.flags[MODULE_ID].ventureModifier);

    try {
      moduleLog("Boon modifier builder: creating reward effect", {
        facility: facility.name,
        boonName: boonName || null,
        modifier: effectData.flags?.[MODULE_ID]?.ventureModifier ?? null
      });
      const created = await facility.createEmbeddedDocuments("ActiveEffect", [effectData]);
      const effect = created?.[0];
      if (!effect?.uuid) {
        ui.notifications.error("INDYVENTURES.Errors.BoonModifierCreateFailed", { localize: true });
        return;
      }

      const effectName = String(effect.name ?? "").trim() || effect.uuid;
      rewardInput.value = `@UUID[${effect.uuid}]{${effectName.replace(/[{}]/g, "").trim()}}`;
      rewardInput.dispatchEvent(new Event("input", { bubbles: true }));
      moduleLog("Boon modifier builder: reward effect created", {
        facility: facility.name,
        effectId: effect.id,
        effectUuid: effect.uuid,
        modifier: effect.getFlag(MODULE_ID, "ventureModifier") ?? null
      });
      ui.notifications.info(game.i18n.format("INDYVENTURES.Notifications.BoonModifierLinked", {
        effect: effect.name
      }));
    } catch (error) {
      console.error(`${MODULE_ID} | Failed to create modifier reward effect`, error);
      ui.notifications.error("INDYVENTURES.Errors.BoonModifierCreateFailed", { localize: true });
    }
  }

  static #onRemoveRow(event, target) {
    const root = this.element;
    const rows = root?.querySelector?.("[data-boon-rows]");
    const row = target.closest(".indy-boon-row");
    if (!rows || !row) return;
    if (rows.querySelectorAll(".indy-boon-row").length <= 1) {
      for (const input of row.querySelectorAll("input")) input.value = "";
      const select = row.querySelector(".boon-purchase-when");
      if (select) select.value = "default";
      row.dataset.groupId = "";
      renderBoonGroupCards(root);
      return;
    }
    row.remove();
    renderBoonGroupCards(root);
  }

  static #onRemoveGroup(event, target) {
    const root = this.element;
    if (!root) return;
    const groupId = String(target?.dataset?.groupId ?? "").trim();
    if (!groupId) return;
    removeBoonGroup(root, groupId);
  }

  static async #onSave(event, target) {
    const value = serializeBoonRows(this.element);
    this.#textarea.value = value;
    this.#textarea.dispatchEvent(new Event("input", { bubbles: true }));
    this.#textarea.dispatchEvent(new Event("change", { bubbles: true }));
    if (this.#facility?.documentName === "Item") {
      try {
        await this.#facility.update({
          [`flags.${MODULE_ID}.config.boonsText`]: value
        });
        moduleLog("Boon editor: persisted boonsText to facility", {
          facility: this.#facility.name,
          boonsTextLength: value.length
        });
      } catch (error) {
        console.error(`${MODULE_ID} | Failed to persist boon editor changes`, error);
        ui.notifications.error("INDYVENTURES.Errors.BoonSaveFailed", { localize: true });
        return;
      }
    }
    this.#textarea.focus();
    this.#saved = true;
    return this.close();
  }

  static #onCancel(event, target) {
    return this.close();
  }

  _onClose(options = {}) {
    super._onClose(options);
    if (!this.#saved) this.#textarea.focus();
  }
}

async function openBoonEditor(textarea, facility = null) {
  const parsed = parseBoonsText(textarea.value ?? "").map(boon => {
    const limitValue = boon.perTurnLimit;
    const groupLimitValue = boon.groupPerTurnLimit;
    const rewardUuid = String(boon.rewardUuid ?? "").trim();
    const rewardLabel = String(boon.rewardLabel ?? "").trim();
    let reward = rewardUuid;
    if (rewardUuid) {
      const resolved = resolveRewardDocumentSync(rewardUuid);
      const label = (rewardLabel && (rewardLabel !== rewardUuid))
        ? rewardLabel
        : (resolved?.name ?? "");
      reward = buildRewardReference(rewardUuid, label);
    }
    return {
      name: boon.name ?? "",
      cost: boon.cost ?? 0,
      description: boon.description ?? "",
      scope: boon.scope,
      rewardImg: boon.rewardImg,
      reward,
      perTurnLimitDisplay: limitValue === null ? "unlimited" : ((limitValue ?? 1) === 1 ? "" : String(limitValue)),
      purchaseWhen: normalizePurchaseWhenText(boon.purchaseWhen),
      group: String(boon.group ?? "").trim(),
      groupLimit: groupLimitValue === null ? "" : String(groupLimitValue)
    };
  });
  if (!parsed.length) {
    parsed.push({
      name: "",
      cost: 0,
      description: "",
      reward: "",
      perTurnLimitDisplay: "",
      purchaseWhen: "default",
      group: "",
      groupLimit: ""
    });
  }
  const app = new BoonEditorApplication({ textarea, rows: parsed, facility });
  app.render({ force: true });
}

function bindBoonDropTarget(sheet, html) {
  if (sheet?.document?.documentName !== "Item" || sheet.document.type !== "facility") return;

  const root = resolveHtmlRoot(sheet, html);
  const textarea = root?.querySelector?.(BOON_TEXTAREA_SELECTOR);
  if (!textarea || (textarea.dataset.indyVentureDropBound === "true")) return;

  textarea.dataset.indyVentureDropBound = "true";
  textarea.addEventListener("dragover", event => {
    const data = TextEditor.getDragEventData(event);
    if (!["Item", "ActiveEffect"].includes(data?.type)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });

  textarea.addEventListener("drop", event => {
    const data = TextEditor.getDragEventData(event);
    if (!["Item", "ActiveEffect"].includes(data?.type)) return;

    event.preventDefault();
    event.stopPropagation();

    const uuidLink = buildUuidLink(data);
    if (!uuidLink) {
      ui.notifications.warn("INDYVENTURES.Errors.BoonDropMissingUuid", { localize: true });
      return;
    }

    insertAtCursor(textarea, uuidLink);
    ui.notifications.info("INDYVENTURES.Notifications.BoonRewardUuidInserted", { localize: true });
  });
}

function bindBoonEditorButton(sheet, html) {
  if (sheet?.document?.documentName !== "Item" || sheet.document.type !== "facility") return;

  const root = resolveHtmlRoot(sheet, html);
  const textarea = root?.querySelector?.(BOON_TEXTAREA_SELECTOR);
  const button = root?.querySelector?.('[data-action="openBoonEditor"]');
  if (!textarea || !button || (button.dataset.indyVentureEditorBound === "true")) return;

  button.dataset.indyVentureEditorBound = "true";
  button.addEventListener("click", event => {
    event.preventDefault();
    openBoonEditor(textarea, sheet.document);
  });
}

function bindBoonTableLinks(sheet, html) {
  if (sheet?.document?.documentName !== "Item" || sheet.document.type !== "facility") return;

  const root = resolveHtmlRoot(sheet, html);
  const links = root?.querySelectorAll?.(".indy-ventures-sheet [data-uuid]");
  if (!links?.length) return;

  for (const link of links) {
    if (link.dataset.indyVentureLinkBound === "true") continue;
    link.dataset.indyVentureLinkBound = "true";
    link.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      const uuid = String(link.dataset.uuid ?? "").trim();
      if (!uuid) return;
      const doc = await fromUuid(uuid);
      if (!doc?.sheet) return;
      doc.sheet.render(true);
    });
  }
}

function bindFacilityEditorControls(sheet, html) {
  bindBoonDropTarget(sheet, html);
  bindBoonEditorButton(sheet, html);
  bindBoonTableLinks(sheet, html);
}

function hasPropertyOrNested(change, path) {
  if (foundry.utils.hasProperty(change, path)) return true;
  const prefix = `${path}.`;
  return Object.keys(foundry.utils.flattenObject(change ?? {})).some(key => key.startsWith(prefix));
}

function getChangedOrCurrent(item, change, path) {
  if (foundry.utils.hasProperty(change, path)) return foundry.utils.getProperty(change, path);
  return foundry.utils.getProperty(item, path);
}

function getNextFacilityBucket(item, change = {}) {
  const type = getChangedOrCurrent(item, change, "system.type.value");
  const free = Boolean(getChangedOrCurrent(item, change, "system.free"));
  const enabledPath = `flags.${MODULE_ID}.config.enabled`;
  const venture = hasPropertyOrNested(change, `flags.${MODULE_ID}.config`)
    ? foundry.utils.getProperty(change, enabledPath) === true
    : isIndyVentureFacility(item);

  if ((type !== "special") || free) return null;
  const failed = getChangedOrCurrent(item, change, `flags.${MODULE_ID}.state.failed`);
  return venture || failed ? "venture" : "normal";
}

function getFacilityDataBucket(data) {
  const type = foundry.utils.getProperty(data, "system.type.value");
  const free = Boolean(foundry.utils.getProperty(data, "system.free"));
  if ((type !== "special") || free) return null;
  return isIndyVentureFacility(data) ? "venture" : "normal";
}

function notifySpecialFacilityLimit(status) {
  if (!status?.enabled || status.allowed) return;
  const typeKey = status.bucket === "venture"
    ? "INDYVENTURES.SharedBastion.SpecialSlotsVenture"
    : "INDYVENTURES.SharedBastion.SpecialSlotsNormal";
  ui.notifications.warn(game.i18n.format("INDYVENTURES.SharedBastion.SpecialSlotsFull", {
    value: status.value,
    max: status.max,
    type: game.i18n.localize(typeKey)
  }));
}

function canAddSharedSpecialFacility(actor, bucket, { excludeId = "" } = {}) {
  if (!bucket || !isSharedBastionActor(actor)) return true;
  const status = getSharedBastionSpecialFacilityLimitStatus(actor, {
    venture: bucket === "venture",
    excludeId
  });
  if (status.allowed) return true;
  notifySpecialFacilityLimit(status);
  return false;
}

function enforceSharedFacilityCreateLimit(item, data = {}) {
  const actor = item?.actor ?? item?.parent ?? null;
  if (!isSharedBastionActor(actor)) return true;
  const bucket = getFacilityDataBucket(data);
  return canAddSharedSpecialFacility(actor, bucket);
}

function enforceSharedFacilityUpdateLimit(item, change = {}) {
  const actor = item?.actor ?? item?.parent ?? null;
  if (!isSharedBastionActor(actor)) return true;

  const currentBucket = getNextFacilityBucket(item, {});
  const nextBucket = getNextFacilityBucket(item, change);
  if (currentBucket === nextBucket) return true;
  return canAddSharedSpecialFacility(actor, nextBucket, { excludeId: item.id });
}

function splitSharedBastionFacilityContext(sheet, context) {
  const actor = sheet?.document;
  if (!isSharedBastionActor(actor)) {
    bastionContextBySheet.delete(sheet);
    return;
  }

  const limits = getSharedBastionFacilitySlotLimits(actor);
  if (!limits.enabled || !context.facilities?.special) {
    bastionContextBySheet.delete(sheet);
    return;
  }

  const ventures = [];
  for (const entry of context.facilities.special.chosen ?? []) {
    const facility = actor.items?.get?.(entry.id);
    if (isIndyVentureFacility(facility)) ventures.push(entry);
  }

  const ventureValue = ventures.filter(entry => !entry.free).length;

  bastionContextBySheet.set(sheet, {
    value: ventureValue,
    max: limits.ventureSpecial,
    available: Array.fromRange(Math.max(0, limits.ventureSpecial - ventureValue)).map(() => ({
      label: "INDYVENTURES.SharedBastion.IndyVentureAvailableSlot"
    }))
  });
}

function createSpecialFacilityEmptySlot(doc, { venture = false } = {}) {
  const empty = doc.createElement("li");
  empty.classList.add("facility", "empty", "roboto-upper");
  if (venture) {
    empty.dataset.action = "findItem";
    empty.dataset.itemType = "facility";
    empty.dataset.facilityType = "special";
    empty.dataset.indyVentureSlot = "1";
    empty.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureAvailableHint");
    empty.textContent = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureAvailableSlot");
  } else {
    empty.dataset.action = "findItem";
    empty.dataset.itemType = "facility";
    empty.dataset.facilityType = "special";
    empty.textContent = game.i18n.localize("DND5E.FACILITY.AvailableFacility.special.free");
  }
  return empty;
}

function createTidySpecialFacilityEmptySlot(doc, { venture = false } = {}) {
  const empty = doc.createElement("li");
  empty.classList.add("facility", "empty");
  empty.dataset.action = "findItem";
  empty.dataset.itemType = "facility";
  empty.dataset.facilityType = "special";
  if (venture) {
    empty.dataset.indyVentureSlot = "1";
    empty.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureAvailableHint");
  }

  const button = doc.createElement("a");
  button.classList.add("button", "button-tertiary", "highlight-on-hover");
  button.setAttribute("role", "button");
  button.setAttribute("tabindex", "0");
  button.dataset.action = "findItem";
  button.dataset.itemType = "facility";
  button.dataset.facilityType = "special";
  if (venture) {
    button.dataset.indyVentureSlot = "1";
    button.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureAvailableHint");
  }

  const icon = doc.createElement("i");
  icon.classList.add("fas", venture ? "fa-coins" : "fa-building-columns");
  button.append(icon, ` ${game.i18n.localize(venture
    ? "INDYVENTURES.SharedBastion.IndyVentureAvailableSlot"
    : "DND5E.FACILITY.AvailableFacility.special.free")}`);
  empty.append(button);
  return empty;
}

function createVentureFacilitiesSection(doc, { chosen = [], value = 0, max = 0, available = 0 } = {}) {
  const section = doc.createElement("section");
  section.classList.add("facilities", "indy-venture-facilities");

  const heading = doc.createElement("h3");
  heading.classList.add("icon");
  const icon = doc.createElement("i");
  icon.classList.add("fas", "fa-coins");
  icon.setAttribute("inert", "");
  const label = doc.createElement("span");
  label.classList.add("roboto-upper");
  label.textContent = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureFacilities");
  const counter = doc.createElement("span");
  counter.classList.add("counter");
  counter.textContent = `${value} / ${max}`;
  heading.append(icon, label, counter);

  const list = doc.createElement("ul");
  list.classList.add("unlist");
  for (const entry of chosen) list.append(entry);
  for (let i = 0; i < available; i += 1) list.append(createSpecialFacilityEmptySlot(doc, { venture: true }));

  section.append(heading, list);
  return section;
}

function createTidyVentureFacilitiesSection(doc, { chosen = [], value = 0, max = 0, available = 0 } = {}) {
  const section = doc.createElement("section");
  section.classList.add("facilities", "indy-venture-facilities", "indy-venture-facilities-tidy");

  const header = doc.createElement("div");
  header.classList.add("bastion-header");

  const heading = doc.createElement("h3");
  heading.classList.add("font-title-small");
  const icon = doc.createElement("i");
  icon.classList.add("fas", "fa-coins");
  const title = doc.createElement("span");
  title.classList.add("indy-venture-facilities-title");
  title.textContent = game.i18n.localize("INDYVENTURES.SharedBastion.IndyVentureFacilities");
  const counter = doc.createElement("span");
  counter.classList.add("counter");
  counter.innerHTML = `<span>${value}</span> <span class="divider color-text-gold font-default-medium">/</span> <span class="max color-text-default font-label-medium">${max}</span>`;
  heading.append(icon, " ", title, " ", counter);
  header.append(heading);
  const underline = doc.createElement("tidy-gold-header-underline");
  header.append(underline);

  const list = doc.createElement("ul");
  list.classList.add("facility-list", "unlist");
  for (const entry of chosen) list.append(entry);
  for (let i = 0; i < available; i += 1) list.append(createTidySpecialFacilityEmptySlot(doc, { venture: true }));

  section.append(header, list);
  return section;
}

function setFacilityCounter(section, value, max) {
  const counter = section?.querySelector?.("h3 .counter");
  if (!counter) return;
  const valueNode = counter.querySelector(".value") ?? counter.querySelector("span:first-child");
  const maxNode = counter.querySelector(".max") ?? counter.querySelector("span:last-child");
  if (valueNode && maxNode) {
    valueNode.textContent = String(value);
    maxNode.textContent = String(max);
    return;
  }
  counter.textContent = `${value} / ${max}`;
}

function isTidySheetRoot(root) {
  return Boolean(root?.classList?.contains(TIDY_MODULE_ID)
    || root?.closest?.(`.${TIDY_MODULE_ID}`)
    || root?.querySelector?.("[data-tidy-sheet-part], tidy-gold-header-underline"));
}

function renderSharedBastionFacilityBuckets(sheet, html) {
  const actor = sheet?.document ?? sheet?.actor;
  if (!isSharedBastionActor(actor)) return;
  const limits = getSharedBastionFacilitySlotLimits(actor);
  if (!limits.enabled) return;

  const root = resolveHtmlRoot(sheet, html);
  if (!root) return;
  const special = root.querySelector(".facilities.special");
  if (!special) return;
  const specialList = special.querySelector("ul");
  if (!specialList) return;
  const tidy = isTidySheetRoot(root);

  const previousVentureSection = root.querySelector(".indy-venture-facilities");
  if (previousVentureSection) {
    for (const moved of previousVentureSection.querySelectorAll("li.facility[data-facility-id]")) {
      specialList.append(moved);
    }
    previousVentureSection.remove();
  }

  const normalElements = [];
  const ventureElements = [];
  for (const element of specialList.querySelectorAll("li.facility[data-facility-id]")) {
    const facility = actor.items?.get?.(element.dataset.facilityId);
    if (isIndyVentureFacility(facility)) ventureElements.push(element);
    else normalElements.push(element);
  }

  const emptySelector = tidy
    ? "li.facility.empty, div.facility.empty"
    : "li.facility.empty[data-facility-type='special']";
  for (const empty of specialList.querySelectorAll(emptySelector)) {
    empty.remove();
  }
  for (const element of ventureElements) element.remove();

  const normalValue = normalElements.filter(element => {
    const facility = actor.items?.get?.(element.dataset.facilityId);
    return !facility?.system?.free;
  }).length;
  const ventureValue = ventureElements.filter(element => {
    const facility = actor.items?.get?.(element.dataset.facilityId);
    return !facility?.system?.free;
  }).length;
  const preparedVentureContext = bastionContextBySheet.get(sheet);
  const effectiveVentureValue = Math.max(ventureValue, Number(preparedVentureContext?.value ?? 0));

  const normalAvailable = Math.max(0, limits.normalSpecial - normalValue);
  const ventureAvailable = Math.max(0, limits.ventureSpecial - effectiveVentureValue);
  for (let i = 0; i < normalAvailable; i += 1) {
    specialList.append(tidy
      ? createTidySpecialFacilityEmptySlot(root.ownerDocument)
      : createSpecialFacilityEmptySlot(root.ownerDocument));
  }

  setFacilityCounter(special, normalValue, limits.normalSpecial);

  if (limits.ventureSpecial <= 0 && effectiveVentureValue <= 0) return;

  const sectionFactory = tidy ? createTidyVentureFacilitiesSection : createVentureFacilitiesSection;
  const section = sectionFactory(root.ownerDocument, {
    chosen: ventureElements,
    value: effectiveVentureValue,
    max: limits.ventureSpecial,
    available: ventureAvailable
  });
  special.after(section);
}

function handleTidyAddFacilityClicked(event, actor, type) {
  if (type !== "special") return true;
  const target = event?.target?.closest?.("[data-indy-venture-slot]");
  if (!target) return true;
  if (!isSharedBastionActor(actor)) return true;
  event.preventDefault();
  event.stopPropagation();
  openVentureFacilityBrowser(actor, event);
  return false;
}

async function openVentureFacilityBrowser(actor, event) {
  if (!actor) return;
  if (!canAddSharedSpecialFacility(actor, "venture")) return;

  const filters = {
    locked: {
      types: new Set(["facility"]),
      additional: {
        type: {
          special: 1,
          basic: -1
        },
        level: { max: isSharedBastionActor(actor) ? getSharedBastionLevel(actor) : (actor.system?.details?.level ?? 0) }
      }
    }
  };
  const detachOptions = actor.sheet?._detachOptions?.() ?? {};
  const result = await dnd5e.applications.CompendiumBrowser.selectOne({ filters }, detachOptions);
  if (!result) return;
  const sourceUuid = typeof result === "string" ? result : result.uuid;
  const source = result?.documentName ? result : await fromUuid(sourceUuid);
  if (!source) return;
  const itemData = game.items?.fromCompendium
    ? game.items.fromCompendium(source, { keepId: true })
    : source.toObject();
  delete itemData._id;
  foundry.utils.setProperty(itemData, `flags.${MODULE_ID}.config.enabled`, true);
  if (actor.sheet?._onDropItemCreate) {
    return actor.sheet._onDropItemCreate(itemData, event, "copy");
  }
  return actor.createEmbeddedDocuments("Item", [itemData], {
    renderSheet: true,
    fromCompendium: source.uuid
  });
}

function isTidyFacilityItemSheetContext(context) {
  const item = context?.item ?? context?.document ?? context?.source ?? null;
  return item?.documentName === "Item" && item.type === "facility";
}

function getTidyFacilityContentData(context) {
  const item = context?.item ?? context?.document ?? context?.source ?? null;
  return {
    ...context,
    indyVentures: prepareFacilitySheetContext(item)
  };
}

function registerTidyIntegration(api) {
  if (tidyIntegrationRegistered || !api?.models?.HandlebarsContent || !api.registerItemContent) return;
  tidyIntegrationRegistered = true;

  api.registerItemContent(new api.models.HandlebarsContent({
    path: TEMPLATE_PATHS.facilityDetails,
    enabled: isTidyFacilityItemSheetContext,
    getData: getTidyFacilityContentData,
    injectParams: {
      selector: TIDY_ITEM_DETAILS_SELECTOR,
      position: "beforeend"
    },
    onRender: ({ app, element }) => {
      bindFacilityEditorControls(app, element);
    }
  }), { types: ["facility"], layout: ["classic", "quadrone"] });
}

export function registerFacilitySheetHooks() {
  Hooks.on("preCreateItem", (item, data) => {
    if (item.type !== "facility") return;
    return enforceSharedFacilityCreateLimit(item, data);
  });

  Hooks.on("preUpdateItem", (item, change) => {
    if (item.type !== "facility") return;
    if (isSharedBastionActor(item.actor)
      && !game.user.isGM
      && foundry.utils.hasProperty(change, `flags.${MODULE_ID}.permissions`)) {
      ui.notifications.warn("INDYVENTURES.SharedBastion.NoConfigurePermission", { localize: true });
      return false;
    }
    if (isSharedBastionActor(item.actor)
      && !(game.user.isGM && isMigrationWrite(item, change))
      && !canManageFacilityVenture(item)
      && foundry.utils.hasProperty(change, `flags.${MODULE_ID}`)) {
      ui.notifications.warn("INDYVENTURES.SharedBastion.NoManagePermission", { localize: true });
      return false;
    }
    sanitizeFacilityVenturePermissionsPatch(change, item);
    sanitizeConfigPatchForUpdate(item, change);
    sanitizeStatePatchForUpdate(item, change);
    return enforceSharedFacilityUpdateLimit(item, change);
  });
  Hooks.on("renderApplicationV2", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on(`${MODULE_ID}.renderSharedBastionSheet`, (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("renderActorSheet", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("renderActorSheet5e", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("renderCharacterActorSheet", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("dnd5e.renderActorSheet", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("tidy5e-sheet.renderActorSheet", (sheet, html) => renderSharedBastionFacilityBuckets(sheet, html));
  Hooks.on("tidy5e-sheet.addFacilityClicked", handleTidyAddFacilityClicked);
  Hooks.on("renderItemSheet", (sheet, html) => bindFacilityEditorControls(sheet, html));
  Hooks.on("renderItemSheet5e", (sheet, html) => bindFacilityEditorControls(sheet, html));
  Hooks.on("dnd5e.renderItemSheet", (sheet, html) => bindFacilityEditorControls(sheet, html));
  Hooks.on("tidy5e-sheet.renderItemSheet", (sheet, html) => bindFacilityEditorControls(sheet, html));
  Hooks.on("tidy5e-sheet.ready", registerTidyIntegration);
  Hooks.once("ready", () => registerTidyIntegration(game.modules.get(TIDY_MODULE_ID)?.api));
  Hooks.on("renderActiveEffectConfig", (sheet, html) => bindActiveEffectModifierSummary(sheet, html));
  Hooks.on("dnd5e.renderActiveEffectConfig", (sheet, html) => bindActiveEffectModifierSummary(sheet, html));
  Hooks.on("renderDAEActiveEffectConfig", (sheet, html) => bindActiveEffectModifierSummary(sheet, html));

  Hooks.on("dnd5e.prepareSheetContext", (sheet, partId, context) => {
    if (partId === "details") {
      if (sheet?.document?.documentName !== "Item" || sheet.document.type !== "facility") return;
      if (!Array.isArray(context.parts)) return;

      context.indyVentures = prepareFacilitySheetContext(sheet.document);
      if (!context.parts.includes(TEMPLATE_PATHS.facilityDetails)) {
        context.parts.unshift(TEMPLATE_PATHS.facilityDetails);
      }
      return;
    }

    if (partId === "bastion") {
      if (sheet?.document?.documentName !== "Actor" || sheet.document.type !== "character") return;
      splitSharedBastionFacilityContext(sheet, context);
      if (!game.settings.get(MODULE_ID, SETTINGS.hideVentureHirelings)) return;
      const facilities = context.itemCategories?.facilities ?? [];
      for (const facility of facilities) {
        const ventureEnabled = Boolean(facility.getFlag(MODULE_ID, "config")?.enabled);
        if (!ventureEnabled) continue;
        if (context.itemContext?.[facility.id]) {
          context.itemContext[facility.id].hirelings = [];
        }
      }
    }
  });
}

export function registerModuleTemplates() {
  return loadTemplates(Object.values(TEMPLATE_PATHS));
}

export function registerModuleApi() {
  const module = game.modules.get(MODULE_ID);
  if (!module) return;
  module.api = {
    pendingSettlement, acknowledgeSettlement,
    getFacilityConfig: facility => facility.getFlag(MODULE_ID, "config"),
    getFacilityState: facility => facility.getFlag(MODULE_ID, "state"),
    resetFacilityState: async facility => {
      if (facility?.documentName !== "Item") return;
      await facility.update({
        [`flags.${MODULE_ID}.state`]: null
      });
    },
    sharedBastion: {
      isSharedBastionActor,
      canManageFacilityVenture
    }
  };
}
