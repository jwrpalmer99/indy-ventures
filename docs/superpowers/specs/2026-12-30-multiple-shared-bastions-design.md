# Multiple shared bastions in Indy Ventures

Draft for review · 30 December 2026 · [Issue #2](https://github.com/jwrpalmer99/indy-ventures/issues/2)

## Outcome

Two pairs of characters can run separate shared bastions in different towns while a fifth character keeps a personal apartment. A GM can advance all three once or choose a subset. No group can spend another group's funds or claim its rewards. Existing single-bastion worlds keep their facilities and progress.

## Approaches

The chosen **hybrid** approach combines a GM manager for the whole world with the same editor accessible from each shared bastion sheet. A central editor alone makes local changes less convenient. Sheet-only editing makes transfers and spotting duplicate membership harder. Both entry points share one configuration and validation path.

## Managing a bastion

Use the existing Indy Ventures settings entry for a list of shared bastions showing location or actor name, effective level, mode, members and warnings. GMs can register a dedicated D&D 5e character actor, open it, edit settings, transfer members and remove a registration. The sheet's GM edit controls open the same settings for that bastion. Keep the shared sheet and both standard and Tidy sheet integration.

Each character belongs to at most one shared bastion. A registered bastion actor cannot be a member. Use stable world actor UUIDs, never names, token copies or the player's current assigned character, as membership keys. Keep one versioned world configuration with defaults and per-bastion entries. Store facilities, ventures, orders, treasury and boon progress on their existing actors and items. Both editors must reject stale saves and refresh after changes.

Joining makes the personal bastion dormant. Keep all its data and stop orders, spending, collection and turn progress, including via old cards, rests and calendar advancement. The character's existing Bastion tab opens their shared bastion. Unassigned characters use normal personal behaviour. Leaving resumes the personal bastion without catch-up. A transfer goes straight to the destination. No facilities, currency or orders move between bastions.

Removing a shared bastion from the manager makes its actor dormant until a GM registers the same actor again. Keep a record keyed by its UUID so it never falls into the personal bastion list. A separate GM confirmation previews all departures and their penalties. Apply those rules, revoke shared access, and preserve remaining facilities, balances, level, reward pools and claim history. Block turns, calendar progress, spending and collection during dormancy. Re-registering restores the saved site without catch-up, automatic re-enrolment or reversal of forfeitures.

## People, characters and access

- Membership, costs, rewards and individual claim limits follow characters. Foundry users still authenticate and control their characters. A controlling player gets Owner by default for a new membership. The GM can reduce access. Retain existing per-facility permission caps and optional ownership sync.
- A non-member has no access by default. The GM can grant Observer access for a specific bastion. Observers can view permitted facilities, venture results, balances and progress. They cannot order, answer prompts, spend or collect. An observer's own Bastion tab stays unchanged. Offer a separate list of observable bastions and preserve access via the actor directory where permitted.
- Default to the eligible character whose tab opened the sheet. If a card or direct sheet has several eligible characters, ask which is acting and show the payer or recipient before confirmation. A GM can act for a named member. Two users controlling the same character share one claim limit. A user controlling two eligible characters has two distinct entitlements.
- Check the requesting user, acting character, bastion, facility, permission and current entitlement again on the authoritative GM before a write. Hide unauthorised results, restrict prompts to eligible controllers and retain GM fallback. Sync only the relevant actor's ownership. Restore module-managed grants when removed, preserve unrelated manual changes and warn about incompatible native ownership when sync is off. Foundry's native controls use user-level ownership. Character selection governs Indy transactions.

## Levels and slots

Manual is the default and preserves the existing GM level control and real-level fallback. Highest, Lowest and Average use all member character levels, excluding guests. Round averages down. Recalculate on membership, level or mode changes. Automatic modes retain the highest effective level reached, including switches between automatic modes. An empty roster retains its level. The GM can deliberately lower the level in Manual mode and that becomes the baseline for future automation. Never delete facilities on a level change.

Use global default normal and venture facility slot tables with optional per-bastion overrides. Apply the effective level to eligibility, facility searches, slot limits and sheet display without changing character classes. Preserve existing D&D handling of basic facilities.

## Turns

**Advance All** defaults to every active shared bastion and each eligible unassigned personal bastion, deduplicated by actor. Offer **Choose Bastions** on demand and a GM setting to show the checklist every time. List eligible personal and shared sites with members. Cancelling or selecting none changes nothing. Preview missing actors and skip them with a GM warning. Never silently fall back to advancing every character.

Use the system's own facility processing and calendar rules. Record one global turn for a confirmed batch, respecting system version support. A selected bastion's ventures, orders, hirelings, purchase windows, boons and effects advance once. Personal or shared sites left out wait for a later turn. Respect separate calendar day progression for active sites. A member resting cannot accidentally advance the entire shared bastion. Restrict character effect duration updates to the advancing site's members and deduplicate effect IDs. Preserve personal facility progress during dormancy.

Keep prompts, results and failure handling scoped to the correct bastion. Serialize advances and membership changes through the active GM. Reject duplicate actions, recheck old card requests, and report partial failures per site. A retry must skip already processed turns. Preserve the existing turn-message and facility locks.

## Leaving, transferring and rewards

Before confirming, show the character, source, destination, affected boons, remaining time, costs forfeited and rewards lost. Cancelling leaves everything untouched. Confirming cancels every unfinished shared facility boon initiated by that character, releases committed hirelings and returns **no money or resources**. No configurable refund. Other members' work continues. Collected items and rewards stay with the character.

Unclaimed completed rewards stay with the source bastion. Check membership at collection time. A new member can collect a reward completed before they joined, subject to permissions, stock, claim limits and forfeiture. A member who was away when another member's boon completed can collect it on returning.

Record a departing character's exclusion against each completed pool with stock remaining, keyed by the individual boon instance. Rejoining never restores access to that pool, even where repeat collection is allowed. Exclusion does not consume a reward or prevent collection from a later instance of the same boon. Preserve prior claims and the existing repeat-collection option. Persist the initiating character on new work and character IDs on claims. Keep facility-wide and bastion-wide limits shared. Recheck eligibility inside the write lock and recover interrupted transfers without double cancellation or grants.

## Migration and compatibility

On first use the GM migrates the existing single configuration once, keeping its actor, manual level, slot tables, permissions, ownership preference, facility limits and all financial data. Keep the original configuration for recovery. Worlds with sharing disabled retain normal behaviour. Preserve the previous shared-only turn restriction for migrated campaigns until the GM chooses the new default. New setups default to Advance All.

**Proposed migration safeguards.** Suggest members from existing owners' assigned characters and preserve observer-only access. Ask the GM to resolve ambiguous assignments before changing membership or access. Existing active boons lack an initiator. Keep them running as bastion work unless the GM assigns a starter. Preserve prior user claims and quantities. Map unambiguous claims to characters and hold ambiguous claims for GM review without reopening used stock. Never infer a forfeiture from an unknown identity.

## Proposed defaults for review

- Empty registered bastions retain their facilities, funds and levels. Pause them until repopulated unless the GM explicitly selects them.
- Keep venture treasury and the shared actor's operating funds separate from members' wallets. Preserve the configured deficit rules, including the shared actor's funds for automatic loss coverage. Personal boon costs, payouts, treasury withdrawals and individual rewards use the acting character. Venture boon purchases still draw from the facility treasury and venture modifiers still apply to the facility. Never select an arbitrary member to cover a deficit.
- Missing actors require GM repair and do not trigger automatic forfeitures.

## Verification and scope

Test the five-character example, two characters controlled by one user, two users controlling one character, observer access and stale cards. Verify one advance per eligible site, selective advancement, no double duration ticks, personal dormancy, all four level modes, level retention and slot overrides. Test no-refund transfers, rejoining before and after completion, new members claiming older stock, removal and re-registration, competing claims, interrupted writes and a second migration run. Check standard and Tidy sheets, native calendar and rest handling and existing supported Foundry and D&D versions.

No teleportation automation, shared membership in multiple bastions, facility relocation or new economy rules. The builder chooses storage field names, layout details, hook adapters and automated test infrastructure. No live data changes during design review.
