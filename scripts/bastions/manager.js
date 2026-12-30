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
export function name(actors, id) {
  return (actors.get(id)?.name ?? "Missing actor") + " · " + id;
}
export function view(r, actors, host, users) {
  const options = Array.from(actors.keys()).sort((l, h) =>
    name(actors, l).localeCompare(name(actors, h)),
  );
  const list = Object.values(r.sites).map((site) => ({
    ...site,
    title: site.location || name(actors, site.host),
    level: siteLevel(site, actors),
    roster: site.members.map((id) => name(actors, id)).join(", "),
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
    ids.map((value) => ({ value, label: name(actors, value) }));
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
      actorName: name(actors, host),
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
        label: name(actors, id),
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
    content,
    ok: {
      label: action,
      callback: (_, button) => read(new FormData(button.form)),
    },
  });
}
export async function chooseSites(r, eligible, actors, show = dialog) {
  const entries = eligible.map((id) => {
    const site = r.sites[id];
    return {
      id,
      label: site?.location || name(actors, id),
      members: site
        ? site.members.map((m) => name(actors, m)).join(", ") ||
          "Empty shared bastion"
        : "Personal",
      checked: site ? site.members.length > 0 : !r.defaults.sharedOnly,
    };
  });
  return show(
    TEMPLATE_PATHS.bastionSelection,
    "Choose bastions",
    {
      entries,
      missing: Object.keys(r.sites).filter((id) => !eligible.includes(id)),
    },
    "Advance selected",
    (data) => data.getAll("host"),
  );
}
