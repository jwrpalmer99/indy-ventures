import { route } from "./registry.js";
export function restore(before, granted, current) {
  return current === granted ? before : current;
}
export function role(site, user, actors, character) {
  if (!site || !user) return 0;
  if (user.isGM) return 3;
  const level =
    character == null ? Math.min(2, site.guests?.[user.id] ?? 0) : 0;
  const memberships = site.members.filter(
    (id) =>
      (!character || id === character) &&
      actors.get(id)?.testUserPermission(user, "OWNER"),
  );
  return Math.min(
    site.caps?.[user.id] ?? 3,
    Math.max(level, ...memberships.map((id) => site.roles?.[id] ?? 3)),
  );
}
export function allowed(
  r,
  { user, character, host, actors, facility, cap = 3 },
  action,
) {
  const actor = actors.get(host);
  if (
    !actor ||
    !user ||
    route(r, host).host !== host ||
    (facility && facility.actor !== actor)
  )
    return false;
  const site = r?.sites[host];
  if (!site)
    return (
      (!character || character === host) &&
      actor.testUserPermission(user, action === "view" ? "LIMITED" : "OWNER")
    );
  if (
    action !== "view" &&
    (!site.members.includes(character) || !actors.has(character))
  )
    return false;
  return (
    Math.min(user.isGM ? 3 : cap, role(site, user, actors, character)) >=
    (action === "view" ? 1 : 3)
  );
}
