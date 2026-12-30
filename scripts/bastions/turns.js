import { route } from "./registry.js";
export function selectSites(r, eligible, selected = null) {
  return [...new Set(eligible)].filter((id) => {
    if (route(r, id).host !== id) return false;
    if (selected !== null) return selected.includes(id);
    const site = r.sites[id];
    return site ? site.members.length > 0 : !r.defaults.sharedOnly;
  });
}
export function durationOwners(r, host) {
  if (route(r, host).host !== host) return [];
  return [...new Set([host, ...(r.sites[host]?.members ?? [])])];
}
