import {openedBy} from "./bastions/characters.js";
import {reconcile} from "./bastions/turns.js";
import {emptyRegistry} from "./bastions/registry.js";
import {register,previewExit,applyExit} from "./bastions/departures.js";
import {prepareMigration,commitMigration} from "./bastions/migration.js";
import {view,edit,dialog,actorLabels,bindActorTips,chooseSites as picker} from "./bastions/manager.js";
import {advance,selectSites} from "./bastions/turns.js";
import {recalculate,siteLevel,slots} from "./bastions/levels.js";
import {worldStore,exclusive,saveRegistry} from "./bastions/operations.js";
import {registry,characters,sleeping,route,pendingMigration} from "./bastions/registry.js";
import {role,restore} from "./bastions/access.js";
import { MODULE_ID, SETTINGS, TEMPLATE_PATHS } from "./constants.js";
import { moduleLog, moduleWarn } from "./logger.js";

const { ApplicationV2, DocumentSheetV2, HandlebarsApplicationMixin } = foundry.applications.api;

export const VENTURE_PERMISSION_NAMES = ["NONE", "LIMITED", "OBSERVER", "OWNER"];

export const SHARED_BASTION_DEFAULT_CONFIG = {
  enabled: false,
  actorUuid: "",
  defaultPermission: "OBSERVER",
  users: {},
  syncActorOwnership: true,
  limitGlobalAdvance: true,
  facilitySlots: {
    enabled: false,
    normalSpecial: "5:2, 9:4, 13:5, 17:6",
    ventureSpecial: "5:0"
  }
};

export const DEFAULT_FACILITY_VENTURE_PERMISSIONS = {
  defaultPermission: "OBSERVER",
  users: {}
};

const patchedSheetClasses = new WeakSet();
const patchedBastionLevelSheetClasses = new WeakSet();
const facilityVentureLocks = new Map();
const sharedBastionSheetModes = new WeakMap();
const SHARED_BASTION_SHEET_CLASS_ID = `${MODULE_ID}.SharedBastionActorSheet`;
const SHARED_BASTION_LEVEL_FLAG = "bastionLevel";
const patchedBastions = new WeakSet();
let dndFacilityBrowserPatched = false;
let facilitySearchHost = null;
let originalDndFacilityAdvancement = null;
let sharedBastionActorSheetClass = null;
let sharedBastionActorSheetRegistered = false;

function getOwnershipLevels() {
  return CONST?.DOCUMENT_OWNERSHIP_LEVELS ?? {
    NONE: 0,
    LIMITED: 1,
    OBSERVER: 2,
    OWNER: 3
  };
}

export function normalizePermissionName(value, fallback = "OBSERVER") {
  const levels = getOwnershipLevels();
  if (typeof value === "number") {
    const match = Object.entries(levels).find(([, level]) => level === value);
    return VENTURE_PERMISSION_NAMES.includes(match?.[0]) ? match[0] : fallback;
  }

  const name = String(value ?? "").trim().toUpperCase();
  return VENTURE_PERMISSION_NAMES.includes(name) ? name : fallback;
}

export function normalizeFacilityVenturePermissions(raw = {}) {
  const config = foundry.utils.mergeObject(DEFAULT_FACILITY_VENTURE_PERMISSIONS, raw, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });

  config.defaultPermission = normalizePermissionName(config.defaultPermission, "OBSERVER");
  const users = {};
  if (config.users && (typeof config.users === "object")) {
    for (const [userId, permission] of Object.entries(config.users)) {
      const normalized = normalizePermissionName(permission, "");
      if (!normalized) continue;
      users[userId] = normalized;
    }
  }
  config.users = users;
  return config;
}

export function getFacilityVenturePermissionConfig(facility) {
  return normalizeFacilityVenturePermissions(facility?.getFlag?.(MODULE_ID, "permissions") ?? {});
}

export function getVenturePermissionLevel(permissionName) {
  const levels = getOwnershipLevels();
  const name = normalizePermissionName(permissionName, "NONE");
  return levels[name] ?? 0;
}

export async function withFacilityVentureLock(facilityUuid, work) {
  const key = String(facilityUuid ?? "").trim();
  if (!key) return work();

  const previous = facilityVentureLocks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  facilityVentureLocks.set(key, current);
  try {
    return await current;
  } finally {
    if (facilityVentureLocks.get(key) === current) {
      facilityVentureLocks.delete(key);
    }
  }
}

function sortSlotTable(table) {
  return Object.fromEntries(
    Object.entries(table ?? {})
      .map(([level, count]) => [Number(level), Number(count)])
      .filter(([level, count]) => Number.isInteger(level) && Number.isInteger(count) && level > 0 && count >= 0)
      .sort(([a], [b]) => a - b)
      .map(([level, count]) => [String(level), count])
  );
}

function parseFacilitySlotTable(value, fallback = {}) {
  if (value && (typeof value === "object") && !Array.isArray(value)) {
    const parsed = sortSlotTable(value);
    return Object.keys(parsed).length ? parsed : foundry.utils.deepClone(fallback);
  }

  const table = {};
  for (const part of String(value ?? "").split(/[,;\n]+/)) {
    const match = part.trim().match(/^(\d+)\s*[:=]\s*(\d+)$/);
    if (!match) continue;
    const level = Number(match[1]);
    const count = Number(match[2]);
    if (!Number.isInteger(level) || !Number.isInteger(count) || level <= 0 || count < 0) continue;
    table[level] = count;
  }

  const parsed = sortSlotTable(table);
  return Object.keys(parsed).length ? parsed : foundry.utils.deepClone(fallback);
}

function formatFacilitySlotTable(table) {
  return Object.entries(sortSlotTable(table))
    .map(([level, count]) => `${level}:${count}`)
    .join(", ");
}

function getDefaultFacilitySlotTable(type) {
  const dndType = type === "normalSpecial" ? "special" : type;
  const configured = originalDndFacilityAdvancement?.[dndType] ?? CONFIG?.DND5E?.facilities?.advancement?.[dndType];
  const fallback = parseFacilitySlotTable(SHARED_BASTION_DEFAULT_CONFIG.facilitySlots[type], {});
  return parseFacilitySlotTable(configured, fallback);
}

function normalizeFacilitySlotConfig(raw = {}) {
  const config = foundry.utils.mergeObject(SHARED_BASTION_DEFAULT_CONFIG.facilitySlots, raw, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });

  const normalSpecialFallback = getDefaultFacilitySlotTable("normalSpecial");
  const ventureSpecialFallback = getDefaultFacilitySlotTable("ventureSpecial");
  config.enabled = Boolean(config.enabled);
  config.normalSpecial = formatFacilitySlotTable(parseFacilitySlotTable(
    config.normalSpecial ?? config.special,
    normalSpecialFallback
  ));
  config.ventureSpecial = formatFacilitySlotTable(parseFacilitySlotTable(
    config.ventureSpecial,
    ventureSpecialFallback
  ));
  delete config.basic;
  delete config.special;
  return config;
}

export function getFacilitySlotLimit(table, level) {
  const entries = Object.entries(parseFacilitySlotTable(table, {}))
    .map(([entryLevel, slots]) => [Number(entryLevel), Number(slots)])
    .filter(([entryLevel, slots]) => Number.isInteger(entryLevel) && Number.isInteger(slots) && entryLevel <= level)
    .sort(([a], [b]) => b - a);
  return entries[0]?.[1] ?? 0;
}

export function getSharedBastionFacilitySlotLimits(actor = null) {
  const r=registry(),site=r?.sites[actor?.uuid];
  if (r) return site ? {
    enabled: site.slots?.enabled ?? r.defaults.slots?.enabled ?? false,
    ...slots(r,site,getSharedBastionLevel(actor))
  } : {enabled:false};
  const config = getSharedBastionConfig();
  const enabled = Boolean(config.enabled && config.facilitySlots.enabled && (!actor || isSharedBastionActor(actor)));
  const level = getActorBastionLevel(actor);
  return {
    enabled,
    normalSpecial: getFacilitySlotLimit(config.facilitySlots.normalSpecial, level),
    ventureSpecial: getFacilitySlotLimit(config.facilitySlots.ventureSpecial, level)
  };
}

export function isIndyVentureFacility(facilityOrData) {
  if (!facilityOrData) return false;
  // Failed ventures still occupy a venture slot, even when operations are disabled.
  if (facilityOrData.getFlag) return facilityOrData.getFlag(MODULE_ID, "config")?.enabled === true
    || facilityOrData.getFlag(MODULE_ID, "state")?.failed === true;
  if (facilityOrData.flags?.[MODULE_ID]?.state?.failed) return true;
  return foundry.utils.getProperty(facilityOrData, `flags.${MODULE_ID}.config.enabled`) === true;
}

export function getSharedBastionSpecialFacilityUsage(actor, { excludeId = "" } = {}) {
  const usage = { normal: 0, venture: 0 };
  for (const facility of actor?.itemTypes?.facility ?? []) {
    if (excludeId && (facility.id === excludeId)) continue;
    if (facility.system?.type?.value !== "special") continue;
    if (facility.system?.free) continue;
    if (isIndyVentureFacility(facility)) usage.venture += 1;
    else usage.normal += 1;
  }
  return usage;
}

export function getSharedBastionSpecialFacilityLimitStatus(actor, { venture = false, excludeId = "" } = {}) {
  const limits = getSharedBastionFacilitySlotLimits(actor);
  const usage = getSharedBastionSpecialFacilityUsage(actor, { excludeId });
  const bucket = venture ? "venture" : "normal";
  const value = usage[bucket] ?? 0;
  const max = venture ? limits.ventureSpecial : limits.normalSpecial;
  return {
    enabled: limits.enabled,
    bucket,
    value,
    max,
    allowed: !limits.enabled || (value < max),
    usage,
    limits
  };
}

function getBastionMaximumLevel() {
  const max = Number(CONFIG?.DND5E?.maxLevel ?? 20);
  return Number.isInteger(max) && max > 0 ? max : 20;
}

function normalizeBastionLevel(value, fallback = null, minimum = 1) {
  const level = Number(value);
  if (!Number.isFinite(level)) return fallback;
  return Math.min(Math.max(Math.trunc(level), minimum), getBastionMaximumLevel());
}

export function getSharedBastionLevel(actor, { fallbackToActor = true } = {}) {
  const site=registry()?.sites[actor?.uuid];
  if(site)return siteLevel(site,characters());
  const configured = isSharedBastionActor(actor)
    ? normalizeBastionLevel(actor.getFlag?.(MODULE_ID, SHARED_BASTION_LEVEL_FLAG), null)
    : null;
  if (configured !== null) return configured;
  if (!fallbackToActor) return null;
  const actorLevel = normalizeBastionLevel(actor?.system?.details?.level, 0, 0) ?? 0;

  return actorLevel;
}

function getActorBastionLevel(actor) {
  if (isSharedBastionActor(actor)) return getSharedBastionLevel(actor);
  return normalizeBastionLevel(actor?.system?.details?.level, 0, 0) ?? 0;
}

export function getSharedBastionConfig() {
  const raw = game.settings?.get(MODULE_ID, SETTINGS.sharedBastion) ?? {};
  const config = foundry.utils.mergeObject(SHARED_BASTION_DEFAULT_CONFIG, raw, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });

  config.enabled = Boolean(config.enabled);
  config.actorUuid = normalizeActorUuid(config.actorUuid);
  config.defaultPermission = normalizePermissionName(config.defaultPermission, "OBSERVER");
  config.syncActorOwnership = config.syncActorOwnership !== false;
  config.limitGlobalAdvance = config.limitGlobalAdvance !== false;
  config.facilitySlots = normalizeFacilitySlotConfig(config.facilitySlots);

  const users = {};
  if (config.users && (typeof config.users === "object")) {
    for (const [userId, permission] of Object.entries(config.users)) {
      const id = String(userId ?? "").trim();
      if (!id) continue;
      users[id] = normalizePermissionName(permission, config.defaultPermission);
    }
  }
  config.users = users;

  return config;
}

export function normalizeSharedBastionConfig(raw = {}) {
  const config = foundry.utils.mergeObject(SHARED_BASTION_DEFAULT_CONFIG, raw, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });

  config.enabled = Boolean(config.enabled);
  config.actorUuid = normalizeActorUuid(config.actorUuid);
  config.defaultPermission = normalizePermissionName(config.defaultPermission, "OBSERVER");
  config.syncActorOwnership = Boolean(config.syncActorOwnership);
  config.limitGlobalAdvance = Boolean(config.limitGlobalAdvance);
  config.facilitySlots = normalizeFacilitySlotConfig(config.facilitySlots);

  const users = {};
  for (const [userId, permission] of Object.entries(config.users ?? {})) {
    const normalized = normalizePermissionName(permission, "");
    if (!normalized) continue;
    users[userId] = normalized;
  }
  config.users = users;
  return config;
}

export function applySharedBastionFacilitySlots() {
  const advancement = CONFIG?.DND5E?.facilities?.advancement;
  if (!advancement) return;

  if (!originalDndFacilityAdvancement) {
    originalDndFacilityAdvancement = foundry.utils.deepClone(advancement);
  }

  // Never change the native slot tables shared by other actors.
}

function normalizeActorUuid(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("Actor.")) return raw;
  if (/^[A-Za-z0-9]{16}$/.test(raw) && game?.actors?.has(raw)) return `Actor.${raw}`;
  return raw;
}

function getWorldActorFromUuidSync(uuid) {
  const actorUuid = normalizeActorUuid(uuid);
  if (!actorUuid) return null;
  const id = actorUuid.startsWith("Actor.") ? actorUuid.slice("Actor.".length).split(".")[0] : actorUuid;
  return game.actors?.get(id) ?? null;
}

export function getSharedBastionActorSync(character) {
  const r=registry();
  if(r){
    const target=route(r, typeof character==="string"?character:character?.uuid);
    return ["member","shared"].includes(target.kind)?characters().get(target.host)??null:null;
  }
  const config = getSharedBastionConfig();
  if (!config.enabled || !config.actorUuid) return null;
  const actor = getWorldActorFromUuidSync(config.actorUuid);
  return actor?.documentName === "Actor" ? actor : null;
}

export async function getSharedBastionActor(character) {
  if(registry())return getSharedBastionActorSync(character);
  const config = getSharedBastionConfig();
  if (!config.enabled || !config.actorUuid) return null;

  try {
    const actor = await fromUuid(config.actorUuid);
    if (actor?.documentName === "Actor") return actor;
  } catch (error) {
    moduleWarn("Unable to resolve shared bastion actor by UUID", {
      actorUuid: config.actorUuid,
      error: String(error?.message ?? error)
    });
  }

  return getWorldActorFromUuidSync(config.actorUuid);
}

export function isSharedBastionActor(actor) {
  if (!actor || actor.documentName !== "Actor" || actor.isToken || actor.pack) return false;
  const r=registry();
  if (r) return Boolean(r.sites[actor.uuid]);
  const config = getSharedBastionConfig();
  if (!config.enabled || !config.actorUuid) return false;
  const normalized = normalizeActorUuid(config.actorUuid);
  return actor.uuid === normalized || `Actor.${actor.id}` === normalized || actor.id === normalized;
}

export function getUserSharedVenturePermissionName(user = game.user, actor) {
  const r=registry();
  if (r) return VENTURE_PERMISSION_NAMES[role(r.sites[actor?.uuid],user,characters())];
  if (user?.isGM) return "OWNER";
  const config = getSharedBastionConfig();
  return normalizePermissionName(config.users?.[user?.id] ?? config.defaultPermission, config.defaultPermission);
}

export function getActorVenturePermissionLevel(actor, user = game.user) {
  if (user?.isGM) return getVenturePermissionLevel("OWNER");
  if (isSharedBastionActor(actor)) return getVenturePermissionLevel(getUserSharedVenturePermissionName(user,actor));
  return actor?.getUserLevel?.(user) ?? 0;
}

export function getFacilityVenturePermissionLevel(facility, user = game.user) {
  const actor = facility?.actor;
  if (user?.isGM) return getVenturePermissionLevel("OWNER");
  if (!actor) return 0;

  if (!isSharedBastionActor(actor)) return actor.getUserLevel?.(user) ?? 0;

  const actorLevel = getActorVenturePermissionLevel(actor, user);
  const config = getFacilityVenturePermissionConfig(facility);
  const facilityPermission = normalizePermissionName(
    config.users?.[user?.id] ?? config.defaultPermission,
    config.defaultPermission
  );
  const facilityLevel = getVenturePermissionLevel(facilityPermission);
  return Math.min(actorLevel, facilityLevel);
}

export function canViewActorVentures(actor, user = game.user, permission = "LIMITED") {
  if (user?.isGM) return true;
  if (!actor) return false;
  return getActorVenturePermissionLevel(actor, user) >= getVenturePermissionLevel(permission);
}

export function canViewFacilityVenture(facility, user = game.user, permission = "LIMITED") {
  if (user?.isGM) return true;
  if (!facility) return false;
  return getFacilityVenturePermissionLevel(facility, user) >= getVenturePermissionLevel(permission);
}

export function canManageActorVentures(actor, user = game.user) {
  if (sleeping(actor)) return false;
  if (user?.isGM) return true;
  if (!actor) return false;
  if (isSharedBastionActor(actor)) {
    return getActorVenturePermissionLevel(actor, user) >= getVenturePermissionLevel("OWNER");
  }
  return actor.testUserPermission?.(user, "OWNER") === true;
}

export function canManageFacilityVenture(facility, user = game.user) {
  if (sleeping(facility?.actor)) return false;
  if (user?.isGM) return true;
  if (!facility) return false;
  if (isSharedBastionActor(facility.actor)) {
    return getFacilityVenturePermissionLevel(facility, user) >= getVenturePermissionLevel("OWNER");
  }
  return facility.actor?.testUserPermission?.(user, "OWNER") === true;
}

export function getPreferredVentureUser(actor, permission = "OWNER", facility = null) {
  if (!actor) return null;
  const threshold = getVenturePermissionLevel(permission);

  if (isSharedBastionActor(actor)) {
    const activeUsers = game.users.filter(user => user.active && !user.isGM);
    return activeUsers.find(user => {
      const level = facility
        ? getFacilityVenturePermissionLevel(facility, user)
        : getActorVenturePermissionLevel(actor, user);
      return level >= threshold;
    })
      ?? game.users.find(user => user.active && user.isGM)
      ?? null;
  }

  const activeOwners = game.users
    .filter(user => user.active && actor.testUserPermission(user, "OWNER"));
  return activeOwners.find(user => !user.isGM) ?? activeOwners[0] ?? null;
}

export function sharedParticipants(host) {
  const r=registry();
  if (r) {
    const actors=characters();
    return (r.sites[host.uuid]?.members??[]).map(id=>actors.get(id)).filter(Boolean);
  }
  return game.users.filter(user => !user.isGM && user.character?.type === "character"
    && user.character.hasPlayerOwner && !isSharedBastionActor(user.character)
    && canViewActorVentures(host, user, "LIMITED")).map(user => user.character);
}

export function getVentureSummaryWhisperUserIds(actor, results = []) {
  if (!isSharedBastionActor(actor)) return null;
  const allowed = game.users.filter(user => (
    user.isGM || results.some(result => {
      const facility = actor.items?.get?.(result?.facilityId)
        ?? actor.itemTypes?.facility?.find?.(item => item.uuid === result?.facilityUuid);
      return canViewFacilityVenture(facility, user, "LIMITED");
    })
  ));
  return allowed.map(user => user.id);
}

export function getPermissionOptions(includeDefault = false) {
  const options = VENTURE_PERMISSION_NAMES.map(value => ({
    value,
    label: game.i18n.localize(`INDYVENTURES.SharedBastion.Permission.${value}`)
  }));
  if (!includeDefault) return options;
  return [
    {
      value: "",
      label: game.i18n.localize("INDYVENTURES.SharedBastion.Permission.Default")
    },
    ...options
  ];
}

export function prepareFacilityVenturePermissionContext(facility) {
  if (!facility || !isSharedBastionActor(facility.actor) || !game.user?.isGM) return null;
  const config = getFacilityVenturePermissionConfig(facility);
  return {
    config,
    permissionOptions: getPermissionOptions(),
    userPermissionOptions: getPermissionOptions(true),
    users: game.users
      .filter(user => !user.isGM)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(user => {
        const sharedPermission = getUserSharedVenturePermissionName(user, facility.actor);
        const override = config.users?.[user.id] ?? "";
        const venturePermission = override || config.defaultPermission;
        const effectiveLevel = Math.min(
          getVenturePermissionLevel(sharedPermission),
          getVenturePermissionLevel(venturePermission)
        );
        const effective = VENTURE_PERMISSION_NAMES.find(name => getVenturePermissionLevel(name) === effectiveLevel) ?? "NONE";
        return {
          id: user.id,
          name: user.name,
          sharedPermission,
          sharedPermissionLabel: game.i18n.localize(`INDYVENTURES.SharedBastion.Permission.${sharedPermission}`),
          override,
          venturePermission,
          effective,
          effectiveLabel: game.i18n.localize(`INDYVENTURES.SharedBastion.Permission.${effective}`)
        };
      })
  };
}

export function sanitizeFacilityVenturePermissionsPatch(change, facility = null) {
  const path = `flags.${MODULE_ID}.permissions`;
  const patch = foundry.utils.getProperty(change, path);
  if (!patch) return;
  const current = facility ? getFacilityVenturePermissionConfig(facility) : DEFAULT_FACILITY_VENTURE_PERMISSIONS;
  const merged = foundry.utils.mergeObject(current, patch, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });
  foundry.utils.setProperty(change, path, normalizeFacilityVenturePermissions(merged));
}

let manager;
export function openManager(host=null){
  manager = foundry.applications.instances?.get?.("indy-ventures-shared-bastion-config") ?? manager ?? new SharedBastionConfigApplication();
  manager.host=host;
  return manager.render({force:true});
}
function review(title,data,label="Confirm"){
  return dialog(TEMPLATE_PATHS.bastionChange,title,data,label,form=>form);
}
export async function migrateLegacy(){
  const store=bastionStore();
  if(!store.primary())return;
  if(registry())return finishMigrationReceipt();
  const actors=store.actors,plan=prepareMigration(store);
  if(!plan)return;
  const name=actorLabels(actors);
  const options=Array.from(actors.keys()).filter(id=>id!==plan.host).map(id=>({id,tip:id,label:name(id)}));
  const choices=[];
  for(const key of ["members","claims","starters"]){
    for(const [id,value] of Object.entries(plan[key])){
      const user=game.users.get(id)?.name??id;
      const label=key==="members"?"Member for "+user:key==="claims"?"Prior claims by "+user:
        "Started "+(plan.rooms.flatMap(room=>room.before.active).find(entry=>entry.id===id)?.name??id);
      const values=key==="members"?[...options,{id:"skip",label:"Do not enrol"}]:options;
      choices.push({label,key:key+"-"+id,blank:key==="starters"?"Keep as site work":"Resolve before saving",
        options:values.map(o=>({...o,selected:o.id===value}))});
    }
  }
  const resuming=Boolean(pendingMigration());
  const form=await review(resuming?"Resume migration":"Review migration",{title:name(plan.host),titleId:plan.host,choices,
    detail:resuming?"Resume the original assignments. Affected bastions are paused until migration completes.":"Review every owner and previous claim. Repeated claims retain their quantities. Leaving a starter blank keeps the work with the bastion."},"Migrate");
  if(!form)return;
  for(const key of ["members","claims","starters"])for(const id of Object.keys(plan[key]))plan[key][id]=form.get(key+"-"+id);
  await commitMigration(store,plan);
  await refreshSites();
}

export function chooseSites(r,eligible){return picker(r,eligible,characters())}
async function askAdvance(choose){
  const r=registry();
  if(!r)return ui.notifications.warn("Register a shared bastion or use the native advance button.");
  const eligible=availableSites(r);
  let selected=null;
  if(choose||r.defaults.ask){
    selected=await chooseSites(r,eligible);
    if(!selected?.length)return;
  }else{
    const title=actorLabels(characters(),r.sites);
    if(!await review("Advance bastions",{title:"Advance all eligible bastions?",lines:selectSites(r,eligible).map(id=>({text:title(id),tip:id}))},"Advance"))return;
  }
  if(r.revision!==registry()?.revision)throw Error("Roster changed. Choose again.");
  await advanceSites(selected);
}

async function depart(store,r,site,member,remove){
  const actors=store.actors;
  const name=actorLabels(actors),title=actorLabels(actors,r.sites);
  let target=null;
  if(!remove){
    const pick=await review("Leave or transfer",{title:name(member),titleId:member,choices:[{label:"Destination",key:"destination",
      blank:"Leave and resume personal bastion",options:Object.keys(r.sites).filter(id=>id!==site.host).map(id=>({id,tip:id,label:title(id)}))}]},"Preview");
    if(!pick)return;
    target=pick.get("destination")||null;
  }
  const exit=previewExit(r,site,remove?site.members:[member],target,actors,remove);
  const lines=exit.members.map(id=>({text:name(id)+" → "+(target?title(target):"Personal bastion"),tip:target?id+" → "+target:id}));
  for(const change of exit.changes){
    for(const entry of change.cancel)lines.push({tip:entry.starter,text:name(entry.starter)+" · "+entry.name+" · "+entry.remainingTurns+" turns left · "+entry.costGp+" GP forfeited · "+entry.hirelingsRequired+(entry.hirelingsRequired===1?" hireling released":" hirelings released")});
    for(const entry of change.lost)lines.push(change.name+" · "+entry.name+" · leaving members lose further claims on this reward.");
  }
  const confirmed=await review(remove?"Remove registration":"Confirm departure",{title:title(site.host),titleId:site.host,lines,
    detail:"No refunds. Unclaimed rewards stay here. "+(remove?"The host stays dormant until registered again.":"Collected rewards stay with their characters.")},
    remove?"Remove and pause":"Confirm departure");
  if(confirmed)await applyExit(store,exit);
}
async function resumeOperation(store,id){
  const op=store.read("operations")[id];
  if(!op||op.stage==="done")return;
  const name=actorLabels(store.actors);
  if(op.exit){
    if(await review("Resume departure",{title:name(op.exit.source),titleId:op.exit.source,lines:op.exit.members.map(id=>({text:name(id),tip:id})),detail:"Finish the confirmed changes. Already updated rooms are skipped."},"Resume"))await applyExit(store,op.exit);
    return;
  }
  if(!op.batch)return;
  const entries=op.stage==="history"?[["history",{}]]:Object.entries(op.sites).filter(([,v])=>v.stage!=="done");
  for(const [host,v] of entries){
    if(!await review("Reconcile interrupted turn",{title:host==="history"?"Turn history":name(host),titleId:host==="history"?"":host,
      detail:"Check the native history, orders, claims, effects and payments. Complete missing work manually before marking this step done. This will not run it again.",
      lines:[v.stage,v.message,v.error].filter(Boolean)},"I verified completion"))return;
    await reconcile(store,id,host);
  }
  await advanceSites(null,op.batch);
}

export class SharedBastionConfigApplication extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS={
    actions:{manage:SharedBastionConfigApplication.#manage},
    classes:["indy-ventures","indy-shared-bastion-config"],
    id:"indy-ventures-shared-bastion-config",position:{width:690,height:650},
    tag:"section",window:{title:"INDYVENTURES.SharedBastion.ConfigTitle",resizable:true}
  };
  static PARTS={content:{template:TEMPLATE_PATHS.sharedBastionConfig}};
  async _onRender(context,options){
    await super._onRender(context,options);
    bindActorTips(this.element);
  }
  async _prepareContext(){
    const store=bastionStore(),r=registry(),gm=game.user.isGM;
    const data=view(r??emptyRegistry(),store.actors,gm?this.host:null,game.users);
    data.gm=gm;
    data.migration=gm&&((!r&&store.legacy.enabled)||Boolean(pendingMigration(r)));
    if(!gm)data.list=data.list.filter(site=>role(site,game.user,store.actors)>0);
    for(const site of data.list){
      const actor=store.actors.get(site.host);
      if(!actor)continue;
      const limits=getSharedBastionFacilitySlotLimits(actor),used=getSharedBastionSpecialFacilityUsage(actor);
      if(limits.enabled&&(used.normal>limits.normalSpecial||used.venture>limits.ventureSpecial))site.warning="Above current slot limit. Existing facilities retained.";
      if(site.sync===false)site.warning=(site.warning??"")+" Check native ownership. Sync is off.";
    }
    data.guestOptions={0:"None",1:"Limited",2:"Observer"};
    data.splitOptions={inherit:"Use defaults",yes:"Split",no:"Native"};
    const split=data.selected?.slots?.enabled;
    data.split=split==null?"inherit":split?"yes":"no";
    const name=actorLabels(store.actors);
    data.pending=gm?Object.entries(store.read("operations")??{}).filter(([,op])=>op.stage!=="done"&&(op.exit||op.batch))
      .map(([id,op])=>({id,title:op.exit?"Interrupted departure":"Turn in progress or interrupted",detail:op.blocked.map(name).join(", "),tip:op.blocked.join(", ")})):[];
    return data;
  }
  static async #manage(event,button){
    event.preventDefault();
    const {op,id,host}=button.dataset;
    if(op==="open")return openSharedBastionSheet(host);
    if(!game.user.isGM)return;
    const store=bastionStore();
    const r=registry()??emptyRegistry();
    const revision=Number(button.closest(".iv-manager").dataset.revision);
    const form=button.closest("form");
    const data=form?new FormData(form):null;
    button.disabled=true;
    try{
      if(op==="edit"||op==="back"){this.host=host??null;return}
      if(!store.primary())throw Error("Only the active GM can submit changes.");
      if(revision!==r.revision)throw Error("Settings changed. Review the refreshed manager.");
      if(op==="migrate")return await migrateLegacy();
      if(op==="advance"||op==="choose")return await askAdvance(op==="choose");
      if(op==="resume")await resumeOperation(store,id);
      else if(op==="remove"||op==="depart"){
        await depart(store,r,r.sites[this.host],id,op==="remove");
        if(!registry()?.sites[this.host])this.host=null;
      }else{
        const selected=this.host;
        await edit(store,revision,next=>{
          if(op==="register"){
            const uuid=data.get("host");
            if(!uuid)throw Error("Choose a character actor.");
            register(next,uuid);
            return;
          }
          const tables={normalSpecial:data.get("normal").trim(),ventureSpecial:data.get("venture").trim()};
          if(op==="defaults"){
            next.defaults={ask:data.has("ask"),sharedOnly:data.has("sharedOnly"),slots:{...tables,enabled:data.has("enabled")}};
            slots(next,{},1);return;
          }
          if(op!=="save")throw Error("Unknown manager action.");
          const site=next.sites[selected];
          site.location=data.get("location").trim();
          site.mode=data.get("mode");site.manual=data.get("manual")===""?null:Number(data.get("manual"));
          if(site.manual!==null&&(!Number.isInteger(site.manual)||site.manual<0))throw Error("Enter a whole level.");
          site.sync=data.has("sync");site.slots=tables;
          if(data.get("split")!=="inherit")site.slots.enabled=data.get("split")==="yes";
          site.roles=Object.fromEntries(site.members.map(key=>[key,Number(data.get("role-"+key))]));
          if(data.get("add"))site.members.push(data.get("add"));
          site.guests={};site.caps={};
          for(const u of game.users.filter(u=>!u.isGM)){
            site.guests[u.id]=Number(data.get("guest-"+u.id));
            site.caps[u.id]=Number(data.get("cap-"+u.id));
          }
        });
        if(op==="register")this.host=data.get("host");
      }
      await refreshSites();
    }catch(error){ui.notifications.error(error.message)}
    finally{button.disabled=false;await this.render({force:true})}
  }
}

export function getPrimaryGmUser() {
  return game.users.filter(u => u.active && u.isGM)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0] ?? null;
}

// Track only grants actually made here. Never guess previous permissions in a legacy world.
export async function syncSharedBastionActorOwnership() {
  if (!game.user?.isGM || getPrimaryGmUser()?.id !== game.user.id) return;
  return withFacilityVentureLock("ownership", async () => {
    const config = getSharedBastionConfig();
    const r=registry();
    const actors=r && characters();
    const target = !r && config.enabled && config.syncActorOwnership ? await getSharedBastionActor() : null;
    for (const actor of game.actors) {
      const previousSheet = actor.getFlag(MODULE_ID, "previousSheet");
      if (previousSheet && !isSharedBastionActor(actor)) {
        if (actor.getFlag("core", "sheetClass") === SHARED_BASTION_SHEET_CLASS_ID) {
          if (previousSheet.id) await actor.setFlag("core", "sheetClass", previousSheet.id);
          else await actor.unsetFlag("core", "sheetClass");
        }
        await actor.unsetFlag(MODULE_ID, "previousSheet");
      }
      const prior = Object.fromEntries(actor.getFlag(MODULE_ID, "ownershipEntries") ?? []);
      const site=r?.sites[actor.uuid];
      const selected = r ? (site && site.sync!==false) : actor===target;
      if (site && !selected && game.users.some(u=>!u.isGM && actor.getUserLevel(u)!==role(site,u,actors))) {
        ui.notifications.warn(actor.name + " has different native and shared permissions. Review ownership or enable sync.");
      }
      if (!selected && !Object.keys(prior).length) continue;
      const desired = selected ? { default: site ? 0 : getVenturePermissionLevel(config.defaultPermission) } : {};
      if (selected) {
        for (const user of game.users.filter(u => !u.isGM)) {
          desired[user.id] = site ? role(site,user,actors) : getVenturePermissionLevel(config.users[user.id] ?? config.defaultPermission);
        }
      }
      const grants = {};
      const changes = {};
      for (const id of new Set([...Object.keys(prior), ...Object.keys(desired)])) {
        const current = actor.ownership[id] ?? null;
        const old = prior[id];
        if (old && current !== old.granted) {
          // Keep the marker while selected so a later ready hook also respects a manual change.
          if (selected) grants[id] = old;
          continue;
        }
        const before = old ? restore(old.before, old.granted, current) : current;
        const next = desired[id] ?? before;
        if (current !== next) {
          if (next === null) changes["ownership.-=" + id] = null;
          else changes["ownership." + id] = next;
        }
        if (next !== before) grants[id] = { before, granted: next };
      }
      if (JSON.stringify(prior) !== JSON.stringify(grants)) {
        // Arrays replace the complete record rather than recursively merging removed user keys.
        changes["flags.indy-ventures.ownershipEntries"] = Object.entries(grants);
      }
      if (Object.keys(changes).length) await actor.update(changes, { render: false });
    }
  });
}

function getBastionSlotLimit(type, level) {
  const config = CONFIG?.DND5E?.facilities?.advancement?.[type] ?? {};
  const entry = Object.entries(config)
    .map(([entryLevel, slots]) => [Number(entryLevel), Number(slots)])
    .filter(([entryLevel, slots]) => Number.isInteger(entryLevel) && entryLevel <= level && Number.isInteger(slots))
    .sort(([a], [b]) => b - a)[0];
  return entry?.[1] ?? 0;
}

function applySharedBastionLevelToContext(actor, context) {
  if (!isSharedBastionActor(actor) || !context?.facilities) return;
  const level = getSharedBastionLevel(actor);
  context.indySharedBastionLevel = level;

  for (const [type, facilities] of Object.entries(context.facilities)) {
    const max = getBastionSlotLimit(type, level);
    facilities.value = (facilities.chosen ?? []).filter(({ free }) => (type === "basic") || !free).length;
    facilities.max = max;
    facilities.available = Array.fromRange(Math.max(0, max - facilities.value)).map(() => ({
      label: `DND5E.FACILITY.AvailableFacility.${type}.free`
    }));
  }

  if (!context.facilities.basic?.available?.length) {
    context.facilities.basic?.available?.push?.({
      label: "DND5E.FACILITY.AvailableFacility.basic.build"
    });
  }
}

function patchSharedBastionLevelMethods(sheetClass) {
  if (!sheetClass || patchedBastionLevelSheetClasses.has(sheetClass)) return;
  patchedBastionLevelSheetClasses.add(sheetClass);

  if ((typeof sheetClass.hasBastion === "function") && !sheetClass.hasBastion._indySharedBastionPatched) {
    const originalHasBastion = sheetClass.hasBastion;
    sheetClass.hasBastion = function(actor, ...args) {
      if (isSharedBastionActor(actor)) {
        return Boolean(game.settings.get("dnd5e", "bastionConfiguration")?.enabled)
          && getSharedBastionLevel(actor) >= getBastionMinimumLevel();
      }
      return originalHasBastion.call(this, actor, ...args);
    };
    sheetClass.hasBastion._indySharedBastionPatched = true;
  }

  const prototype = sheetClass.prototype;
  patchSharedBastionEditModeMethods(prototype);
  patchSharedBastionFakeLevelRenderMethods(prototype);
  patchSharedBastionFindItemAction(prototype);
  if (!prototype || (typeof prototype._prepareBastionContext !== "function")
    || prototype._prepareBastionContext._indySharedBastionPatched) return;

  const originalPrepareBastionContext = prototype._prepareBastionContext;
  prototype._prepareBastionContext = async function(context, options) {
    const prepared = await originalPrepareBastionContext.call(this, context, options);
    applySharedBastionLevelToContext(this.actor ?? this.document, prepared ?? context);
    return prepared;
  };
  prototype._prepareBastionContext._indySharedBastionPatched = true;
}

function withTemporarySharedBastionLevel(sheet, work) {
  const actor = sheet?.actor ?? sheet?.document;
  if (!isSharedBastionActor(actor)) return work();

  const restore = applyTemporarySharedBastionLevel(actor);
  try {
    return work();
  } finally {
    restore?.();
  }
}

async function withTemporarySharedBastionLevelAsync(sheet, work) {
  const actor = sheet?.actor ?? sheet?.document;
  if (!isSharedBastionActor(actor)) return work();

  const restore = applyTemporarySharedBastionLevel(actor);
  try {
    return await work();
  } finally {
    restore?.();
  }
}

function patchSharedBastionFakeLevelRenderMethods(prototype) {
  if (!prototype) return;

  for (const methodName of [
    "_prepareContext",
    "_preparePartContext",
    "_prepareTabsContext",
    "_configureRenderParts",
    "_getTabs"
  ]) {
    const original = prototype[methodName];
    if (typeof original !== "function" || original._indySharedBastionFakeLevelPatched) continue;

    prototype[methodName] = function(...args) {
      const call = () => original.apply(this, args);
      return methodName.startsWith("_prepare")
        ? withTemporarySharedBastionLevelAsync(this, call)
        : withTemporarySharedBastionLevel(this, call);
    };
    prototype[methodName]._indySharedBastionFakeLevelPatched = true;
  }
}

function patchSharedBastionEditModeMethods(prototype) {
  if (!prototype) return;
  for (const methodName of [
    "_onChangeSheetMode",
    "_onToggleSheetMode",
    "_onToggleEditMode",
    "_toggleEditMode",
    "changeSheetMode",
    "toggleEditMode",
    "toggleSheetMode",
    "setSheetMode"
  ]) {
    const original = prototype[methodName];
    if (typeof original !== "function" || original._indySharedBastionPatched) continue;
    moduleLog("Patching shared bastion sheet mode method", {
      sheetClass: prototype.constructor?.name ?? "",
      methodName
    });
    prototype[methodName] = async function(...args) {
      const actor = this.actor ?? this.document;
      if (isSharedBastionActor(actor)) {
        updateSharedBastionSheetModeFromValues(this, args);
        moduleLog("Shared bastion sheet mode method called", {
          actor: actor.name,
          sheetClass: this.constructor?.name ?? "",
          methodName,
          args: summarizeModeValues(args),
          before: getSharedBastionSheetModeDebug(this),
          beforeJson: JSON.stringify(getSharedBastionSheetModeDebug(this))
        });
      }
      const result = await original.apply(this, args);
      if (isSharedBastionActor(actor)) {
        updateSharedBastionSheetModeFromValues(this, [result, ...args]);
        moduleLog("Shared bastion sheet mode method completed", {
          actor: actor.name,
          sheetClass: this.constructor?.name ?? "",
          methodName,
          result: summarizeModeValues([result]),
          after: getSharedBastionSheetModeDebug(this),
          afterJson: JSON.stringify(getSharedBastionSheetModeDebug(this))
        });
        window.setTimeout(() => {
          renderSharedBastionLevelControl(this, this.element);
          Hooks.callAll(`${MODULE_ID}.renderSharedBastionSheet`, this, this.element);
        }, 0);
      }
      return result;
    };
    prototype[methodName]._indySharedBastionPatched = true;
  }
}

function patchSharedBastionSheetTabs(actor = null) {
  const sheetClass = actor?.sheet?.constructor;
  patchSharedBastionLevelMethods(sheetClass);
  const prototype = sheetClass?.prototype;
  if (!prototype?._prepareTabsContext || patchedSheetClasses.has(sheetClass)) return;

  const original = prototype._prepareTabsContext;
  const parentPrepareTabs = Object.getPrototypeOf(prototype)?._prepareTabsContext;
  patchedSheetClasses.add(sheetClass);

  prototype._prepareTabsContext = async function(context, options) {
    const actor = this.actor ?? this.document;
    const sharedActor = getSharedBastionActorSync(actor);
    const sharedBastionEnabled = Boolean(sharedActor)
      && canViewActorVentures(sharedActor, game.user, "LIMITED");
    const hasBastionAccess = isSharedBastionActor(actor)
      ? hasActorBastionLevel(actor)
      : (sharedBastionEnabled ? hasActorBastionLevel(sharedActor) : hasActorBastionLevel(actor));
    const forceBastionTab = Boolean(actor?.type === "character")
      && Boolean(game.settings.get("dnd5e", "bastionConfiguration")?.enabled)
      && hasBastionAccess
      && (
        isSharedBastionActor(actor)
        || (
          actor?.documentName === "Actor"
          && !isSharedBastionActor(actor)
          && sharedBastionEnabled
        )
      )
      && (typeof parentPrepareTabs === "function");

    if (!forceBastionTab) return original.call(this, context, options);
    return parentPrepareTabs.call(this, context, options);
  };
}

function getCharacterSheetClassConfig() {
  const sheetConfig = foundry.applications?.apps?.DocumentSheetConfig;
  const classes = CONFIG?.Actor?.sheetClasses?.character ?? {};
  const { defaultClass } = sheetConfig?.getSheetClassesForSubType?.("Actor", "character") ?? {};
  const configured = defaultClass && defaultClass !== SHARED_BASTION_SHEET_CLASS_ID ? defaultClass : "";
  return {
    classes,
    defaultClass: configured,
    baseClass: classes[configured]?.cls ?? DocumentSheetV2
  };
}

function getApplicationWindowRoot(sheet, root) {
  return sheet?.element?.closest?.(".app, .application, .window-app")
    ?? root?.closest?.(".app, .application, .window-app")
    ?? sheet?.element
    ?? root
    ?? null;
}

function fitSharedBastionSheetToViewport(sheet, root = null) {
  const windowRoot = getApplicationWindowRoot(sheet, root);
  root = windowRoot ?? sheet?.element;
  if (!root || root.classList?.contains("minimized") || root.classList?.contains("minimizing") || root.classList?.contains("maximizing")) return;

  const viewportHeight = Number(globalThis.window?.innerHeight ?? 0);
  if (!viewportHeight) return;

  const availableHeight = Math.max(320, viewportHeight - 32);
  root.style.maxHeight = `${availableHeight}px`;

  const currentHeight = Number(sheet.position?.height ?? root.offsetHeight ?? 0);
  const nextHeight = currentHeight ? Math.min(currentHeight, availableHeight) : availableHeight;
  const currentTop = Number.isFinite(sheet.position?.top)
    ? sheet.position.top
    : Number.parseFloat(root.style.top);
  const nextPosition = { height: nextHeight };

  if (Number.isFinite(currentTop) && currentTop + nextHeight > viewportHeight - 16) {
    nextPosition.top = Math.max(16, viewportHeight - nextHeight - 16);
  }

  if (typeof sheet.setPosition === "function") sheet.setPosition(nextPosition);
  else root.style.height = `${nextHeight}px`;
}

function createSharedBastionActorSheetClass(BaseSheetClass) {
  class SharedBastionActorSheet extends BaseSheetClass {
    constructor(options = {}) {
      super(options);
      this.tabGroups = { ...(this.tabGroups ?? {}), primary: "bastion" };
    }

    _configureRenderOptions(options) {
      super._configureRenderOptions?.(options);
      if (isSharedBastionActor(this.document ?? this.actor)) {
        this.tabGroups.primary = "bastion";
      }
    }

    _configureRenderParts(options) {
      const parts = super._configureRenderParts?.(options) ?? {};
      if (!isSharedBastionActor(this.document ?? this.actor)) return parts;
      if (!Object.prototype.hasOwnProperty.call(parts, "bastion")) return parts;

      for (const partId of Object.keys(parts)) {
        if (!["bastion"].includes(partId)) delete parts[partId];
      }
      return parts;
    }

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      if (!isSharedBastionActor(this.document ?? this.actor)) return context;

      this.tabGroups.primary = "bastion";
      context.indySharedBastionSheet = true;
      if (context.tabs && !Array.isArray(context.tabs)) {
        const bastion = context.tabs.bastion ?? {
          id: "bastion",
          group: "primary",
          icon: "fas fa-chess-rook",
          label: "DND5E.Bastion.Label"
        };
        context.tabs = {
          bastion: {
            ...bastion,
            active: true,
            cssClass: "active"
          }
        };
      }
      return context;
    }

    _getTabs() {
      const tabs = super._getTabs?.() ?? {};
      if (!isSharedBastionActor(this.document ?? this.actor)) return tabs;

      const bastion = tabs.bastion ?? {
        id: "bastion",
        group: "primary",
        icon: "fas fa-chess-rook",
        label: "DND5E.Bastion.Label"
      };
      return {
        bastion: {
          ...bastion,
          active: true,
          cssClass: "active"
        }
      };
    }

    _renderAttunement() {}

    _renderSpellbook() {}

    async _onRender(context, options) {
      await super._onRender?.(context, options);
      markSharedBastionOnlySheet(this, this.element);
      Hooks.callAll(`${MODULE_ID}.renderSharedBastionSheet`, this, this.element);
      fitSharedBastionSheetToViewport(this, this.element);
      globalThis.window?.setTimeout?.(() => fitSharedBastionSheetToViewport(this, this.element), 0);
    }
  }

  const defaultOptions = foundry.utils.mergeObject(BaseSheetClass.DEFAULT_OPTIONS ?? {}, {
    position: {
      width: 900,
      height: 900
    }
  }, {
    inplace: false,
    recursive: true,
    insertKeys: true
  });
  defaultOptions.classes = Array.from(new Set([
    ...(BaseSheetClass.DEFAULT_OPTIONS?.classes ?? []),
    "indy-shared-bastion-sheet",
    "titlebar"
  ]));
  SharedBastionActorSheet.DEFAULT_OPTIONS = defaultOptions;

  return SharedBastionActorSheet;
}

function registerSharedBastionActorSheet() {
  const sheetConfig = foundry.applications?.apps?.DocumentSheetConfig;
  if (!sheetConfig?.registerSheet || !CONFIG?.Actor?.sheetClasses) return null;

  const { baseClass } = getCharacterSheetClassConfig();
  if (!baseClass) return null;
  patchSharedBastionLevelMethods(baseClass);

  if (!sharedBastionActorSheetClass || Object.getPrototypeOf(sharedBastionActorSheetClass) !== baseClass) {
    sharedBastionActorSheetClass = createSharedBastionActorSheetClass(baseClass);
  }
  patchSharedBastionLevelMethods(sharedBastionActorSheetClass);

  sheetConfig.registerSheet(Actor, MODULE_ID, sharedBastionActorSheetClass, {
    types: ["character"],
    label: "INDYVENTURES.SharedBastion.SheetClass",
    makeDefault: false,
    canBeDefault: false,
    canConfigure: true
  });
  sharedBastionActorSheetRegistered = true;
  return sharedBastionActorSheetClass;
}

async function ensureSharedBastionActorSheet(actor = null) {
  if (!game.user?.isGM) return;
  if (!sharedBastionActorSheetRegistered) registerSharedBastionActorSheet();

  const sharedActor = actor ?? await getSharedBastionActor();
  if (!sharedActor || !isSharedBastionActor(sharedActor)) return;

  const current = sharedActor.getFlag("core", "sheetClass") ?? "";
  if (current === SHARED_BASTION_SHEET_CLASS_ID || sharedActor.getFlag(MODULE_ID, "previousSheet")) return;

  moduleLog("Assigning shared bastion actor sheet", {
    actor: sharedActor.name,
    actorUuid: sharedActor.uuid,
    sheetClass: SHARED_BASTION_SHEET_CLASS_ID
  });
  await sharedActor.update({
    "flags.indy-ventures.previousSheet": { id: current },
    "flags.core.sheetClass": SHARED_BASTION_SHEET_CLASS_ID
  });
}

function getBastionMinimumLevel() {
  const advancement = CONFIG?.DND5E?.facilities?.advancement ?? {};
  const levels = [
    ...Object.keys(advancement.basic ?? {}),
    ...Object.keys(advancement.special ?? {})
  ]
    .map(level => Number(level))
    .filter(level => Number.isInteger(level) && level > 0);
  return levels.length ? Math.min(...levels) : 5;
}

function hasActorBastionLevel(actor) {
  const level = getActorBastionLevel(actor);
  return level >= getBastionMinimumLevel();
}

function applyTemporarySharedBastionLevel(actor) {
  const level = getSharedBastionLevel(actor);
  const details = actor?.system?.details;
  if (!level || !details) return null;

  const previous = details.level;
  try {
    details.level = level;
  } catch (error) {
    return null;
  }

  return () => {
    try {
      details.level = previous;
    } catch (error) {
      // Leave the temporary value in place if the system rejects restoration.
    }
  };
}

function bindSharedBastionLevelEvents(sheet, root) {
  const actor = sheet?.document ?? sheet?.actor;
  if (!isSharedBastionActor(actor) || !root || root.dataset.indySharedBastionLevelEvents === "1") return;
  root.dataset.indySharedBastionLevelEvents = "1";

  root.addEventListener("click", event => {
    const target = event.target?.closest?.("[data-action='findItem'][data-item-type='facility']");
    if (!target) return;
    const restore = applyTemporarySharedBastionLevel(actor);
    facilitySearchHost = actor;
    window.setTimeout(() => {
      facilitySearchHost = null;
      restore?.();
    }, 0);
  }, { capture: true });
}

function patchSharedBastionFindItemAction(prototype) {
  if (!prototype) return;
  for (const methodName of ["_onFindItem", "_findItem", "findItem"]) {
    const original = prototype[methodName];
    if (typeof original !== "function" || original._indySharedBastionFakeLevelPatched) continue;
    prototype[methodName] = async function(...args) {
      return withTemporarySharedBastionLevelAsync(this, () => original.apply(this, args));
    };
    prototype[methodName]._indySharedBastionFakeLevelPatched = true;
  }
}

function getSharedBastionLevelPanel(root) {
  return root.querySelector('.tab[data-tab="bastion"], .tidy-tab.bastion, [data-tab-contents-for="bastion"]')
    ?? root.querySelector(".tab-body")
    ?? root;
}

function getModeStateFromPrimitive(value) {
  if (value === true) return true;
  if (value === false || value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (value === 2) return true;
    if (value === 1) return false;
  }
  const text = String(value).trim().toLowerCase();
  if (text === "2") return true;
  if (text === "1") return false;
  if (["edit", "editing", "editmode", "edit-mode", "sheetedit", "sheet-edit", "unlocked"].includes(text)) return true;
  if (["play", "playing", "playmode", "play-mode", "sheetplay", "sheet-play", "locked", "view", "viewing"].includes(text)) return false;
  return null;
}

function inferEditModeFromValue(value, seen = new WeakSet()) {
  const primitive = getModeStateFromPrimitive(value);
  if (primitive !== null) return primitive;
  if (!value || (typeof value !== "object")) return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const entry of value) {
      const result = inferEditModeFromValue(entry, seen);
      if (result !== null) return result;
    }
    return null;
  }

  if ((typeof value.get === "function") && (value.get.length === 0)) {
    try {
      const result = inferEditModeFromValue(value.get(), seen);
      if (result !== null) return result;
    } catch (error) {
      // Some store-like objects expose get methods that require arguments.
    }
  }

  for (const key of ["value", "current", "mode", "sheetMode", "editMode", "state", "detail"]) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      const result = inferEditModeFromValue(value[key], seen);
      if (result !== null) return result;
    }
  }
  return null;
}

function updateSharedBastionSheetModeFromValues(sheet, values) {
  const editMode = inferEditModeFromValue(values);
  if (editMode === null) return;
  sharedBastionSheetModes.set(sheet, editMode);
}

function summarizeModeValue(value) {
  const state = getObjectStateValue(value);
  return {
    rawType: typeof value,
    rawConstructor: value?.constructor?.name ?? "",
    rawString: (typeof value === "object") ? "" : String(value),
    state,
    edit: inferEditModeFromValue(value)
  };
}

function summarizeModeValues(values) {
  return values.map(value => summarizeModeValue(value));
}

function getObjectStateValue(value, seen = new WeakSet()) {
  if (!value || (typeof value !== "object")) return value;
  if (seen.has(value)) return null;
  seen.add(value);

  if ((typeof value.get === "function") && (value.get.length === 0)) {
    try {
      const result = value.get();
      if (result !== value) return getObjectStateValue(result, seen);
    } catch (error) {
      // Some store-like objects expose get methods that require arguments.
    }
  }

  for (const key of ["value", "current", "mode", "sheetMode", "editMode", "state"]) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      const result = getObjectStateValue(value[key], seen);
      if (result !== null && result !== undefined) return result;
    }
  }
  return null;
}

function summarizeSheetModeCandidate(label, value) {
  const state = getObjectStateValue(value);
  return {
    label,
    rawType: typeof value,
    rawConstructor: value?.constructor?.name ?? "",
    rawString: (typeof value === "object") ? "" : String(value),
    state,
    stateType: typeof state,
    edit: isEditModeStateValue(state)
  };
}

function isEditModeStateValue(state) {
  if (state === true) return true;
  if (state === 2) return true;
  if (state === false || state === 1 || state === null || state === undefined) return false;
  return ["edit", "editing", "editmode", "edit-mode", "sheetedit", "sheet-edit", "unlocked"]
    .includes(String(state).trim().toLowerCase());
}

function isEditModeState(value) {
  const state = getObjectStateValue(value);
  return isEditModeStateValue(state);
}

function getSheetModeCandidates(sheet) {
  return [
    ["sheet.editMode", sheet?.editMode],
    ["sheet._editMode", sheet?._editMode],
    ["sheet.mode", sheet?.mode],
    ["sheet._mode", sheet?._mode],
    ["sheet.sheetMode", sheet?.sheetMode],
    ["sheet._sheetMode", sheet?._sheetMode],
    ["sheet.currentSheetMode", sheet?.currentSheetMode],
    ["sheet.options.editMode", sheet?.options?.editMode],
    ["sheet.options.mode", sheet?.options?.mode],
    ["sheet.options.sheetMode", sheet?.options?.sheetMode],
    ["sheet.state.editMode", sheet?.state?.editMode],
    ["sheet.state.mode", sheet?.state?.mode],
    ["sheet.state.sheetMode", sheet?.state?.sheetMode],
    ["sheet.reactive.editMode", sheet?.reactive?.editMode],
    ["sheet.reactive.mode", sheet?.reactive?.mode],
    ["sheet.reactive.sheetMode", sheet?.reactive?.sheetMode],
    ["sheet.context.editMode", sheet?.context?.editMode],
    ["sheet.context.mode", sheet?.context?.mode],
    ["sheet.context.sheetMode", sheet?.context?.sheetMode]
  ];
}

function getSharedBastionSheetModeDebug(sheet) {
  return getSheetModeCandidates(sheet)
    .map(([label, value]) => summarizeSheetModeCandidate(label, value))
    .filter(candidate => candidate.state !== undefined || candidate.rawString || candidate.rawConstructor);
}

export function isSharedBastionSheetInEditMode(sheet) {
  if (sharedBastionSheetModes.has(sheet)) return sharedBastionSheetModes.get(sheet) === true;
  return getSheetModeCandidates(sheet).some(([, value]) => isEditModeState(value));
}

async function saveSharedBastionLevel(actor, input) {
  if(registry())return;
  if (!game.user?.isGM || !isSharedBastionActor(actor)) return;
  const level = normalizeBastionLevel(input?.value, getBastionMinimumLevel(), getBastionMinimumLevel());
  if (!level) return;

  input.value = String(level);
  input.disabled = true;
  try {
    await actor.setFlag(MODULE_ID, SHARED_BASTION_LEVEL_FLAG, level);
    ui.notifications.info("INDYVENTURES.SharedBastion.BastionLevelSaved", { localize: true });
  } finally {
    input.disabled = false;
  }
}

function renderSharedBastionLevelControl(sheet, root) {
  const actor = sheet?.document ?? sheet?.actor;
  if (!game.user?.isGM || !isSharedBastionActor(actor) || !root) return;

  const existing = root.querySelector("[data-indy-shared-bastion-level]");
  const editMode = isSharedBastionSheetInEditMode(sheet);
  moduleLog("Shared bastion level control visibility check", {
    actor: actor.name,
    sheetClass: sheet?.constructor?.name ?? "",
    editMode,
    storedMode: sharedBastionSheetModes.has(sheet) ? sharedBastionSheetModes.get(sheet) : null,
    existing: Boolean(existing),
    candidates: getSharedBastionSheetModeDebug(sheet),
    candidatesJson: JSON.stringify(getSharedBastionSheetModeDebug(sheet))
  });

  if (!editMode) {
    if (existing) moduleLog("Removing shared bastion level control because sheet is not in edit mode", {
      actor: actor.name,
      sheetClass: sheet?.constructor?.name ?? ""
    });
    existing?.remove();
    return;
  }

  const panel = getSharedBastionLevelPanel(root);
  if (existing) {
    moduleLog("Shared bastion level control already present", {
      actor: actor.name,
      sheetClass: sheet?.constructor?.name ?? ""
    });
    return;
  }

  const doc = root.ownerDocument;
  if(registry()){
    const button=doc.createElement("button");
    button.type="button";
    button.dataset.indySharedBastionLevel="1";
    button.innerText="Manage bastion · Level "+getSharedBastionLevel(actor);
    button.addEventListener("click",()=>openManager(actor.uuid));
    panel?.prepend(button);
    return;
  }
  const form = doc.createElement("form");
  form.classList.add("indy-shared-bastion-level");
  form.dataset.indySharedBastionLevel = "1";

  const label = doc.createElement("label");
  label.textContent = game.i18n.localize("INDYVENTURES.SharedBastion.BastionLevel");

  const input = doc.createElement("input");
  input.type = "number";
  input.name = "bastionLevel";
  input.min = String(getBastionMinimumLevel());
  input.max = String(getBastionMaximumLevel());
  input.step = "1";
  input.value = String(Math.max(getSharedBastionLevel(actor) || 0, getBastionMinimumLevel()));
  input.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.BastionLevelHint");

  const button = doc.createElement("button");
  button.type = "submit";
  button.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.BastionLevelSave");
  button.setAttribute("aria-label", game.i18n.localize("INDYVENTURES.SharedBastion.BastionLevelSave"));
  const icon = doc.createElement("i");
  icon.classList.add("fas", "fa-save");
  icon.setAttribute("inert", "");
  button.append(icon);

  form.append(label, input, button);
  form.addEventListener("submit", event => {
    event.preventDefault();
    saveSharedBastionLevel(actor, input);
  });

  panel.prepend(form);
  moduleLog("Inserted shared bastion level control", {
    actor: actor.name,
    sheetClass: sheet?.constructor?.name ?? "",
    level: input.value
  });
}

function isTidySheetRoot(root) {
  return Boolean(root?.classList?.contains("tidy5e-sheet")
    || root?.closest?.(".tidy5e-sheet")
    || root?.querySelector?.(".tidy-tabs"));
}

function markSharedBastionOnlySheet(sheet, html) {
  const actor = sheet?.document ?? sheet?.actor;
  if (!isSharedBastionActor(actor)) return;
  if (actor.getFlag?.("core", "sheetClass") !== SHARED_BASTION_SHEET_CLASS_ID) return;

  const root = resolveHtmlRoot(sheet, html);
  if (!root) return;
  root.classList.add("indy-shared-bastion-sheet");
  const windowRoot = getApplicationWindowRoot(sheet, root);
  windowRoot?.classList?.add("indy-shared-bastion-sheet", "titlebar");
  if (isTidySheetRoot(root)) {
    root.classList.add("indy-tidy-shared-bastion-sheet");
    root.querySelector(".tidy5e-sheet")?.classList.add("indy-tidy-shared-bastion-sheet");
  }
  if (sheet?.tabGroups) sheet.tabGroups.primary = "bastion";
  bindSharedBastionLevelEvents(sheet, root);

  for (const tab of root.querySelectorAll('[data-tab="bastion"], [data-tab-id="bastion"]')) {
    tab.classList.add("active");
    tab.setAttribute("aria-selected", "true");
  }
  for (const panel of root.querySelectorAll('.tab[data-tab="bastion"], .tidy-tab.bastion, [data-tab-contents-for="bastion"]')) {
    panel.classList.add("active");
    panel.removeAttribute("hidden");
  }
  renderSharedBastionLevelControl(sheet, root);
}

function bindSharedBastionTab(sheet, html) {
  const actor = sheet?.document ?? sheet?.actor;
  if (!actor || actor.documentName !== "Actor" || actor.type !== "character") return;
  if (!game.settings.get("dnd5e", "bastionConfiguration")?.enabled) return;
  if (isSharedBastionActor(actor)) return;
  const sharedActor = getSharedBastionActorSync(actor);
  const root = resolveHtmlRoot(sheet, html);
  if (!root) return;
  const access=sharedActor && canViewActorVentures(sharedActor,game.user,"LIMITED");
  for(const el of root.querySelectorAll('[data-tab="bastion"], [data-tab-id="bastion"], .tidy-tab.bastion')){
    const tab=el.closest("nav, .tabs, [data-application-part='tabs'], [role='tablist']");
    if(sleeping(actor)&&(!tab||!access)){
      el.dataset.ivPaused="1";
      el.hidden=true;
    }else if(el.dataset.ivPaused){
      delete el.dataset.ivPaused;
      el.hidden=false;
    }
    if(!access && el.ivOpen){
      el.removeEventListener("click",el.ivOpen,true);
      delete el.ivOpen;
      delete el.dataset.indySharedBastionTab;
    }
  }
  if(!access)return;
  const tidy = isTidySheetRoot(root);
  if (!hasActorBastionLevel(actor) && !hasActorBastionLevel(sharedActor)) {
    if (tidy) removeTidyBastionTabs(root);
    return;
  }
  if (tidy) replaceTidySharedBastionTab(root);

  for (const tab of root.querySelectorAll('[data-tab="bastion"], [data-tab-id="bastion"]')) {
    if (!tab.closest("nav, .tabs, [data-application-part='tabs'], [role='tablist']")) continue;
    if (tab.dataset.indySharedBastionTab === "1") continue;
    tab.dataset.indySharedBastionTab = "1";
    tab.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.OpenTooltip");
    tab.title = game.i18n.localize("INDYVENTURES.SharedBastion.OpenTooltip");
    tab.ivOpen = event => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      openSharedBastionSheet(actor.uuid);
    };
    tab.addEventListener("click",tab.ivOpen,true);
  }
}

function createTidySharedBastionTab(doc, existing = null) {
  const tab = doc.createElement("a");
  const existingClasses = Array.from(existing?.classList ?? []);
  tab.classList.add(...(existingClasses.length ? existingClasses : ["tab-option"]));
  tab.classList.remove("active");
  tab.classList.add("indy-shared-bastion-tidy-tab");
  tab.dataset.tabId = "bastion";
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", "false");
  tab.setAttribute("tabindex", existing?.getAttribute("tabindex") ?? "-1");
  tab.title = game.i18n.localize("INDYVENTURES.SharedBastion.OpenTooltip");
  tab.dataset.tooltip = game.i18n.localize("INDYVENTURES.SharedBastion.OpenTooltip");

  const icon = doc.createElement("i");
  icon.classList.add("tab-icon", "fa-solid", "fa-house-turret");
  const label = doc.createElement("span");
  label.classList.add("tab-title");
  label.textContent = game.i18n.localize("DND5E.Bastion.Label");
  tab.append(icon, " ", label);
  return tab;
}

function removeTidyBastionTabs(root) {
  for (const tab of root.querySelectorAll('[data-tab-id="bastion"]')) {
    tab.remove();
  }
}

function replaceTidySharedBastionTab(root) {
  const tabLists = Array.from(root.querySelectorAll('[role="tablist"], .tidy-tabs'));
  const nav = tabLists.find(element => element.querySelector("[data-tab-id]"));
  if (!nav) return;

  const existingTabs = Array.from(nav.querySelectorAll('[data-tab-id="bastion"]'));
  const existing = existingTabs.find(tab => !tab.classList.contains("indy-shared-bastion-tidy-tab")) ?? existingTabs[0] ?? null;
  const tab = createTidySharedBastionTab(root.ownerDocument, existing);
  if (existing) {
    existing.replaceWith(tab);
    for (const duplicate of existingTabs) {
      if (duplicate !== existing && duplicate.isConnected) duplicate.remove();
    }
    return;
  }

  const anchor = nav.querySelector('[data-tab-id="features"], [data-tab-id="biography"], [data-tab-id="actions"]');
  if (anchor?.after) anchor.after(tab);
  else nav.append(tab);
}

function resolveHtmlRoot(sheet, html) {
  if (html instanceof HTMLElement) return html;
  if (Array.isArray(html) && (html[0] instanceof HTMLElement)) return html[0];
  if (html?.jquery && (html[0] instanceof HTMLElement)) return html[0];
  if (sheet?.element instanceof HTMLElement) return sheet.element;
  return null;
}

export async function openSharedBastionSheet(source) {
  const actor = await getSharedBastionActor(source);
  if (!actor) {
    ui.notifications.warn("INDYVENTURES.SharedBastion.ActorMissing", { localize: true });
    return;
  }
  if (!canViewActorVentures(actor)||!actor.testUserPermission(game.user, "LIMITED")) {
    ui.notifications.warn("INDYVENTURES.SharedBastion.NoViewPermission", { localize: true });
    return;
  }

  if(source!==actor.uuid)openedBy.set(actor,source);
  else openedBy.delete(actor);
  patchSharedBastionSheetTabs(actor);
  await ensureSharedBastionActorSheet(actor);
  const sheet = actor.sheet;
  if (!sheet?.render) return;
  if (sheet.tabGroups) sheet.tabGroups.primary = "bastion";

  try {
    await sheet.render({ force: true });
  } catch (error) {
    sheet.render(true);
  }
}

export function availableSites(r){
  const actors=characters();
  for(const site of Object.values(r.sites)){
    if(!actors.has(site.host)||site.members.some(id=>!actors.has(id)))
      ui.notifications.warn("Missing actor at "+site.host+". Review the roster.");
  }
  return Array.from(actors.values()).filter(actor=>{
    const site=r.sites[actor.uuid];
    return site ? site.members.every(id=>actors.has(id)) :
      !sleeping(actor,r) && actor.system.isCharacter && actor.itemTypes.facility.length;
  }).map(actor=>actor.uuid);
}

export async function advanceSites(selected=null,resume=null){
  const r=registry(), store=bastionStore();
  if(!r||!store.primary())throw Error("The active GM must advance bastions.");
  const eligible=availableSites(r);
  const ids=selectSites(r,eligible,selected);
  if(!resume&&!ids.length)return;
  const duration=globalThis.dnd5e?.settings?.calendarConfig?.enabled?0:
    (game.settings.get("dnd5e","bastionConfiguration")?.duration??7);
  const batch=resume??{id:foundry.utils.randomID(),revision:r.revision,selected:ids,duration};
  const native=game.dnd5e?.bastion;
  if(!patchedBastions.has(native))throw Error("Unsupported native bastion advance.");
  store.history=async()=>{
    if(game.settings.settings?.has("dnd5e.bastionTurns")===false)return;
    const history=game.settings.get("dnd5e","bastionTurns");
    if(Array.isArray(history)){
      await game.settings.set("dnd5e","bastionTurns",[...history,game.time.worldTime]);
      if(game.settings.get("dnd5e","bastionTurns").length!==history.length+1)throw Error("Check turn history.");
    }
  };
  store.native=async host=>{
    if(!eligible.includes(host))throw Error("Missing actor. Check roster.");
    const actor=store.actors.get(host);
    let summary;
    const hook=Hooks.on("createChatMessage",message=>{
      if(message.getFlag(MODULE_ID,"managedBatch")===batch.id&&message.speaker?.actor===actor.id)summary=message;
    });
    try{
      const result=await native.advanceAllFacilities(actor,{duration:batch.duration,indyBatch:batch.id});
      const message=result?.message??summary;
      if(!message||message.getFlag(MODULE_ID,"managedBatch")!==batch.id)throw Error("Check native turn message.");
      return message;
    }finally{Hooks.off("createChatMessage",hook)}
  };
  store.process=async(host,message)=>{
    const {processActorVenturesFromBastionMessage}=await import("./engine.js");
    await processActorVenturesFromBastionMessage(message);
    if(game.settings.get(MODULE_ID,SETTINGS.integrateBastion)&&!message.getFlag(MODULE_ID,"processed"))throw Error("Review the incomplete turn message.");
  };
  const report=await advance(store,batch);
  if(report.uncertain.length||report.failed.length)ui.notifications.warn("Review incomplete turns in Shared Bastions before advancing.");
  return report;
}

function patchDndBastionAdvance() {
  const bastion = game.dnd5e?.bastion;
  if (!bastion?.advanceAllBastions || !bastion.advanceAllFacilities || patchedBastions.has(bastion)) return;
  patchedBastions.add(bastion);
  const advanceAll = bastion.advanceAllBastions.bind(bastion);
  const advanceOne = bastion.advanceAllFacilities.bind(bastion);
  let batchId;

  // 6.x calendar completion and true turns otherwise produce indistinguishable messages.
  // Stamp on the creating client before dispatch so the processing GM sees the same context.
  bastion.advanceAllFacilities = function(actor, options = {}, ...rest) {
    const batch = options.indyBatch ?? batchId;
    return withFacilityVentureLock("native:" + actor.uuid, async () => {
      const r=registry();
      if (sleeping(actor,r) || (r?.sites[actor.uuid]?.members.length===0 && !batch)) {
        return {message:undefined,updates:[]};
      }
      const hook = Hooks.on("preCreateChatMessage", message => {
        const typed = message.type === "bastionTurn";
        if (!typed && !message.getFlag?.("dnd5e", "bastion")) return;
        if (message.speaker?.actor !== actor.id) return;
        message.updateSource({
          "flags.indy-ventures.calendarOnly": options.turn === false,
          "flags.indy-ventures.managedBatch": options.indyBatch??null,
          "flags.indy-ventures.batchId": batch ?? foundry.utils.randomID()
        });
      });
      try {
        return await advanceOne(actor, options, ...rest);
      } finally {
        Hooks.off("preCreateChatMessage", hook);
      }
    });
  };

  bastion.advanceAllBastions = function(...args) {
    return withFacilityVentureLock("native-batch", async () => {
      if(pendingMigration())return ui.notifications.warn("Finish the current migration in Shared Bastions first.");
      if(registry()?.defaults.ask)return askAdvance(true);
      if(registry())return advanceSites();
      const config = getSharedBastionConfig();
      batchId = foundry.utils.randomID();
      try {
        if (!config.enabled || !config.limitGlobalAdvance) return await advanceAll(...args);
        const actor = await getSharedBastionActor();
        if (!actor || actor.type !== "character") {
          ui.notifications.warn("INDYVENTURES.SharedBastion.ActorMissing", { localize: true });
          return;
        }
        const { duration = 7 } = game.settings.get("dnd5e", "bastionConfiguration") ?? {};
        const result = await bastion.advanceAllFacilities(actor, { duration });
        const supported = game.settings.settings?.has("dnd5e.bastionTurns") ?? true;
        const history = supported && game.settings.get("dnd5e", "bastionTurns");
        if (Array.isArray(history)) await game.settings.set("dnd5e", "bastionTurns", [...history, game.time.worldTime]);
        return result;
      } finally {
        batchId = undefined;
      }
    });
  };
}

function isFacilityBrowserSelectOptions(options) {
  const locked = options?.filters?.locked;
  if (!locked) return false;
  const types = locked.types;
  if (types instanceof Set && types.has("facility")) return true;
  if (Array.isArray(types) && types.includes("facility")) return true;
  return Boolean(locked.additional?.type?.basic || locked.additional?.type?.special);
}

function patchDndFacilityBrowserLevel() {
  const browser = globalThis.dnd5e?.applications?.CompendiumBrowser;
  if (!browser?.selectOne || dndFacilityBrowserPatched) return;
  dndFacilityBrowserPatched = true;

  const original = browser.selectOne.bind(browser);
  browser.selectOne = async function(options = {}, ...args) {
    if (facilitySearchHost && isFacilityBrowserSelectOptions(options)) {
      const actor = facilitySearchHost;
      const level = getSharedBastionLevel(actor);
      const current = Number(options.filters?.locked?.additional?.level?.max ?? 0);
      if (actor && level !== current) {
        foundry.utils.setProperty(options, "filters.locked.additional.level.max", level);
        moduleLog("Adjusted D&D facility browser level filter for shared bastion", {
          actor: actor.name,
          current,
          level,
          filters: options.filters
        });
      }
    }
    return original(options, ...args);
  };
}

export function bastionStore(){
  const store=worldStore(()=>game.user?.isGM&&game.user.id===getPrimaryGmUser()?.id);
  store.users=game.users;
  store.legacy=getSharedBastionConfig();
  return store;
}
export async function refreshRosterLevels(){
  const store=bastionStore();
  if(!store.primary() || !registry())return;
  await exclusive(async()=>{
    const r=registry();
    if(Object.values(store.read("operations")??{}).some(op=>op.stage!=="done"&&op.blocked?.length))return;
    if(recalculate(r,store.actors))await saveRegistry(store,r);
  });
}
export function guardFacility(item){
  if(item.type!=="facility"||!item.actor||!registry())return;
  const actor=item.actor;
  if(sleeping(actor))return false;
  if(!isSharedBastionActor(actor)||game.user.isGM)return;
  if(!canManageActorVentures(actor))return false;
  if((isIndyVentureFacility(item)||item.getFlag(MODULE_ID,"permissions"))&&!canManageFacilityVenture(item))return false;
}
async function finishMigrationReceipt(){
  const store=bastionStore();
  if(store.primary() && registry() && pendingMigration()){
    await commitMigration(store,null);
    redrawBastions();
  }
}
export function registerSharedBastionHooks() {
  Hooks.on("userConnected",async()=>{
    if(game.ready && pendingMigration() && registry()){
      await finishMigrationReceipt();
      await refreshSites();
    }
  });
  for(const event of ["preCreateItem","preUpdateItem","preDeleteItem"])Hooks.on(event,guardFacility);
  Hooks.on("updateActor",(actor,change)=>{
    if (change.ownership) syncSharedBastionActorOwnership();
    if (change.system) refreshRosterLevels();
  });
  for(const hook of ["createItem","updateItem","deleteItem"]){
    Hooks.on(hook,item=>{if(item.type==="class")refreshRosterLevels()});
  }
  const onActorSheetRender = (sheet, html) => {
    markSharedBastionOnlySheet(sheet, html);
    bindSharedBastionTab(sheet, html);
  };
  Hooks.on("renderApplicationV2", onActorSheetRender);
  Hooks.on("renderActorSheet", onActorSheetRender);
  Hooks.on("renderActorSheet5e", onActorSheetRender);
  Hooks.on("renderCharacterActorSheet", onActorSheetRender);
  Hooks.on("dnd5e.renderActorSheet", onActorSheetRender);
  Hooks.on("tidy5e-sheet.renderActorSheet", onActorSheetRender);

  Hooks.on("createUser", () => syncSharedBastionActorOwnership());
  Hooks.on("deleteUser", () => syncSharedBastionActorOwnership());
}

export function redrawBastions(){
  if(!game.ready)return;
  for(const actor of characters().values()){
    if(isSharedBastionActor(actor)||sleeping(actor))patchSharedBastionSheetTabs(actor);
    for(const app of Object.values(actor.apps??{})){
      if(app.rendered)app.render(false);
    }
  }
}
export async function refreshSites(){
  const r=registry();
  if(!r)return;
  const actors=characters();
  for(const site of Object.values(r.sites)){
    const actor=actors.get(site.host);
    if(!actor)continue;
    if(bastionStore().primary())await ensureSharedBastionActorSheet(actor);
    patchSharedBastionSheetTabs(actor);
    for(const id of site.members)patchSharedBastionSheetTabs(actors.get(id));
  }
  await syncSharedBastionActorOwnership();
}
export async function initializeSharedBastion() {
  applySharedBastionFacilitySlots();
  registerSharedBastionActorSheet();
  patchDndBastionAdvance();
  patchDndFacilityBrowserLevel();
  if(registry()){
    await finishMigrationReceipt();
    await refreshSites();
    return refreshRosterLevels();
  }
  if(getSharedBastionConfig().enabled){
    try{await migrateLegacy()}catch(error){ui.notifications.error(error.message)}
    if(registry())return;
  }
  const actor = await getSharedBastionActor();
  patchSharedBastionSheetTabs(actor);
  if(getSharedBastionConfig().enabled)return;
  await syncSharedBastionActorOwnership();
}
