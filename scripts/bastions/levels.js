export function effective(mode, levels, previous, manual) {
  if (mode === "manual" || !mode) return manual;
  if (!levels.length || levels.some((v) => !Number.isFinite(v)))
    return previous;
  const current =
    mode === "highest"
      ? Math.max(...levels)
      : mode === "lowest"
        ? Math.min(...levels)
        : Math.floor(levels.reduce((a, b) => a + b, 0) / levels.length);
  return Math.max(previous, current);
}
export function siteLevel(site, actors) {
  const host = actors.get(site.host);
  const manual = Number(site.manual ?? host?.system?.details?.level ?? 0);
  return effective(
    site.mode,
    site.members.map((id) => actors.get(id)?.system?.details?.level),
    site.level ?? manual,
    manual,
  );
}
export function recalculate(r, actors) {
  let changed = false;
  for (const site of Object.values(r.sites)) {
    const next = siteLevel(site, actors);
    if (site.level !== next) {
      changed = true;
      site.level = next;
    }
  }
  return changed;
}
export function slots(r, site, level) {
  const limits = {};
  for (const key of ["normalSpecial", "ventureSpecial"]) {
    const text =
      site.slots?.[key] ||
      r.defaults.slots?.[key] ||
      (key === "normalSpecial" ? "5:2,9:4,13:5,17:6" : "5:0");
    const pairs = text
      .split(/[,;\n]+/)
      .map((row) => row.split(/[:=]/).map(Number));
    if (
      pairs.some(
        ([k, n]) =>
          !Number.isInteger(k) || k < 1 || !Number.isInteger(n) || n < 0,
      )
    )
      throw Error("Use level:slots pairs.");
    limits[key] =
      pairs.filter(([k]) => k <= level).sort(([a], [b]) => b - a)[0]?.[1] ?? 0;
  }
  return limits;
}
