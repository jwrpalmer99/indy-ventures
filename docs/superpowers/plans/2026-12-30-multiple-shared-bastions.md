# Multiple Shared Bastions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let two groups run independent shared bastions while a fifth character runs a personal apartment, with safe transfers, rewards and selective turns.

**Architecture:** A versioned world registry links existing D&D character actors by UUID. The manager and sheet editor submit the same commands to the active GM, who serializes changes and records progress before calling native operations. Facilities, orders, money and rewards stay on their original documents.

**Tech Stack:** Foundry VTT 13–14, dnd5e 5.3.0+, JavaScript modules, ApplicationV2, Handlebars, optional Tidy5e, Node 24 built-in tests.

**Spec:** Read this plan alongside the [approved design](../specs/2026-12-30-multiple-shared-bastions-design.md) for [issue #2](https://github.com/jwrpalmer99/indy-ventures/issues/2).

## Global Constraints

- One shared membership per world character. A host cannot be a member. Users authenticate, characters pay and receive.
- No progress, transactions or catch-up for dormant sites. Missing actors require GM repair. Sharing disabled in an untouched world retains native behaviour.
- Keep current permission caps, repeat option, deficit rules, message guards and locks. Never move facilities or refund abandoned work.
- Use supported system behaviour for basic facilities and calendar days. No class changes, teleportation or new economy.
- Work locally. Use disposable test worlds for integration. No production migration, client reload, publishing or live party edits in this plan.

## Review Focus

- F1. Identically named actors and synthetic token references cannot merge two rosters (Task 1).
- F2. A manual Foundry ownership change made after a grant survives revocation (Task 3).
- F3. Two legacy claims by the same user still consume two rewards (Task 6).
- F4. Returning to automatic levels after a deliberate Manual reduction uses the new baseline (Task 7).
- F5. If the GM disconnects after native writes but before a completion receipt, retry pauses that site for reconciliation (Task 9).

---

## File map and test conventions

- Create `scripts/bastions/` with `registry.js` for identities, `operations.js` for GM coordination, `access.js` for user rights, `rewards.js` for entitlements, `departures.js` for roster changes, `migration.js` for legacy conversion, `levels.js` for progression and `turns.js` for batches.
- Keep `scripts/shared-bastion.js` as the Foundry settings, sheet and native adapter. `scripts/settings.js`, `scripts/constants.js` and `scripts/main.js` register storage, templates and hooks. `scripts/sheet.js` handles facility controls.
- Keep transactions in `scripts/chat.js`, `scripts/standard-boons.js` and `scripts/standard-boons-data.js`. `scripts/engine.js` handles site results and durations. Tasks 8–10 cover templates, styling, language and user docs.
- All paths below are repository relative. `Registry` contains version, revision, defaults, sites and dormant hosts keyed by UUID. `Site` contains host, member UUIDs, access rules, level policy and optional slots. `Context` identifies authenticated user, acting character, host and facility. `Store` reads fresh documents, writes settings and records operation receipts. Use plain JS objects with JSDoc. In tests, `ctx(user, character, host)` supplies the specified identities and a facility on the given host. `write` increments a counter. `store.data` contains persisted state. Personal routes return the character as host, dormant routes return null.
- In `test/world.mjs`, build a fresh in-memory Store per test with hosts A and B, members [a,b] and [c,d], unaffiliated e, GM, player p controlling a and b, player q also controlling a, and guest g. Letters in examples stand for world UUID constants. Use `node:test` and `node:assert/strict`. Scope a test-only `node:module.registerHooks` loader to `scripts/` for ESM imports before dynamic import. Keep root CommonJS and existing tools intact.
- For each task, stage only its listed files with `git add --` followed by their paths, run `git diff --cached --check` expecting no errors, then use the indicated commit. Keep the new workflow inaccessible to worlds until its adapters and migration are wired.

## Phase 1 — Identity and authority

### Task 1: Registry and routing

**Files:** Create `scripts/bastions/registry.js`, `test/world.mjs`. Test `test/registry.test.mjs`.

**Interfaces:** Consumes world actor documents. Produces `validate(r: Registry, actors: Map): string[]` and `route(r: Registry, uuid: string): {kind:string, host:string|null}`.

- [ ] **Step 1.** Build the fixture above and write `same names, unique identities` (F1). Give a and c identical names.

```js
assert.equal(route(r,a).host,A)
assert.equal(route(r,c).host,B)
assert.equal(route(r,e).kind,"personal")
for (const id of [a,A,"Scene.X.Token.Y"]) {
  const copy = structuredClone(r)
  copy.sites[B].members.push(id)
  assert.ok(validate(copy,actors).length)
}
```
- [ ] **Step 2.** Run `node --test test/registry.test.mjs`. Expect missing registry.
- [ ] **Step 3.** Implement `validate` in `registry.js` for version 2, world character documents, unique membership and disjoint host/member roles. Report missing references without deleting them.
- [ ] **Step 4.** Implement `route` for personal, member, shared and dormant. Member tab routing points to the host while direct operations on the member's personal site remain blocked.
- [ ] **Step 5.** Rerun `node --test test/registry.test.mjs` expecting PASS.
- [ ] **Step 6.** Commit `git commit -m "Route bastions by world character identity"`.

### Task 2: Authoritative writes and recovery

**Files:** Create `scripts/bastions/operations.js`. Modify `scripts/constants.js`, `scripts/settings.js`. Test `test/operations.test.mjs`.

**Interfaces:** Consumes `validate(r: Registry, actors: Map): string[]`. Produces `runOnce(store: Store, id: string, revision: number, work: (r: Registry) => Promise<void>): Promise<string>`.

- [ ] **Step 1.** Write `duplicate GM requests and stale saves` with a counted write and a fresh revision 0.

```js
await Promise.all([1,2].map(() => runOnce(store,"request",0,write)))
assert.equal(writes,1)
await assert.rejects(runOnce(store,"stale",-1,write),/revision/i)
assert.equal(writes,1)
```
- [ ] **Step 2.** Run `node --test test/operations.test.mjs` expecting missing coordinator.
- [ ] **Step 3.** Register a versioned registry and separate persistent GM operation record in `settings.js` via `constants.js`. Leave legacy `sharedBastion` readable and untouched. Store request identity, stage and document references, excluding private receipts from rendered player data.
- [ ] **Step 4.** Implement `runOnce` in `operations.js` using the engine's active GM election. Increment the revision once per registry edit, leaving it unchanged for claims and turns. Serialize locally, reload inside the queue, reject stale revisions and check authority before writes. Bind IDs to requester and operation. Return recorded successes, flag uncertain writes for review and release locks on failure. Use outer GM queue then inner facility lock, never re-enter the outer queue from a hook.
- [ ] **Step 5.** Run `node --test test/operations.test.mjs` expecting PASS including replacement GM reading the same receipts.
- [ ] **Step 6.** Commit `git commit -m "Serialize shared bastion writes on the active GM"`.

### Task 3: Member and observer access

**Files:** Create `scripts/bastions/access.js`. Modify `scripts/shared-bastion.js`. Test `test/access.test.mjs`.

**Interfaces:** Consumes `route(r: Registry, uuid: string): {kind:string, host:string|null}`. Produces `allowed(r: Registry, ctx: Context, action: string): boolean` and `restore(before: number, granted: number, current: number): number`.

- [ ] **Step 1.** Write `one site observer and manual override` (F2). Grant g Observer on A only and use an Owner-capable facility.

```js
assert.ok(allowed(r,ctx(p,a,A),"order"))
assert.ok(allowed(r,ctx(g,null,A),"view"))
for (const op of ["order","answer","spend","claim"]) assert.ok(!allowed(r,ctx(g,null,A),op))
assert.ok(!allowed(r,ctx(g,null,B),"view"))
assert.ok(!allowed(r,ctx(p,a,B),"claim"))
assert.equal(restore(0,3,2),2)
assert.equal(restore(0,3,3),0)
```
- [ ] **Step 2.** Run `node --test test/access.test.mjs` expecting missing access rules.
- [ ] **Step 3.** Implement `allowed` in `access.js` using current owner control, membership, site role and existing facility cap. Default new members to Owner and guests to None. Require a named member for GM transactions. Deny writes on dormant personal and removed hosts.
- [ ] **Step 4.** Implement `restore` and update `syncSharedBastionActorOwnership` in `shared-bastion.js` to track prior and granted values per host/user. Recompute across all characters a user controls. Preserve unrelated changes and warn when sync is off and native rights disagree.
- [ ] **Step 5.** Run `node --test test/access.test.mjs` expecting PASS, including a reduced member role and a lower facility cap.
- [ ] **Step 6.** Commit `git commit -m "Scope bastion access and ownership grants to each host"`.

## Phase 2 — Rewards, transfers and existing worlds

### Task 4: Character claims and payments

**Files:** Create `scripts/bastions/rewards.js`. Modify `scripts/standard-boons-data.js`, `scripts/standard-boons.js`, `scripts/chat.js`, `scripts/engine.js`, `templates/chat/venture-summary.hbs`, `templates/item/details-venture.hbs`, `tools/check-standard-boons.cjs`. Test `test/rewards.test.mjs`.

**Interfaces:** Consumes `allowed(r: Registry, ctx: Context, action: string): boolean` and `runOnce(store: Store, id: string, revision: number, work: (r: Registry) => Promise<void>): Promise<string>`. Produces `canClaim(pool: Pool, character: string): boolean` and `transact(store: Store, ctx: Context, request: Request): Promise<string>`. `Pool` is an active boon instance with id, starter, completion, stock, claim list, repeat policy and exclusions. `Request` carries action, revision, request ID and instance ID.

- [ ] **Step 1.** Write `two controllers, two heroes, two units` using a completed, single-claim pool on A. Use unique request IDs and the same pool ID.

```js
assert.equal(await transact(store,ctx(p,a,A),first),"done")
await assert.rejects(transact(store,ctx(q,a,A),second))
assert.equal(await transact(store,ctx(p,b,A),third),"done")
assert.equal(canClaim(pool,b),false)
assert.equal(pool.claims.length,2)
```
- [ ] **Step 2.** Run `node --test test/rewards.test.mjs` expecting missing transactions.
- [ ] **Step 3.** Define `Pool.claims` as a list of character UUIDs with duplicates, `remaining` as stock after all claims, and `excluded` as character UUIDs. Extend serialization in `standard-boons-data.js` and its parser check. Persist starter UUID, per-instance excluded UUIDs and counted character claims. Keep legacy fields and repeat toggle readable. Implement `canClaim` in `rewards.js` with completed stock, exclusions before repeat and outstanding migration holds.
- [ ] **Step 4.** Implement `transact` in `rewards.js`. Route both shared action handlers through it. Return `"done"` on success, reject invalid requests. Deny dormant personal transactions at the same boundary. Resolve requester from trusted Foundry author/initiator data, never solely an asserted socket ID. If unavailable require GM confirmation. Re-read membership, parent, facility, action, costs, stock, limits and prompt inside existing locks. Reject ambiguous legacy cards and duplicate or stale responses before writes.
- [ ] **Step 5.** In `chat.js` and `standard-boons.js` use the opening character or prompt for an eligible one, showing payer or recipient on both templates. Route personal costs, payouts, withdrawals and items to that character. Charge venture purchases to facility treasury and apply modifiers there. Keep automatic loss coverage on the host in `engine.js`.
- [ ] **Step 6.** Run `node --test test/rewards.test.mjs` and `node tools/check-standard-boons.cjs` expecting PASS and `standard boon parser ok`. Race two claims for one unit and assert one grant. Check each wallet delta and reject an old card after transfer.
- [ ] **Step 7.** Commit `git commit -m "Bind shared payments and reward claims to acting characters"`.

### Task 5: Departure, transfer and unregister

**Files:** Create `scripts/bastions/departures.js`. Modify `scripts/standard-boons.js`, `scripts/shared-bastion.js`. Test `test/departures.test.mjs`.

**Interfaces:** Consumes `canClaim(pool: Pool, character: string): boolean` and `runOnce(store: Store, id: string, revision: number, work: (r: Registry) => Promise<void>): Promise<string>`. Produces `previewExit(r: Registry, site: Site, members: string[], destination: string|null): Exit` and `applyExit(store: Store, exit: Exit): Promise<void>`. `Exit` includes source, destination, revision, affected instance snapshots, operation ID and removal flag.

- [ ] **Step 1.** Write `forfeiture follows the completed instance`. Give a an unfinished paid order with two hirelings, b another order and A a completed repeatable pool with three left. Leave and rejoin a.

```js
assert.equal(wallet[a],before)
assert.equal(released,2)
assert.ok(work.some(order => order.starter === b))
assert.equal(pool.remaining,3)
assert.ok(!canClaim(pool,a))
assert.ok(canClaim(pool,b))
assert.ok(canClaim(laterInstance,a))
```
- [ ] **Step 2.** Run `node --test test/departures.test.mjs` expecting missing departures.
- [ ] **Step 3.** Implement read-only `previewExit` in `departures.js`. Include names, destination, forfeited costs, turns left, hirelings and completed pools still stocked. Hydrate facility data from source documents. Require separate confirmation for removing a whole site.
- [ ] **Step 4.** Implement `applyExit` there. Compare fresh snapshots, reconfirm changes, record each cancellation and exclusion by instance and character, release hirelings once and refund nothing. Resume partial exits from durable steps with affected sites blocked. Change both rosters in one registry write, then reconcile permissions. Preserve collected rewards.
- [ ] **Step 5.** In `shared-bastion.js` persist an unregistered host as dormant with no active grants or members. Restore only its retained configuration and documents on registration. On ordinary departure resume personal access immediately, with no intermediate personal activation during transfer.
- [ ] **Step 6.** Run `node --test test/departures.test.mjs` expecting PASS including cancel with zero writes, failure after first cancellation, removal, re-registration and return after another character's completion.
- [ ] **Step 7.** Commit `git commit -m "Preview departures and preserve remaining bastion rewards"`.

### Task 6: Single-bastion migration

**Files:** Create `scripts/bastions/migration.js`. Modify `scripts/settings.js`, `scripts/standard-boons-data.js`. Test `test/migration.test.mjs`.

**Interfaces:** Consumes `validate(r: Registry, actors: Map): string[]`. Produces `prepareMigration(store: Store): Migration` and `commitMigration(store: Store, plan: Migration): Promise<void>`. `Migration` holds legacy snapshot, proposed registry, claim mappings and unresolved decisions.

- [ ] **Step 1.** Write `duplicate paid claims survive two migrations` (F3). Seed four rewards with `claimedUserIds: [p,p]` and explicitly map both claims to a.

```js
await commitMigration(store,plan)
const snapshot = structuredClone(store.data)
await commitMigration(store,plan)
assert.deepEqual(store.data,snapshot)
assert.equal(pool.remaining,2)
assert.deepEqual(pool.claims,[a,a])
assert.equal(store.data.registry.defaults.sharedOnly,true)
```
- [ ] **Step 2.** Run `node --test test/migration.test.mjs` expecting missing migration.
- [ ] **Step 3.** Implement `prepareMigration` in `migration.js` without writes. Preserve legacy actor, manual flag, permissions, sync, tables, facility limits and `limitGlobalAdvance`. Suggest controllers' assigned characters, retain observer-only access and require GM resolution of ambiguous membership. Keep unknown starters as site work unless assigned.
- [ ] **Step 4.** Implement `commitMigration` there through Task 2. Save the original config and affected legacy claim data before conversion. Count each used unit once, hold ambiguous claims for review without guessing forfeitures, and mark complete only after verification. Skip disabled and already migrated worlds. Keep old settings callbacks from independently syncing ownership.
- [ ] **Step 5.** Run `node --test test/migration.test.mjs` expecting PASS for F3, unresolved identities, interrupted migration, absent host and disabled sharing. Check facilities, wallets and venture progress unchanged.
- [ ] **Step 6.** Commit `git commit -m "Migrate single shared bastions without reopening rewards"`.

## Phase 3 — Levels, turns and GM controls

### Task 7: Site levels and slot tables

**Files:** Create `scripts/bastions/levels.js`. Modify `scripts/shared-bastion.js`, `scripts/sheet.js`, `scripts/main.js`. Test `test/levels.test.mjs`.

**Interfaces:** Consumes `route(r: Registry, uuid: string): {kind:string, host:string|null}`. Produces `effective(mode: string, levels: number[], previous: number, manual: number): number` and `slots(r: Registry, site: Site, level: number): {normalSpecial:number, ventureSpecial:number}`.

- [ ] **Step 1.** Write `Manual resets the automatic floor` (F4).

```js
assert.equal(effective("highest",[5,10],5,5),10)
assert.equal(effective("average",[5,10],5,5),7)
assert.equal(effective("lowest",[5,10],10,5),10)
assert.equal(effective("highest",[],10,5),10)
const reset = effective("manual",[5,10],10,4)
assert.equal(reset,4)
assert.equal(effective("lowest",[5,10],reset,4),5)
```
- [ ] **Step 2.** Run `node --test test/levels.test.mjs` expecting missing policies.
- [ ] **Step 3.** Implement `effective` in `levels.js`. Default Manual to the existing flag and real-level fallback. Persist the achieved level on membership, mode and member-level changes, including read-only members and excluding guests. Preserve the last value if roster data is incomplete.
- [ ] **Step 4.** Implement `slots` there with per-table fallback. Replace singleton level and global slot changes in sheet and facility browser paths with host-scoped reads. Display over-limit warnings, retaining every facility. Leave basic facilities and classes alone.
- [ ] **Step 5.** Run `node --test test/levels.test.mjs` expecting PASS including alternating A, B and personal sheets with different overrides and unchanged global CONFIG.
- [ ] **Step 6.** Commit `git commit -m "Resolve levels and special facility slots independently"`.

### Task 8: Select sites and guard all advancement paths

**Files:** Create `scripts/bastions/turns.js`. Modify `scripts/shared-bastion.js`, `scripts/engine.js`, `scripts/standard-boons.js`, `tools/check-engine-duration-scope.cjs`. Test `test/scope.test.mjs`.

**Interfaces:** Consumes `route(r: Registry, uuid: string): {kind:string, host:string|null}`. Produces `selectSites(r: Registry, eligible: string[], selected: string[]|null): string[]` and `durationOwners(r: Registry, host: string): string[]`. Null means All. Cancel returns before selection.

- [ ] **Step 1.** Write `two towns and an apartment` with all five personal sites potentially eligible.

```js
const all = [A,B,a,b,c,d,e,A]
assert.deepEqual(selectSites(r,all,null),[A,B,e])
assert.deepEqual(selectSites(r,all,[B]),[B])
assert.deepEqual(selectSites(r,all,[]),[])
assert.deepEqual(durationOwners(r,A),[A,a,b])
assert.deepEqual(durationOwners(r,e),[e])
```
- [ ] **Step 2.** Run `node --test test/scope.test.mjs` expecting missing selectors.
- [ ] **Step 3.** Implement `selectSites` in `turns.js`. Respect migrated shared-only mode, skip missing hosts with warnings and allow empty registered sites only by explicit selection. Preserve native eligibility for personal sites.
- [ ] **Step 4.** Implement `durationOwners` there. Replace the all-visible-character scan in `collectBastionDurationActors` and deduplicate by owner UUID plus effect ID. Replace the obsolete visibility regex in `tools/check-engine-duration-scope.cjs` with execution of the scope tests.
- [ ] **Step 5.** In `patchDndBastionAdvance` guard direct `advanceAllFacilities` calls including rest and calendar. Preserve native return shape and options, including `turn:false`, `performUpdates:false` and `summary:"auto"`. Skip dormant work, never proxy a member's rest and ensure calendar days alone cannot trigger a venture or boon turn. Apply the guard to message processing too.
- [ ] **Step 6.** Run `node --test test/scope.test.mjs` and `node tools/check-engine-duration-scope.cjs` expecting PASS including empty hosts, removed hosts, a member rest, calendar-only updates and identical local effect IDs on different actors.
- [ ] **Step 7.** Commit `git commit -m "Isolate site advancement across turns, rests and calendar days"`.

### Task 9: Recoverable native turn batches

**Files:** Modify `scripts/bastions/turns.js`, `scripts/shared-bastion.js`, `scripts/engine.js`, `scripts/main.js`, `scripts/chat.js`, `scripts/standard-boons.js`. Test `test/batches.test.mjs`.

**Interfaces:** Consumes `selectSites(r: Registry, eligible: string[], selected: string[]|null): string[]` and `runOnce(store: Store, id: string, revision: number, work: (r: Registry) => Promise<void>): Promise<string>`. Produces `advance(store: Store, batch: Batch): Promise<Report>`. `Batch` freezes id, revision, selected hosts and native duration. `Report` lists completed, skipped, failed and uncertain sites.

- [ ] **Step 1.** Write `lost GM after B wrote its facilities` (F5). Interrupt the first run before B's receipt, recover with the same batch and a new GM.

```js
const report = await advance(reconnectedStore,batch)
assert.deepEqual(report.uncertain,[B])
assert.equal(nativeCalls[A],1)
assert.equal(nativeCalls[B],1)
assert.equal(historyWrites,1)
assert.equal(boonTicks[A],1)
```
- [ ] **Step 2.** Run `node --test test/batches.test.mjs` expecting missing advance.
- [ ] **Step 3.** Implement `advance` in `turns.js`. Resolve the target set before writing history. Record one native global turn for each nonempty confirmed batch, using the system path where available. Persist the same duration and per-site stages across retries. Revalidate the roster and reject moved sites pending review.
- [ ] **Step 4.** Adapt `advanceAllBastions` in `shared-bastion.js` to call the per-actor native operation once per selected site. Check capabilities on supported versions, fail closed on unsupported shared paths. Do not invoke the unrestricted original as a fallback.
- [ ] **Step 5.** Correlate `createChatMessage` and `processActorVenturesFromBastionMessage` with site and turn IDs. Preserve processed flags and facility locks. Await single completion for orders, hirelings, windows, boons, effects and results. Scope whispers to allowed viewers and prompts to eligible controllers with GM fallback. Recheck responses without holding the queue across player input.
- [ ] **Step 6.** Return per-site results. Retry only provably unstarted work, skipping completed sites. For interrupted writes show the GM evidence and require reconciliation before resuming. Verify receipts before retrying history, grants or native updates.
- [ ] **Step 7.** Run `node --test test/batches.test.mjs` expecting PASS for F5, duplicated messages, simultaneous transfers, partial failure, scoped whispers and zero history writes on cancellation.
- [ ] **Step 8.** Commit `git commit -m "Advance selected sites once and reconcile interrupted turns"`.

### Task 10: Manager, sheet entry points and acceptance

**Files:** Create `templates/dialog/bastion-selection.hbs`, `templates/dialog/bastion-change.hbs`. Modify `scripts/shared-bastion.js`, `scripts/sheet.js`, `scripts/chat.js`, `scripts/standard-boons.js`, `scripts/engine.js`, `scripts/main.js`, `scripts/settings.js`, `scripts/constants.js`, `templates/apps/shared-bastion-config.hbs`, `styles/indy-ventures.css`, `lang/en.json`, `README.md`. Test `test/manager.test.mjs`.

**Interfaces:** Consumes `prepareMigration(store: Store): Migration`, `commitMigration(store: Store, plan: Migration): Promise<void>`, `previewExit(r: Registry, site: Site, members: string[], destination: string|null): Exit`, `applyExit(store: Store, exit: Exit): Promise<void>` and `advance(store: Store, batch: Batch): Promise<Report>`. Produces `openManager(host?: string): Promise<void>` and `chooseSites(r: Registry, eligible: string[]): Promise<string[]|null>`.

- [ ] **Step 1.** Write `both editors, one revision` with two GM views opened on A. After one saves, submit the other, cancel the picker and check the stored state.

```js
assert.equal(staleView.refreshed,true)
assert.equal(store.data.registry.revision,1)
assert.equal(await chooseSites(r,[A,B,e]),null)
assert.equal(historyWrites,0)
assert.equal(route(r,e).host,e)
```
- [ ] **Step 2.** Run `node --test test/manager.test.mjs` expecting missing editor and picker.
- [ ] **Step 3.** Implement `openManager` in `shared-bastion.js` using `SharedBastionConfigApplication`. List actor or location, level, mode, members and warnings. Support registration, opening a host, access and slot editing, direct transfers and removal. Route all saves through Task 2 and refresh stale views. Register and localize the templates.
- [ ] **Step 4.** Wire the ready hook to offer the GM the migration preview before activation. At cutover replace singleton config, actor, user and whisper lookups with explicit site resolution across all callers. Confirm with `git grep -nE "getSharedBastionActor|getSharedBastionConfig|getUserSharedVenturePermissionName|getVentureSummaryWhisperUserIds" -- scripts` that no shared action silently uses a first or default site. Use `bastion-change.hbs` for review of assignments, claim holds, departures and interrupted operations. Allow explicit confirmation or cancellation. Show host removal separately. No implicit edits during render.
- [ ] **Step 5.** Wire standard and Tidy tabs to the same editor and member context. Keep guest personal tabs intact with a separate observable-site list. Gate sheet actions, old chat controls, order placement and facility edits consistently. Check that read-only members and guests cannot answer prompts.
- [ ] **Step 6.** Implement `chooseSites` in `shared-bastion.js` using `bastion-selection.hbs`. Keep Advance All as default with native confirmation. Offer Choose Bastions and always-ask preference, showing members, empty sites and missing actors. Return before `advance` on cancel or no selection.
- [ ] **Step 7.** Update `README.md` with the two-town walkthrough, migration backup and recovery, ownership limits, forfeiture examples, turn recovery and controls. Run `node --test test/manager.test.mjs`. Expect zero failures.
- [ ] **Step 8.** Complete the acceptance checks below, recording version pairs, observed counts and any unavailable checks. Do not claim compatibility for a check that could not run.
- [ ] **Step 9.** Commit `git commit -m "Expose shared site management and selective turns in Foundry"`.

## Acceptance checks

- [ ] Run from the repository root in PowerShell. Require zero test failures, both existing checks passing and no whitespace errors.

```powershell
node --test (Get-ChildItem -Path test -Filter '*.test.mjs' -File).FullName
node tools/check-standard-boons.cjs
node tools/check-engine-duration-scope.cjs
git diff --check
```

- [ ] On disposable compatible pairs covering Foundry 13 and 14, dnd5e 5.3.0 and 6.1.2, exercise standard sheets and Tidy where available. Start from disabled sharing and from a legacy world. Cancel, migrate, reopen twice and compare balances, order progress, stock, permissions and the original backup.
- [ ] Run A, B and e with two GM sessions and two players. Advance All yields three site updates and one history entry. Choosing B advances only B. Cancel, rest a and advance one calendar day separately. Inspect durations, hirelings, summaries, prompts and purchase windows. Check the migrated shared-only preference before and after opt-in.
- [ ] Race the last reward. Transfer a mid-order, rejoin after completion, then remove and restore A. Verify no refund, one release, no leaked permissions, old exclusions retained and no catch-up. Test a stale sheet and old chat button as an observer.
- [ ] Disconnect the active test GM during a batch and a transfer. Reconcile as replacement GM. Compare receipts with native documents and verify exactly one grant, cancellation or tick where due. Record any unresolved discrepancy before release consideration.
