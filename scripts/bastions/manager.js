import { route, validate } from "./registry.js";
import { assertIdle, runOnce, saveRegistry } from "./operations.js";
import { siteLevel, slots } from "./levels.js";
import { TEMPLATE_PATHS } from "../constants.js";

export async function edit(store, revision, change, refresh) {
  const id = globalThis.foundry?.utils.randomID?.() ?? crypto.randomUUID();
  try {
    await runOnce(
      store,
      id,
      revision,
      async (r) => {
        change(r);
        const errors = validate(r, store.actors);
        for (const site of Object.values(r.sites))
          slots(r, site, siteLevel(site, store.actors));
        if (errors.length) throw Error(errors.join(", "));
        r.lastOperation = id;
        await saveRegistry(store, r);
      },
      { scope: "edit", prepare: () => assertIdle(store) },
    );
  } catch (error) {
    await refresh?.();
    throw error;
  }
}
// Build once per render. Never use a display label as a registry or form key.
export function actorLabels(actors, sites = {}) {
  const labels = new Map();
  const groups = new Map();
  const ids = new Set(actors.keys());
  for (const site of Object.values(sites)) {
    ids.add(site.host);
    for (const id of site.members) ids.add(id);
  }
  for (const id of ids) {
    const label = sites[id]?.location?.trim() || actors.get(id)?.name?.trim() || "Missing actor";
    labels.set(id, label);
    const key = label.normalize().toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    let length = 4;
    const suffix = id => id.replace(/^Actor\./, "").slice(-length);
    while (new Set(group.map(suffix)).size < group.length && group.some(id => id.length > length)) length++;
    for (const id of group) labels.set(id, labels.get(id) + " · " + suffix(id));
  }
  return id => labels.get(id) ?? "Missing actor";
}

export function bindActorTips(root) {
  for (const select of root.querySelectorAll("select[data-iv-actor]")) {
    const update = () => { select.title = select.selectedOptions[0]?.title ?? ""; };
    update();
    select.onchange = update;
  }
}
export function view(r, actors, host, users) {
  const name = actorLabels(actors);
  const title = actorLabels(actors, r.sites);
  const options = Array.from(actors.keys()).sort((l, h) =>
    name(l).localeCompare(name(h)),
  );
  const list = Object.values(r.sites).map((site) => ({
    ...site,
    title: title(site.host),
    level: siteLevel(site, actors),
    roster: site.members.map(id => ({ id, label: name(id) })),
    warning:
      !actors.has(site.host) || site.members.some((id) => !actors.has(id))
        ? "Missing actor"
        : site.members.length
          ? ""
          : "Paused",
  }));
  const free = options.filter((id) => route(r, id).kind === "personal");
  const site = list.find((s) => s.host === host);
  const choices = (ids) =>
    ids.map((value) => ({ value, label: name(value) }));
  return {
    revision: r.revision,
    defaults: r.defaults,
    list,
    hosts: choices(
      options.filter(
        (id) =>
          !r.sites[id] &&
          !r.sites[host]?.members.includes(id) &&
          route(r, id).kind !== "member",
      ),
    ).map((o) => ({
      ...o,
      label: r.dormant[o.value] ? "Restore · " + o.label : o.label,
    })),
    selected: site && {
      ...site,
      actorName: name(host),
      sync: site.sync !== false,
      modes: {
        manual: "Manual",
        highest: "Highest",
        lowest: "Lowest",
        average: "Average",
      },
      rolesList: { 3: "Owner", 2: "Observer", 1: "Limited", 0: "None" },
      rosterRows: site.members.map((id) => ({
        id,
        label: name(id),
        access: String(site.roles?.[id] ?? 3),
      })),
      add: choices(free),
      destinations: list
        .filter((s) => s.host !== host)
        .map((s) => ({ value: s.host, label: s.title })),
      access: users
        .filter((u) => !u.isGM)
        .map((u) => ({
          id: u.id,
          label: u.name,
          guest: String(site.guests?.[u.id] ?? 0),
          cap: String(site.caps?.[u.id] ?? 3),
        })),
    },
  };
}

export async function dialog(template, title, data, action, read) {
  const content = await foundry.applications.handlebars.renderTemplate(
    template,
    data,
  );
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    position: { width: 590 },
    rejectClose: false,
    render: (event, app) => bindActorTips((app ?? event.target).element),
    content,
    ok: {
      label: action,
      callback: (_, button) => read(new FormData(button.form)),
    },
  });
}
export async function chooseSites(r, eligible, actors, show = dialog) {
  const name = actorLabels(actors);
  const title = actorLabels(actors, r.sites);
  const entries = eligible.map((id) => {
    const site = r.sites[id];
    return {
      id,
      label: title(id),
      members: site?.members.map(member => ({ id: member, label: name(member) })),
      fallback: site ? "Empty shared bastion" : "Personal",
      checked: site ? site.members.length > 0 : !r.defaults.sharedOnly,
    };
  });
  return show(
    TEMPLATE_PATHS.bastionSelection,
    "Choose bastions",
    {
      entries,
      missing: Object.keys(r.sites).filter(id => !eligible.includes(id))
        .map(id => ({ id, label: title(id) })),
    },
    "Advance selected",
    (data) => data.getAll("host"),
  );
}
