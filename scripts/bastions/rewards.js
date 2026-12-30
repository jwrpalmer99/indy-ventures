import { allowed } from "./access.js";
import { runOnce } from "./operations.js";
export const remaining = (pool) =>
  Math.max(
    0,
    pool.rewardsAvailable - (pool.claims ?? pool.claimedUserIds ?? []).length,
  );
export function canClaim(pool, id) {
  return (
    !!id &&
    pool.complete &&
    remaining(pool) > 0 &&
    !pool.holds?.length &&
    !pool.excluded?.includes(id) &&
    (pool.restrictToOnePerPlayer === false || !pool.claims?.includes(id))
  );
}
export function transact(store, ctx, request) {
  const { id, action, revision, pool, write } = request;
  return runOnce(
    store,
    id,
    revision,
    async () => write(store.actors.get(ctx.character)),
    {
      scope: JSON.stringify([
        ctx.user.id,
        ctx.character,
        ctx.host,
        ctx.facility.uuid,
        action,
        request.instance,
      ]),
      prepare(r) {
        if (
          !allowed(r, ctx, action) ||
          (pool && !canClaim(pool, ctx.character))
        )
          throw Error("Character is not eligible for this action.");
        if (
          Object.values(store.read("operations") ?? {}).some(
            (op) => op.stage !== "done" && op.blocked?.includes(ctx.host),
          )
        )
          throw Error("This bastion has an unfinished operation.");
      },
    },
  );
}
