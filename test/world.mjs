import { registerHooks } from "node:module";
import fs from "node:fs";
const root = new URL("../scripts/", import.meta.url).href;
registerHooks({
  load(url, ctx, next) {
    return url.startsWith(root)
      ? {
          shortCircuit: true,
          format: "module",
          source: fs.readFileSync(new URL(url), "utf8"),
        }
      : next(url, ctx);
  },
});
export const [A, B, a, b, c, d, e] = "ABabcde"
  .split("")
  .map((x) => "Actor." + x);
export const [p, q, g, gm] = ["p", "q", "guest", "gm"].map((id) => ({
  id,
  isGM: id === "gm",
  active: true,
}));
export function world() {
  const actors = new Map(
    [A, B, a, b, c, d, e].map((uuid) => [
      uuid,
      {
        uuid,
        id: uuid.slice(6),
        name: "Same",
        type: "character",
        documentName: "Actor",
        itemTypes: { facility: [] },
        testUserPermission: (u) =>
          u.isGM ||
          (u === p && [a, b].includes(uuid)) ||
          (u === q && uuid === a),
      },
    ]),
  );
  const site = (host, members) => ({
    host,
    members,
    roles: {},
    guests: {},
    mode: "manual",
  });
  const r = {
    version: 2,
    revision: 0,
    sites: { [A]: site(A, [a, b]), [B]: site(B, [c, d]) },
    dormant: {},
    defaults: {},
  };
  const data = { registry: r, operations: {} };
  const store = {
    data,
    actors,
    primary: () => true,
    read: (key) => structuredClone(data[key]),
    write: async (key, v) => {
      data[key] = structuredClone(v);
    },
  };
  const ctx = (user, character, host) => ({
    user,
    character,
    host,
    actors,
    facility: { actor: actors.get(host) },
  });
  return { r, actors, store, ctx };
}
