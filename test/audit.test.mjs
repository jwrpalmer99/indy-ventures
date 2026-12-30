import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerHooks } from "node:module";
const root = pathToFileURL(path.resolve(".", "scripts") + path.sep).href;
const expose = {
  "standard-boons.js":
    "startBoon,collectBoon,cancelBoon,saveActorTotal,getActorData",
  "engine.js":
    "postVentureSummary,prepareSingleVentureTurn,processSingleVenture,createCoverageWallet,requestUserRoll,onRollResponse,requestCoverageDecisionFromOwner",
  "shared-bastion.js": "patchDndBastionAdvance,ensureSharedBastionActorSheet",
  "chat.js": "executePurchaseBoon,executeClaimTreasury,requestUserRoll",
  "sheet.js": "buildBoonLine,enforceSharedFacilityUpdateLimit",
};
registerHooks({
  load(url, context, next) {
    if (!url.startsWith(root)) return next(url, context);
    const names = expose[url.split("/").pop()];
    return {
      format: "module",
      shortCircuit: true,
      source:
        fs.readFileSync(new URL(url), "utf8") +
        (names ? "\nexport {" + names + "};" : ""),
    };
  },
});
const get = (o, p) => p.split(".").reduce((v, k) => v?.[k], o);
function set(o, p, v) {
  let keys = p.split("."),
    k = keys.pop();
  for (let i of keys) o = o[i] ??= {};
  o[k] = structuredClone(v);
}
let posts = [];
let seq = 0,
  cfg = {},
  records = new Map(),
  log = [];
globalThis.foundry = {
  applications: {
    api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (x) => x },
    handlebars: { renderTemplate: async () => "" },
  },
  data: { fields: {} },
  utils: {
    flattenObject: function flat(o, p = "") {
      return Object.assign(
        {},
        ...Object.entries(o).map(([k, v]) =>
          v && typeof v === "object" && !Array.isArray(v)
            ? flat(v, p + k + ".")
            : { [p + k]: v },
        ),
      );
    },
    deepClone: structuredClone,
    randomID: () => String(++seq),
    getProperty: get,
    setProperty: set,
    hasProperty: (o, p) => get(o, p) !== undefined,
    mergeObject: (a, b) =>
      Object.assign(structuredClone(a), structuredClone(b)),
  },
};
const listeners = new Map();
globalThis.Hooks = {
  on(name, fn) {
    listeners.set(name, fn);
  },
  once() {},
  off(name) {
    listeners.delete(name);
  },
};
globalThis.Roll = {
  create: () => ({
    evaluate: async () => ({ total: 4, toMessage: async () => {} }),
  }),
};

globalThis.ui = {
  notifications: { warn() {}, info() {}, error: console.error },
};
globalThis.CONFIG = { DND5E: { facilities: { advancement: {} } } };
globalThis.CONST = {
  DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 },
};
globalThis.fromUuid = async (id) => records.get(id);
globalThis.fromUuidSync = (id) => records.get(id);
globalThis.ChatMessage = {
  implementation: {
    getSpeaker: () => ({}),
    create: async (data) => posts.push(data),
  },
  getSpeaker: () => ({}),
};
let gm = { isGM: true, active: true, id: "gm" },
  player = { isGM: false, active: true, id: "player" };
globalThis.game = {
  system: { id: "dnd5e" },
  user: gm,
  time: { worldTime: 1200 },
  users: [gm, player],
  actors: Object.assign(new Map(), {
    filter(fn) {
      return [...this.values()].filter(fn);
    },
    [Symbol.iterator]() {
      return this.values();
    },
  }),
  i18n: { localize: (s) => s, format: (s) => s },
  settings: {
    get: (id, k) =>
      k === "sharedBastion"
        ? cfg
        : k === "bastionTurns"
          ? []
          : k === "integrateBastion",
    set: (_, k) => log.push(k),
  },
  dnd5e: {
    bastion: {
      advanceAllBastions: async () => log.push("ALL"),
      advanceAllFacilities: async (a) => log.push(a.uuid),
    },
  },
};
const load = (f) => import(root + f + ".js");
await load("main");
const createdHandler = listeners.get("createChatMessage");
const st = await load("standard-boons"),
  data = await load("standard-boons-data"),
  eng = await load("engine"),
  sh = await load("shared-bastion"),
  chat = await load("chat"),
  sheet = await load("sheet"),
  utils = await load("utils");

function doc(id, type = "Actor") {
  const d = {
    id,
    uuid: type + "." + id,
    documentName: type,
    name: id,
    flags: {},
    system: {},
    type: type === "Actor" ? "character" : "facility",
    effects: [],
    items: [],
    itemTypes: { facility: [] },
    getFlag(ns, k) {
      return this.flags[ns]?.[k];
    },
    updateSource(p) {
      for (const [k, v] of Object.entries(p)) set(this, k, v);
    },
    async unsetFlag(ns, k) {
      delete this.flags[ns][k];
    },
    async setFlag(ns, k, v) {
      await Promise.resolve();
      (this.flags[ns] ??= {})[k] = structuredClone(v);
    },
    async update(p) {
      for (let [k, v] of Object.entries(p)) set(this, k, v);
    },
    testUserPermission: () => true,
    getUserLevel: () => 3,
  };
  records.set(d.uuid, d);
  return d;
}
const ns = "indy-ventures",
  flag = "standardBoons";
function setup() {
  cfg = {};
  posts = [];
  log = [];
  game.actors.clear();
  records.clear();
  delete player.character;
  const a = doc("a");
  a.system.currency = { gp: 100 };
  game.actors.set("a", a);
  const f = ["one", "two"].map((id) => {
    const d = doc(id, "Item");
    d.actor = a;
    d.system.type = { value: "special" };
    d.flags[ns] = {
      [flag]: {
        boonsText: data.buildBoonLine({
          name: "Make",
          turns: 3,
          costGp: 20,
          rewardGp: 10,
        }),
      },
    };
    return d;
  });
  a.itemTypes.facility = f;
  a.items = f;
  a.items.get = (id) => f.find((i) => i.id === id);
  return [a, ...f];
}
const start = (f) =>
    st.startBoon(f, 0, "", gm, { delegate: false, notify: false }),
  active = (f) => f.getFlag(ns, flag).active;
const shared = (a) =>
  (cfg = {
    enabled: true,
    actorUuid: a.uuid,
    limitGlobalAdvance: true,
    defaultPermission: "OWNER",
  });
const venture = (f, treasury = 30) =>
  Object.assign(f.flags[ns], {
    config: { enabled: true, boonsText: "Gift | 5 | Test", gpPerPoint: 10 },
    state: { treasury, turnId: "new", boonPurchasesTurnId: "new" },
  });
function card(a, f, id = "new") {
  const m = doc("card", "ChatMessage");
  m.flags[ns] = {
    type: "ventureSummary",
    actorUuid: a.uuid,
    sourceMessageUuid: id,
    results: [{ facilityUuid: f.uuid, boons: [{ purchasedThisTurn: 0 }] }],
  };
  return m;
}
function check(name, expected, run) {
  test(name, async () => assert.deepEqual(await run(), expected));
}
check("zero limit", [null, null], async () => {
  const [a] = setup();
  await st.saveActorTotal(a, "0");
  return [a.getFlag(ns, flag).totalPerTurn, st.getActorData(a).totalPerTurn];
});
check("concurrent starts", [[true, false], 80, 1], async () => {
  const [a, f, g] = setup();
  const r = await Promise.all([start(f), start(g)]);
  return [
    r.map((x) => x.ok),
    data.currencyTotalCp(a.system.currency) / 100,
    a.getFlag(ns, flag).startedThisTurn,
  ];
});
check("sequential control", [true, false, 80], async () => {
  const [a, f, g] = setup();
  return [
    (await start(f)).ok,
    (await start(g)).ok,
    data.currencyTotalCp(a.system.currency) / 100,
  ];
});
check("cancellation", [false, 80], async () => {
  const [a, f] = setup();
  await start(f);
  await st.cancelBoon(f, active(f)[0].id);
  return [(await start(f)).ok, data.currencyTotalCp(a.system.currency) / 100];
});
check("calendar message", 3, async () => {
  const [a, f] = setup();
  await start(f);
  const m = doc("calendar", "ChatMessage");
  m.type = "bastionTurn";
  m.system = { orders: [{ id: "two", order: "craft" }] };
  m.getAssociatedActor = () => a;
  const original = game.dnd5e.bastion;
  const calendar = {
    ...original,
    advanceAllFacilities: async () => {
      m.speaker = { actor: a.id };
      listeners.get("preCreateChatMessage")?.(m, {}, {}, gm.id);
      await eng.processActorVenturesFromBastionMessage(m);
    },
  };
  game.dnd5e.bastion = calendar;
  sh.patchDndBastionAdvance();
  await calendar.advanceAllFacilities(a, { turn: false, summary: "auto" });
  game.dnd5e.bastion = original;
  return active(f)[0].remainingTurns;
});
check("retry payout after failed receipt", [90, 90], async () => {
  const [a, f] = setup();
  await start(f);
  const id = active(f)[0].id;
  active(f)[0].complete = true;
  const orig = f.setFlag;
  f.setFlag = async () => {
    throw Error("offline");
  };
  await st.collectBoon(f, id).catch(() => {});
  const first = data.currencyTotalCp(a.system.currency) / 100;
  f.setFlag = orig;
  await st.collectBoon(f, id);
  return [first, data.currencyTotalCp(a.system.currency) / 100];
});
check("failed cost write", [0, 100], async () => {
  const [a, f] = setup();
  a.update = async () => {
    throw Error("offline");
  };
  await start(f).catch(() => {});
  return [
    active(f)?.length ?? 0,
    data.currencyTotalCp(a.system.currency) / 100,
  ];
});
check("shared only", ["Actor.a", "bastionTurns"], async () => {
  const [a] = setup();
  shared(a);
  sh.patchDndBastionAdvance();
  await game.dnd5e.bastion.advanceAllBastions();
  cfg.actorUuid = "Actor.missing";
  await game.dnd5e.bastion.advanceAllBastions();
  return log;
});
check("mixed visibility", ["Item.two"], async () => {
  const [a, f, g] = setup();
  shared(a);
  f.flags[ns].permissions = { defaultPermission: "NONE" };
  g.flags[ns].permissions = { defaultPermission: "OBSERVER" };
  a.items = [f, g];
  await eng.postVentureSummary(
    a,
    [f, g].map((x) => ({ facilityUuid: x.uuid })),
    {},
  );
  return posts
    .filter((p) => p.whisper.includes(player.id))
    .flatMap((p) => p.flags[ns].results.map((r) => r.facilityUuid));
});
check("stale claim", [false, 100, 30], async () => {
  const [a, f] = setup();
  venture(f);
  const r = await chat.executeClaimTreasury({
    message: card(a, f, "old"),
    facilityUuid: f.uuid,
    amount: 15,
  });
  return [
    r.ok,
    data.currencyTotalCp(a.system.currency) / 100,
    f.flags[ns].state.treasury,
  ];
});
check("card update failure", [25, false, 25], async () => {
  const [a, f] = setup();
  venture(f);
  const message = card(a, f);
  message.update = async () => {
    throw Error("chat unavailable");
  };
  const buy = () =>
    chat.executePurchaseBoon({
      message,
      buttonData: { facilityUuid: f.uuid, boonIndex: 0 },
    });
  await buy().catch((e) => {
    if (!e.message.includes("chat unavailable")) throw e;
  });
  const first = f.flags[ns].state.treasury;
  delete message.update;
  message.update = async () => {};
  return [first, (await buy()).ok, f.flags[ns].state.treasury];
});
check(
  "editor round trip",
  [
    ["42", "42", 1],
    ["Profit", "Profit", 1],
    ["10 | 20", "10 | 20", 1],
  ],
  async () =>
    ["42", "Profit", "10 | 20"].map((description) => {
      const b = utils.parseBoonsText(
        sheet.buildBoonLine({ name: "Test", cost: 1, description, limit: 1 }),
      )[0];
      return [description, b.description, b.perTurnLimit];
    }),
);
check("slot thresholds", [0, 2, 2, 4], async () =>
  [4, 5, 8, 9].map((n) => sh.getFacilitySlotLimit("5:2, 9:4", n)),
);
check("net and growth", ["d8", 50], async () => {
  const [a, f] = setup();
  venture(f);
  f.flags[ns].state.streak = 2;
  const map = new Map(),
    p = eng.prepareSingleVentureTurn(f, a, "T", map);
  p.profitRollPromise = { total: 6 };
  p.lossRollPromise = { total: 4 };
  await eng.processSingleVenture(
    f,
    a,
    eng.createCoverageWallet(a),
    "T",
    map,
    p,
  );
  return [f.flags[ns].state.currentProfitDie, f.flags[ns].state.treasury];
});
check("shared fallback", 2, async () => {
  const [a] = setup();
  shared(a);
  a.system.details = { level: 2 };
  return sh.getSharedBastionLevel(a);
});
check("failure with normal slots full", [true, true, false, 0], async () => {
  const [a, f] = setup();
  shared(a);
  a.system.currency.gp = 0;
  cfg.facilitySlots = {
    enabled: true,
    normalSpecial: "5:1",
    ventureSpecial: "5:1",
  };
  venture(f, 0);
  f.flags[ns].state.currentProfitDie = "d4";
  const map = new Map(),
    p = eng.prepareSingleVentureTurn(f, a, "T", map);
  p.profitRollPromise = { total: 2 };
  p.lossRollPromise = { total: 4 };
  p.config.autoCoverLoss = true;
  const old = f.update;
  let permitted;
  f.update = async function (patch) {
    let change = {};
    for (let [k, v] of Object.entries(patch)) set(change, k, v);
    permitted = sheet.enforceSharedFacilityUpdateLimit(f, change);
    if (permitted) return old.call(f, patch);
  };
  const r = await eng.processSingleVenture(
    f,
    a,
    eng.createCoverageWallet(a),
    "T",
    map,
    p,
  );
  return [r.failed, permitted, f.flags[ns].config.enabled, r.boons.length];
});
check("stale wallet", 95, async () => {
  const [a, f] = setup();
  venture(f, 0);
  f.flags[ns].config.autoCoverLoss = true;
  const w = eng.createCoverageWallet(a),
    map = new Map(),
    p = eng.prepareSingleVentureTurn(f, a, "T", map);
  a.system.currency.gp += 15;
  p.profitRollPromise = { total: 2 };
  p.lossRollPromise = { total: 4 };
  await eng.processSingleVenture(f, a, w, "T", map, p);
  return a.system.currency.gp;
});
check("duration on two summaries", 2, async () => {
  const [a] = setup();
  shared(a);
  const h = doc("hero");
  h.hasPlayerOwner = true;
  game.actors.set(h.id, h);
  player.character = h;
  const effect = doc("remain", "ActiveEffect");
  effect.flags[ns] = { bastionDuration: { remainingTurns: 3 } };
  h.effects = [effect];
  h.updateEmbeddedDocuments = async (type, changes) => {
    for (let c of changes) await effect.update(c);
  };
  for (let actor of [a, h]) {
    const m = doc("msg" + actor.id, "ChatMessage");
    m.type = "bastionTurn";
    await m.setFlag(ns, "batchId", "same-batch");
    m.system = { orders: [] };
    m.getAssociatedActor = () => actor;
    await eng.processActorVenturesFromBastionMessage(m);
  }
  return effect.flags[ns].bastionDuration.remainingTurns;
});
check("stack of three", [3], async () => {
  const [a, f] = setup();
  const reward = doc("reward", "Item");
  reward.toObject = () => ({ system: { quantity: 1 } });
  let items = [];
  a.createEmbeddedDocuments = async (_, docs) => {
    items.push(...docs);
    return docs;
  };
  await chat.grantBoonReward(a, f, { rewardUuid: reward.uuid }, gm, {
    quantity: 3,
  });
  return items.map((i) => i.system.quantity);
});
check(
  "scope and image roundtrip",
  ["party", "party", "rain.webp", "rain.webp"],
  async () => {
    const b = utils.parseBoonsText(
      "Rain | 2 | Blessing | ActiveEffect.X | scope=party | img=rain.webp",
    )[0];
    const after = utils.parseBoonsText(
      sheet.buildBoonLine({ ...b, reward: b.rewardUuid }),
    )[0];
    return [b.scope, after.scope, b.rewardImg, after.rewardImg];
  },
);
check("delegated roll cancelled", { total: 4 }, async () => {
  const [a, f] = setup();
  const create = ChatMessage.implementation.create;
  ChatMessage.implementation.create = async (data) => {
    const p = data.flags[ns].prompt;
    eng.onRollResponse({ ...p, userId: player.id, total: null });
    return { delete: async () => {} };
  };
  try {
    return {
      total: (
        await eng.requestUserRoll({ actor: a, facility: f, formula: "1d6" })
      ).total,
    };
  } finally {
    ChatMessage.implementation.create = create;
  }
});
check("failed venture purchase", [false, 30], async () => {
  const [a, f] = setup();
  venture(f);
  f.flags[ns].config.enabled = false;
  f.flags[ns].state.failed = true;
  const result = await chat.executePurchaseBoon({
    message: card(a, f),
    buttonData: { facilityUuid: f.uuid, boonIndex: 0 },
  });
  return [result.ok, f.flags[ns].state.treasury];
});
check("shared reward limit", [true, false, 10], async () => {
  const [a, f] = setup();
  shared(a);
  player.character = doc("p");
  player.character.system.currency = { gp: 20 };
  await st.startBoon(f, 0, "", player, { delegate: false, notify: false });
  const [b] = active(f);
  b.complete = true;
  b.rewardsAvailable = 2;
  const collect = () =>
    st.collectBoon(f, b.id, player, { delegate: false, notify: false });
  return [
    (await collect()).ok,
    (await collect()).ok,
    player.character.system.currency.gp,
  ];
});
check("purchase group and window", [true, false, false], async () => {
  const [a, f] = setup();
  venture(f);
  f.flags[ns].config.boonsText =
    "First | 5 | X | group=G | group-limit=1\nSecond | 5 | X | group=G | group-limit=1\nThird | 5 | X | loss";
  f.flags[ns].state.lastTurnNet = 10;
  const message = card(a, f);
  message.flags[ns].results[0].net = 10;
  const buy = async (i) =>
    (
      await chat.executePurchaseBoon({
        message,
        buttonData: { facilityUuid: f.uuid, boonIndex: i },
      })
    ).ok;
  return [await buy(0), await buy(1), await buy(2)];
});
check("native and module permission cap", [true, false], async () => {
  const [a, f] = setup();
  shared(a);
  f.flags[ns].permissions = { defaultPermission: "OBSERVER" };
  return [
    sh.canViewFacilityVenture(f, player),
    sh.canManageFacilityVenture(f, player),
  ];
});
check(
  "effect on existing item",
  [["ActiveEffect", ["temporary"]]],
  async () => {
    const [a] = setup(),
      item = doc("permanent", "Item"),
      effect = doc("temporary", "ActiveEffect"),
      deletes = [];
    effect.flags[ns] = { bastionDuration: { remainingTurns: 1 } };
    item.effects = [effect, doc("untimed", "ActiveEffect")];
    item.updateEmbeddedDocuments = async () => {};
    item.deleteEmbeddedDocuments = async (type, ids) =>
      deletes.push([type, ids]);
    a.items = [item];
    a.updateEmbeddedDocuments = async () => {};
    a.deleteEmbeddedDocuments = async (type, ids) => deletes.push([type, ids]);
    const m = doc("duration", "ChatMessage");
    m.type = "bastionTurn";
    m.system = { orders: [] };
    m.getAssociatedActor = () => a;
    await eng.processActorVenturesFromBastionMessage(m);
    return deletes;
  },
);
check("concurrent summary updates", "both rows updated", async () => {
  const [a, f, g] = setup();
  venture(f);
  venture(g);
  const msg = card(a, f);
  msg.flags[ns].results.push({
    facilityUuid: g.uuid,
    boons: [{ purchasedThisTurn: 0 }],
  });
  const buy = (facility) =>
    chat.executePurchaseBoon({
      message: msg,
      buttonData: { facilityUuid: facility.uuid, boonIndex: 0 },
    });
  await Promise.all([buy(f), buy(g)]);
  const stale = msg.flags[ns].results.find(
    (r) => !r.boons[0].purchasedThisTurn,
  );
  if (!stale) return "both rows updated";
  const target = records.get(stale.facilityUuid);
  return [
    target.flags[ns].state.treasury,
    (await buy(target)).ok,
    target.flags[ns].state.treasury,
  ];
});

test("ownership is restored only while managed", async () => {
  const [a] = setup();
  shared(a);
  a.ownership = { default: 0, player: 1 };
  await sh.syncSharedBastionActorOwnership();
  assert.equal(a.ownership.default, 3);
  a.ownership.player = 2;
  cfg.enabled = false;
  await sh.syncSharedBastionActorOwnership();
  assert.deepEqual(a.ownership, { default: 0, player: 2 });
});
test("break-even qualifies for both windows", () => {
  for (const mode of ["profit", "loss"])
    assert.ok(utils.boonPurchaseWhenAllows(mode, 0));
});
test("same turn cannot progress standard work twice", async () => {
  const [a, f] = setup();
  await start(f);
  await st.processStandardBoonTurn(a, "T");
  await st.processStandardBoonTurn(a, "T");
  assert.equal(active(f)[0].remainingTurns, 2);
});
test("treasury retained on failed credit", async () => {
  const [a, f] = setup();
  venture(f);
  a.update = async () => {
    throw Error("failed credit");
  };
  await chat
    .executeClaimTreasury({
      message: card(a, f),
      facilityUuid: f.uuid,
      amount: 15,
    })
    .catch(() => {});
  assert.equal(f.flags[ns].state.treasury, 30);
});

test("a partial turn retries only the failed venture", async () => {
  const [a, f, g] = setup();
  venture(f);
  venture(g);
  player.active = false;
  const m = doc("partial", "ChatMessage");
  m.type = "bastionTurn";
  m.system = { orders: [] };
  m.getAssociatedActor = () => a;
  let saved = 0;
  const first = f.update,
    second = g.update;
  f.update = async function (p) {
    if (p["flags.indy-ventures.state"]) saved++;
    return first.call(this, p);
  };
  g.update = async () => {
    throw Error("offline");
  };
  const orig = ui.notifications.error;
  ui.notifications.error = () => {};
  try {
    await eng.processActorVenturesFromBastionMessage(m);
    assert.ok(!m.getFlag(ns, "processed"));
    g.update = second;
    await eng.processActorVenturesFromBastionMessage(m);
    assert.equal(saved, 1);
    assert.equal(m.getFlag(ns, "processed"), true);
  } finally {
    player.active = true;
    ui.notifications.error = orig;
  }
});
test("a delayed debit cannot race another room on the same wallet", async () => {
  const [a, f, g] = setup();
  a.system.currency.gp = 20;
  await st.saveActorTotal(a, "2");
  const results = await Promise.all([start(f), start(g)]);
  assert.equal(results.filter((r) => r.ok).length, 1);
});

test("restore the previous sheet after a host switch", async () => {
  const [a] = setup();
  shared(a);
  a.ownership = { default: 0 };
  await a.setFlag("core", "sheetClass", "other.sheet");
  await sh.ensureSharedBastionActorSheet(a);
  assert.match(a.getFlag("core", "sheetClass"), /SharedBastion/);
  cfg.enabled = false;
  await sh.syncSharedBastionActorOwnership();
  assert.equal(a.getFlag("core", "sheetClass"), "other.sheet");
});
test("revoked access removes a viewer before a card updates", async () => {
  const [a, f] = setup();
  shared(a);
  venture(f);
  f.flags[ns].permissions = { defaultPermission: "NONE" };
  const message = card(a, f);
  message.whisper = [gm.id, player.id];
  await chat.executeClaimTreasury({ message, facilityUuid: f.uuid, amount: 5 });
  assert.deepEqual(message.whisper, [gm.id]);
});
test("a failed card refresh never undoes payment or reports a failed purchase", async () => {
  const [a, f] = setup();
  venture(f);
  const message = card(a, f);
  message.update = async () => {
    throw Error("offline");
  };
  const result = await chat.executePurchaseBoon({
    message,
    buttonData: { facilityUuid: f.uuid, boonIndex: 0 },
  });
  assert.equal(result.ok, true);
  assert.equal(f.flags[ns].state.treasury, 25);
});
test("stale purchases removed even when Foundry recursively merges updates", async () => {
  const [, f] = setup();
  venture(f);
  f.flags[ns].state.boonPurchases = { 0: 1 };
  const cfgApi = await load("config");
  const patch = {
    flags: {
      [ns]: {
        state: {
          turnId: "next",
          boonPurchases: {},
          boonPurchasesTurnId: "next",
        },
      },
    },
  };
  cfgApi.sanitizeStatePatchForUpdate(f, patch);
  assert.equal(patch.flags[ns].state.boonPurchases["-=0"], null);
});
test("party effect recipients exclude unrelated characters on a shared host", async () => {
  const [a, f] = setup();
  shared(a);
  const h = doc("eligible"),
    other = doc("other");
  player.character = h;
  for (const hero of [h, other]) {
    hero.hasPlayerOwner = true;
    game.actors.set(hero.id, hero);
  }
  const targets = [];
  const reward = doc("rain", "ActiveEffect");
  reward.toObject = () => ({ changes: [] });
  for (const hero of [h, other])
    hero.createEmbeddedDocuments = async () => {
      targets.push(hero.id);
      return [reward];
    };
  await chat.grantBoonReward(
    a,
    f,
    { rewardUuid: reward.uuid, scope: "party" },
    gm,
  );
  assert.deepEqual(targets, ["eligible"]);
});

test("copy tools retain configuration without taking balances or orders into a template", () => {
  for (const which of ["selected-actor", "current"]) {
    const code = fs.readFileSync(
      "tools/macro-save-" + which + "-venture-to-compendium.js",
      "utf8",
    );
    const source = {
      flags: {
        [ns]: {
          config: { profitDie: "d10" },
          state: { treasury: 9000 },
          pendingSettlement: {},
          permissions: {},
          standardBoons: {
            active: [{}],
            startedThisTurn: 1,
            turnId: "old",
            boonsText: "A",
          },
        },
      },
    };
    const copy = new Function(
      "MODULE_ID",
      "data",
      code.slice(
        code.indexOf("data.ownership ="),
        code.indexOf("const docs = await pack.getDocuments()"),
      ) + "return data;",
    );
    assert.deepEqual(copy(ns, source).flags[ns], {
      config: { profitDie: "d10" },
      standardBoons: {
        active: [],
        startedThisTurn: 0,
        turnId: "",
        boonsText: "A",
      },
    });
  }
});

test("a vetoed wallet update never starts a paid order", async () => {
  const [a, f] = setup();
  a.update = async () => null;
  await assert.rejects(start(f), /currency/);
  assert.equal(active(f)?.length ?? 0, 0);
  assert.ok(f.getFlag(ns, "pendingSettlement"));
});
test("a silent facility veto cannot report a successful purchase", async () => {
  const [a, f] = setup();
  venture(f);
  f.update = async () => null;
  await assert.rejects(
    chat.executePurchaseBoon({
      message: card(a, f),
      buttonData: { facilityUuid: f.uuid, boonIndex: 0 },
    }),
    /saved/,
  );
  assert.equal(f.getFlag(ns, "state").treasury, 30);
});
test("a cancelled claim receipt keeps the settlement locked", async () => {
  const [, f] = setup();
  await start(f);
  const order = active(f)[0];
  order.complete = true;
  f.setFlag = async () => null;
  await assert.rejects(st.collectBoon(f, order.id), /record/);
  assert.equal((await st.collectBoon(f, order.id)).ok, false);
});
test("room failure leaves the turn retryable without reticking a successful room", async () => {
  const [a, f, g] = setup();
  await start(f);
  const m = doc("room-failure", "ChatMessage");
  m.type = "bastionTurn";
  m.system = { orders: [] };
  m.getAssociatedActor = () => a;
  const original = g.setFlag;
  g.setFlag = async () => {
    throw Error("interrupted");
  };
  await assert.rejects(
    eng.processActorVenturesFromBastionMessage(m),
    /interrupted/,
  );
  assert.equal(m.getFlag(ns, "incomplete"), true);
  g.setFlag = original;
  await eng.processActorVenturesFromBastionMessage(m);
  assert.equal(active(f)[0].remainingTurns, 2);
  assert.equal(m.getFlag(ns, "processed"), true);
});

test("the GM uses the Foundry sender of a delegated action and removes its temporary whisper", async () => {
  setup();
  const request = doc("request", "ChatMessage");
  request.author = player;
  request.whisper = [gm.id];
  const calls = [];
  request.delete = async () => calls.push("deleted");
  request.flags[ns] = {
    actionRequest: {
      type: "ventureActionRequest",
      requestId: "123",
      userId: gm.id,
      gmUserId: gm.id,
    },
  };
  const handler = listeners.get("createChatMessage");
  const original = game.socket;
  game.socket = { emit: (_, res) => calls.push(res.targetUserId) };
  game.users.get = (id) => game.users.find((user) => user.id === id);
  try {
    await handler(request, {}, gm.id);
    assert.deepEqual(calls, []);
    await handler(request, {}, player.id);
    assert.deepEqual(calls, [player.id, "deleted"]);
  } finally {
    game.socket = original;
    delete game.users.get;
  }
});

test("an explicitly temporary item is removed at expiry", async () => {
  const [a] = setup(),
    item = doc("temporary-reward", "Item");
  item.flags[ns] = { bastionDuration: { remainingTurns: 1 } };
  a.items = [item];
  const deletes = [];
  a.updateEmbeddedDocuments = async () => {};
  a.deleteEmbeddedDocuments = async (type, ids) => deletes.push([type, ids]);
  const m = doc("expires", "ChatMessage");
  m.type = "bastionTurn";
  m.system = { orders: [] };
  m.getAssociatedActor = () => a;
  await eng.processActorVenturesFromBastionMessage(m);
  assert.deepEqual(deletes, [["Item", ["temporary-reward"]]]);
});
test("a partial party grant stops purchases until the GM reconciles it", async () => {
  const [a, f] = setup();
  shared(a);
  venture(f);
  const h = doc("eligible"),
    other = doc("second"),
    reward = doc("rain", "ActiveEffect");
  reward.toObject = () => ({ changes: [] });
  player.character = h;
  for (const hero of [h, other]) {
    hero.hasPlayerOwner = true;
    game.actors.set(hero.id, hero);
  }
  game.users.push({ ...player, id: "p2", character: other });
  try {
    h.createEmbeddedDocuments = async () => [reward];
    other.createEmbeddedDocuments = async () => [];
    f.flags[ns].config.boonsText =
      "Rain | 2 | Blessing | ActiveEffect.rain | scope=party";
    const buy = () =>
      chat.executePurchaseBoon({
        message: card(a, f),
        buttonData: { facilityUuid: f.uuid, boonIndex: 0 },
      });
    await assert.rejects(buy(), /reward/);
    const pending = f.getFlag(ns, "pendingSettlement");
    assert.equal(pending.stage, "grant reward");
    const api = await load("settlement");
    await assert.rejects(api.acknowledgeSettlement(f, "wrong"), /changed/);
    await api.acknowledgeSettlement(f, pending.id);
    assert.equal(api.pendingSettlement(f), undefined);
    assert.equal(f.getFlag(ns, "state").treasury, 28);
  } finally {
    game.users.pop();
  }
});
test("host access follows owned characters and protects dormant sites", () => {
  const [host] = setup(),
    hero = doc("hero");
  game.actors.set(hero.id, hero);
  const getSetting = game.settings.get;
  game.settings.get = (mod, key) =>
    key === "bastionRegistry"
      ? JSON.stringify({
          version: 2,
          sites: { [host.uuid]: { members: [hero.uuid] } },
          dormant: {},
        })
      : getSetting(mod, key);
  try {
    assert.equal(
      sh.prepareFacilityVenturePermissionContext(host.items[0]).users[0]
        .sharedPermission,
      "OWNER",
    );
    assert.ok(sh.isSharedBastionActor(host));
    assert.deepEqual(sh.sharedParticipants(host), [hero]);
    assert.equal(sh.canManageActorVentures(hero, gm), false);
  } finally {
    game.settings.get = getSetting;
  }
});
test("named member starts, collects and receives a withdrawal on the shared site", async () => {
  const [host, f, ventureRoom] = setup(),
    hero = doc("hero");
  game.actors.set(hero.id, hero);
  hero.system.currency = { gp: 100 };
  const getSetting = game.settings.get;
  const settings = {
    bastionRegistry: JSON.stringify({
      version: 2,
      revision: 1,
      defaults: {},
      sites: { [host.uuid]: { members: [hero.uuid] } },
      dormant: {},
    }),
  };
  game.settings.get = (mod, key) => settings[key] ?? getSetting(mod, key);
  const setSetting = game.settings.set;
  game.settings.set = async (mod, key, v) => (settings[key] = v);
  const opts = (id) => ({
    delegate: false,
    notify: false,
    identity: { id, character: hero.uuid, revision: 1 },
  });
  try {
    assert.equal((await st.startBoon(f, 0, "", gm, opts("start"))).ok, true);
    const entry = active(f)[0];
    assert.equal(entry.starter, hero.uuid);
    // Two legacy users controlled the same character. Both payments still count.
    entry.rewardsAvailable = 4;
    entry.claimedUserIds = ["userX", "userY"];
    entry.claims = ["Actor.Z", "Actor.Z"];
    entry.complete = true;
    assert.equal(
      (await st.collectBoon(f, entry.id, gm, opts("claim"))).ok,
      true,
    );
    assert.deepEqual(active(f)[0].claims, ["Actor.Z", "Actor.Z", hero.uuid]);
    venture(ventureRoom);
    assert.ok(
      (
        await chat.executeClaimTreasury({
          message: card(host, ventureRoom),
          facilityUuid: ventureRoom.uuid,
          amount: 10,
          ...opts("withdraw"),
        })
      ).ok,
    );
    assert.equal(data.currencyTotalCp(hero.system.currency), 10000);
    assert.equal(host.system.currency.gp, 100);
  } finally {
    game.settings.get = getSetting;
    game.settings.set = setSetting;
  }
});
test("member rest, direct calendar and messages never advance a sleeping personal site", async () => {
  const [a, f] = setup();
  await start(f);
  const original = game.dnd5e.bastion,
    settings = game.settings.get;
  const calls = [];
  game.settings.get = (m, k) =>
    k === "bastionRegistry"
      ? JSON.stringify({
          version: 2,
          sites: { "Actor.A": { members: [a.uuid] } },
          dormant: {},
        })
      : settings(m, k);
  game.dnd5e.bastion = {
    ...original,
    advanceAllFacilities: async (...args) => calls.push(args),
  };
  try {
    sh.patchDndBastionAdvance();
    assert.deepEqual(
      (
        await game.dnd5e.bastion.advanceAllFacilities(a, {
          turn: false,
          performUpdates: false,
        })
      ).updates,
      [],
    );
    await game.dnd5e.bastion.advanceAllFacilities(a);
    const m = doc("asleep", "ChatMessage");
    m.type = "bastionTurn";
    m.system = { orders: [] };
    m.getAssociatedActor = () => a;
    await eng.processActorVenturesFromBastionMessage(m);
    assert.equal(active(f)[0].remainingTurns, 3);
    assert.equal(calls.length, 0);
  } finally {
    game.dnd5e.bastion = original;
    game.settings.get = settings;
  }
});
test("native global adapter waits for per-site processing and one history write", async () => {
  const [host, f] = setup(),
    hero = doc("hero");
  game.actors.set(hero.id, hero);
  const original = game.dnd5e.bastion,
    settings = game.settings;
  let history = [],
    calls = [];
  const values = {
    bastionRegistry: JSON.stringify({
      version: 2,
      revision: 1,
      defaults: {},
      sites: { [host.uuid]: { host: host.uuid, members: [hero.uuid] } },
      dormant: {},
    }),
  };
  game.settings = {
    get: (m, k) =>
      k === "bastionTurns" ? history : (values[k] ?? settings.get(m, k)),
    set: async (m, k, v) => {
      if (k === "bastionTurns") history = v;
      else values[k] = v;
    },
  };
  game.dnd5e.bastion = {
    advanceAllBastions: async () => {},
    advanceAllFacilities: async (actor) => {
      calls.push(actor.uuid);
      const m = doc("managed", "ChatMessage");
      m.type = "bastionTurn";
      m.speaker = { actor: actor.id };
      m.system = { orders: [] };
      m.getAssociatedActor = () => actor;
      listeners.get("preCreateChatMessage")(m);
      return { message: m };
    },
  };
  try {
    sh.patchDndBastionAdvance();
    await game.dnd5e.bastion.advanceAllBastions();
    assert.deepEqual(calls, [host.uuid]);
    assert.equal(history.length, 1);
    assert.equal(f.getFlag(ns, flag).turnId, "ChatMessage.managed");
  } finally {
    game.dnd5e.bastion = original;
    game.settings = settings;
  }
});
test("native turn checklist skips cancelled and empty selections without writing history", async () => {
  const [host] = setup();
  const member = doc("member");
  game.actors.set(member.id, member);
  const original = game.dnd5e.bastion, settings = game.settings;
  const api = foundry.applications.api;
  const registry = JSON.stringify({
    version: 2, revision: 1, defaults: { ask: true },
    sites: { [host.uuid]: { host: host.uuid, members: [member.uuid] } },
    dormant: {},
  });
  const answers = [null, []];
  const unexpected = () => assert.fail("No turn or setting write expected");
  game.settings = {
    get: (m, k) => k === "bastionRegistry" ? registry : settings.get(m, k),
    set: unexpected,
  };
  game.dnd5e.bastion = {
    advanceAllBastions: unexpected,
    advanceAllFacilities: unexpected,
  };
  foundry.applications.api = {
    ...api,
    DialogV2: {
      prompt: async options => {
        assert.equal(options.window.title, "Choose bastions");
        return answers.shift();
      },
    },
  };
  try {
    sh.patchDndBastionAdvance();
    await game.dnd5e.bastion.advanceAllBastions();
    await game.dnd5e.bastion.advanceAllBastions();
    assert.equal(answers.length, 0);
  } finally {
    foundry.applications.api = api;
    game.settings = settings;
    game.dnd5e.bastion = original;
  }
});
test("manager routes members only to their own site and guards sleeping facilities", async () => {
  const [a, f] = setup(),
    b = doc("b"),
    e = doc("e"),
    x = doc("x"),
    y = doc("y");
  for (const d of [b, e, x, y]) game.actors.set(d.id, d);
  const prev = game.settings.get;
  const r = {
    version: 2,
    revision: 1,
    defaults: {},
    sites: {
      [x.uuid]: { host: x.uuid, members: [a.uuid] },
      [y.uuid]: { host: y.uuid, members: [b.uuid] },
    },
    dormant: {},
  };
  game.settings.get = (m, k) =>
    k === "bastionRegistry" ? JSON.stringify(r) : prev(m, k);
  try {
    assert.equal(sh.getSharedBastionActorSync(a), x);
    assert.equal(await sh.getSharedBastionActor(b.uuid), y);
    assert.equal(await sh.getSharedBastionActor(y), y);
    assert.equal(sh.getSharedBastionActorSync(e), null);
    assert.equal(sh.getSharedBastionActorSync(), null);
    assert.equal(sh.bastionStore().users, game.users);
    assert.equal(sh.guardFacility(f), false);
    assert.equal(sh.guardFacility({ actor: e, type: "facility" }), undefined);
  } finally {
    game.settings.get = prev;
  }
});

test("a partially converted site rejects legacy collections and turns until migration resumes", async () => {
  const [host, f, g] = setup(),
    hero = doc("hero");
  game.actors.set(hero.id, hero);
  shared(host);
  player.character = hero;
  for (const room of [f, g])
    room.flags[ns][flag].active = [
      {
        id: room.id,
        complete: true,
        claims: [],
        claimedUserIds: [player.id],
        rewardsAvailable: 3,
        rewardGp: 10,
      },
    ];
  const original = game.settings,
    native = game.dnd5e.bastion,
    values = {};
  const { prepareMigration, commitMigration } =
    await load("bastions/migration");
  game.settings = {
    get: (m, k) => values[k] ?? original.get(m, k),
    set: async (m, k, v) => (values[k] = v),
  };
  let ticks = 0;
  game.dnd5e.bastion = {
    advanceAllBastions: async () => ticks++,
    advanceAllFacilities: async () => ticks++,
  };
  try {
    sh.patchDndBastionAdvance();
    const store = sh.bastionStore(),
      plan = prepareMigration(store),
      write = g.setFlag;
    g.setFlag = async () => {
      throw Error("offline");
    };
    await assert.rejects(commitMigration(store, plan), /offline/);
    assert.deepEqual(active(f)[0].claims, [hero.uuid]);
    assert.equal(sh.canManageActorVentures(host, player), false);
    assert.equal(sh.canManageFacilityVenture(f, gm), false);
    await game.dnd5e.bastion.advanceAllFacilities(host);
    await game.dnd5e.bastion.advanceAllBastions();
    assert.equal(ticks, 0);
    sheet.registerFacilitySheetHooks();
    const hook = listeners.get("preUpdateItem");
    const changes = (v) => ({ flags: { [ns]: { [flag]: v } } });
    assert.equal(hook(g, changes(active(g))), false);
    g.setFlag = async (scope, key, value) => {
      if (hook(g, changes(value)) !== false) await write.call(g, scope, key, value);
    };
    await commitMigration(store, prepareMigration(store));
    assert.equal(sh.canManageActorVentures(host, player), true);
    assert.deepEqual(active(g)[0].claims, [hero.uuid]);
  } finally {
    game.settings = original;
    game.dnd5e.bastion = native;
  }
});

test("private prompts use the Foundry author and reject revoked responses", async () => {
  const [host, f] = setup();
  shared(host);
  f.flags[ns].permissions = { defaultPermission: "OWNER" };
  const handler = createdHandler,
    original = ChatMessage.implementation.create,
    socket = game.socket,
    roll = Roll.create;
  Roll.create = () => ({
    evaluate: async () => ({
      total: 4,
      toMessage: async () => ({ whisper: [] }),
    }),
  });
  const sent = [];
  let revoke = false;
  game.socket = {
    emit() {
      throw Error("raw prompt on socket");
    },
  };
  ChatMessage.implementation.create = async (data) => {
    if (!data.flags) return original(data);
    const prompt = data.flags[ns].prompt;
    assert.deepEqual(data.whisper, [player.id]);
    sent.push(prompt.type);
    const reply = async (author, total, choice) => {
      const msg = doc("response", "ChatMessage");
      msg.author = author;
      msg.whisper = [gm.id];
      msg.delete = async () => {};
      msg.flags[ns] = {
        actionRequest: {
          type: prompt.type.replace("Prompt", "Response"),
          requestId: prompt.requestId,
          gmUserId: gm.id,
          userId: player.id,
          total,
          choice,
        },
      };
      await handler(msg, {}, author.id);
    };
    await reply({ id: "outsider" }, 99, "decline");
    if (revoke) f.flags[ns].permissions.defaultPermission = "OBSERVER";
    await reply(player, 7, "treasury");
    return { delete: async () => {} };
  };
  try {
    const args = {
      actor: host,
      facility: f,
      targetUser: player,
      formula: "1d8",
    };
    assert.equal((await eng.requestUserRoll(args)).total, 7);
    assert.equal(
      (await eng.requestCoverageDecisionFromOwner(args)).choice,
      "treasury",
    );
    assert.equal((await chat.requestUserRoll(args)).total, 7);
    revoke = true;
    await assert.rejects(chat.requestUserRoll(args), /permission changed/);
    f.flags[ns].permissions.defaultPermission = "OWNER";
    assert.equal((await eng.requestUserRoll(args)).total, 4);
    assert.deepEqual(sent, [
      "rollPrompt",
      "coveragePrompt",
      "ventureRollPrompt",
      "ventureRollPrompt",
      "rollPrompt",
    ]);
  } finally {
    Roll.create = roll;
    game.socket = socket;
    ChatMessage.implementation.create = original;
  }
});

test("shared venture and duration rolls exclude outsiders and capped users", async () => {
  const [host, f] = setup();
  shared(host);
  const outsider = { id: "stranger", active: true },
    capped = { id: "capped", active: true };
  cfg.users = { stranger: "NONE" };
  f.flags[ns].permissions = {
    defaultPermission: "OWNER",
    users: { capped: "NONE" },
  };
  const original = Roll.create,
    users = game.users;
  const calls = [],
    create = ChatMessage.implementation.create;
  ChatMessage.implementation.create = async (data) => calls.push(data.whisper);
  // Foundry public roll mode clears whisper in Roll.toMessage.
  Roll.create = () => ({
    evaluate: async () => ({
      total: 3,
      toMessage: async (data, opts) =>
        opts?.create === false ? { ...data, whisper: [] } : calls.push([]),
    }),
  });
  game.users = [gm, player, outsider, capped];
  try {
    for (const user of [player, gm]) {
      game.user = user;
      player.active = user === player;
      const args = { actor: host, facility: f, formula: "1d6" };
      await eng.requestUserRoll(args);
      await chat.requestUserRoll(args);
    }
    assert.equal(calls.length, 4);
    for (const ids of calls) assert.deepEqual(ids, [gm.id, player.id]);
  } finally {
    ChatMessage.implementation.create = create;
    Roll.create = original;
    game.user = gm;
    player.active = true;
    game.users = users;
  }
});
