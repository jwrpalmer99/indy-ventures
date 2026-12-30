# Indy Ventures

Indy Ventures adds business-style ventures to D&D5e bastions in Foundry VTT. A bastion can run an apothecary, tavern, cult, workshop, or other venture, earn or lose gold each bastion turn, and spend venture treasury on configurable rewards.

Build and manage facilities on D&D5e character sheets. You can run personal bastions, shared bastions, or both in the same world.

[Set up shared bastions with screenshots](docs/screenshots/shared-bastions/README.md) · [Advance a turn](#advancing-a-bastion-turn) · [Upgrade from one shared bastion](#migration-and-recovery)

<img width="1486" height="695" alt="venture_image" src="https://github.com/user-attachments/assets/3b92fa94-5793-448f-a28a-7ffa9259cf53" />

## Requirements

- Foundry VTT: `13.x` or `14.x`
- System: `dnd5e` `5.3.0+`
- D&D5e bastions must be enabled in the D&D5e system settings.
- Optional: compatible with `tidy5e-sheet` character sheets.

## What It Adds

- Venture controls on D&D5e special facilities.
- Profit and loss rolls when a bastion turn advances.
- Venture treasury, growth, setbacks, and failure tracking.
- Boons that players can buy from venture treasury.
- Example venture facilities in the **Indy Ventures** compendium folder.
- Multiple shared bastions alongside personal bastions, with a shared roster and separate funds for each site.
- Optional separate slot limits for normal special facilities and Indy Venture facilities.
- A dedicated **Shared Bastion Sheet** for shared bastion actors.

## GM Setup

1. Enable D&D5e bastions in the D&D5e system settings.
2. Make sure the bastion actor can use bastions. For shared bastions, a GM can set a **Manual level** under **Manage bastion** instead of adding character class levels.
3. Add a special facility to the bastion.
4. Open the facility item and go to **Details -> Venture Automation**.
5. Check **Enable Venture**.
6. Set the venture name, profit die, loss die, GP per point, and growth options.
7. Click **Open Boon Editor** to add rewards players can buy with venture treasury.
8. [Advance a bastion turn](#advancing-a-bastion-turn) when the party is ready.

The module includes example venture facilities in **Compendium Packs -> Indy Ventures -> Venture Facilities**. You can drag these into a bastion and adjust them for your campaign.

A GM must be connected to process turns and player transactions. With multiple GMs online, one GM handles the writes. A player request uses a temporary whisper to that GM so Foundry can identify the sender. The module removes the request after processing it. Delegated roll and loss coverage prompts also use temporary whispers. Shared venture rolls respect room permissions and any narrower Foundry roll mode.

Finishing an order during a calendar update does not count as a bastion turn. Advancing the party together ticks each timed reward once, even if a character also has a personal bastion.

## Player Use

When a bastion turn advances, the assigned player may be asked to roll profit and loss for their venture. After the turn resolves, the chat card shows each venture's result:

- Profit and loss totals.
- Net gold gained or lost.
- Current venture treasury.
- Available boons.
- A button to pay venture treasury out to the character, if allowed.

Each venture section in the chat card can be collapsed or expanded. If you can manage that venture, it starts expanded. If you can see it but cannot manage it, it starts collapsed.

## Boons

Boons are rewards that can be bought from a venture's treasury. A boon can grant an item, apply an effect, or simply represent a campaign reward you describe in the boon text.

In the boon editor, a GM can set:

- Name, cost, and description.
- Reward item or effect.
- How often the boon can be bought each turn.
- When purchases are allowed. **Profit only** allows a gain or a break-even turn. **Loss only** allows a loss or a break-even turn. **Any time** works regardless of the result.
- Optional boon groups, so several boons can share a purchase limit.

Use the current turn's card for purchases and withdrawals. A failed venture keeps its venture slot and stops selling boons. A withdrawal or an individual reward goes to the chosen member on a shared site, or to the personal bastion owner. Venture purchases draw from the facility treasury. Venture modifiers apply to that facility. Automatic loss coverage uses the operating funds of the host, never a member selected at random.

A shared party effect goes to that site's members, including offline characters. The boon editor preserves existing party scope and custom reward icons.

## Facility Boons

Facility boons are separate from venture boons. They can be configured on normal D&D5e bastion rooms and facilities, including basic facilities, special facilities, and facilities shown on the **Shared Bastion Sheet**. They do not use venture treasury, venture dice, profit/loss rolls, purchase windows, or venture-only reward options.

GM controls for facility boons are only shown while the bastion sheet is in edit mode. Open the boon editor on a facility to set:

- Name and bastion-turn duration.
- GP cost paid by the character starting the boon.
- GP reward and optional item or active-effect reward.
- Required hirelings assigned to that facility.
- How many times that facility can start boons each bastion turn.
- The total number of facility boons the bastion can start each bastion turn.
- How many reward claims are available when the boon completes.

Costs are paid from the starting character's currency and can auto-convert equivalent coins, such as platinum to gold. On a non-shared bastion, completed rewards are collected by the bastion owner character. If a boon grants multiple copies of an item, the module adds them as one stacked reward item instead of separate copies.

On a shared bastion, confirm who pays when starting work and who receives a reward on collection. A character can normally collect once per completed order, even if several players control them. A player who controls two members can collect separately for each one. Clear **Limit shared rewards to one per character** to allow repeat claims while stock lasts.

Set a facility or bastion start limit to \`0\` for unlimited starts. Cancelling work frees its hirelings. The cost and the start still count for that turn.

## Shared Bastions

The active GM can open **Configure Settings → Module Settings → Indy Ventures → Shared Bastions**. On a shared sheet in edit mode, **Manage bastion** opens the same editor. If you already use a shared bastion, [review the migration steps](#migration-and-recovery) before registering anything.

![Shared Bastions manager with separate rosters for the level 9 Sharn Workshop and level 6 Wroat Inn](docs/screenshots/shared-bastions/03-overview.jpg)

### Two towns and an apartment

1. Create a dedicated character actor for each site. Register **Sharn Workshop** and **Wroat Inn** separately. A host holds the site's facilities and funds and cannot also be a member.
2. Open **Manage** and enrol Mira and Bren at Sharn, then Kara and Oren at Wroat. Click **Save bastion** after each enrolment. Leave Tess with her personal apartment.
3. On a standard or Tidy sheet, a member's **Bastion** tab opens their shared site. A character can belong to one site at a time. Their personal orders, spending and progress pause until they leave. Tess still sees her apartment.

[See the illustrated GM and player guide](docs/screenshots/shared-bastions/README.md) for enrolment, observer access, transfers and facility limits.

### Advancing a bastion turn

Use **one** of these controls per turn. With the default settings, Sharn, Wroat and Tess's apartment each advance once. The four members' personal bastions stay paused.

| GM control | What happens |
| --- | --- |
| D&D5e **Advance Bastion Turn** | Foundry asks for confirmation. Confirming runs the default selection unless you enabled **Choose bastions every turn**. |
| Shared Bastions → **Advance all** | Review the list of eligible sites and click **Advance**. If you enabled the checklist for every turn, it opens instead. |
| Shared Bastions → **Choose bastions** | Pick sites for this turn only and click **Advance selected**. Closing the checklist or submitting an empty selection skips the turn. |

![Only Wroat Inn is checked, leaving Sharn and the personal bastions unchanged](docs/screenshots/shared-bastions/06-choose-bastions.jpg)

Under **Turn and slot defaults**, **Choose bastions every turn** opens the checklist after Foundry's confirmation. **Advance shared bastions only by default** excludes personal sites from the default selection. You can still tick them manually. Migration preserves the old shared-only setting.

By default, empty shared sites pause. You can select them explicitly. If an actor is missing, restore the original actor with its ID before editing the roster. With D&D5e calendar tracking enabled, the button reads **Maintain Bastion** and the calendar handles elapsed days.

### Access and level

New members start as Owners. Lower a character's role or cap a player's access in **Manage**. Facility permissions can restrict access further. Grant a non-member Observer access under **Player access and observers**. They can open the site from Shared Bastions to inspect permitted results and progress. They cannot place orders, spend, claim or answer prompts. A GM can act for a named member. Check the selected character on cards and direct sheet actions.

**Sync actor ownership** manages the host's native Foundry permissions. Native controls use player ownership. Indy transactions also check the chosen character. If you turn sync off, review the host's permissions in Foundry, including any manual grants. Removing a grant preserves later manual changes.

**Manual** uses the specified level or the host's character level when blank. **Highest**, **Lowest** and **Average** use all members, with averages rounded down. Automatic policies keep the highest effective level reached, even after departures or switching between automatic policies. To lower it deliberately, save a lower Manual level before switching back. Facilities remain in place. Override the default slot tables under **Facility slot overrides**.

### Leaving and removing a site

Choose **Leave or transfer** to preview the consequences. A character leaving Sharn forfeits the cost of any unfinished facility boons they started there. Those orders are cancelled and hirelings released. Completed rewards stay at Sharn. The departing character loses any further claims on those particular rewards, even after returning. Already collected rewards stay with their recipients. A later order is a new pool. Any current member without a forfeiture can claim remaining stock subject to the claim limit, even if they joined after completion.

Leaving resumes personal progress without catch-up. A transfer goes directly to the destination. Funds, facilities and orders stay at their original site. **Remove registration** previews all departures and pauses the host. Registering that same actor restores its level, facilities, balances and remaining stock. Enrol members again explicitly. Prior claims and forfeitures still count.

### Migration and recovery

Back up your world first. If sharing was enabled, the active GM reviews the old host, owners and prior claims before migration. Correct proposed assignments or choose to skip enrolment. Map every historical claimant to a character. Each paid claim consumes stock, even when two map to one character. Leave an unknown starter blank to keep the order as site work. Cancelling before migration keeps the old configuration. The manager can reopen the review.

The module retains the legacy setting and an original snapshot of the configuration and affected orders in the hidden world setting `indy-ventures.bastionBackup`. Use this snapshot for comparison during repair. Restore a full world backup for a full rollback. During an interrupted migration the affected sites pause. Resume the same migration with the same assignments. If all changes were saved and only the completion record was interrupted, the active GM can finish it without converting the rooms again. A previously enabled shared-only turn restriction remains on until you clear it in **Turn and slot defaults**.

For an interrupted departure or turn, use **Review and resume**. Check the indicated site's order progress, payments, effects and chat messages against native turn history where available. Finish missing work manually before marking an uncertain step complete. Verified steps are skipped on resume. Do not start another batch to repair one site.


## Facility Slots

By default, D&D5e handles bastion facility limits.

If you enable **Split Special Facility Slots** in the shared bastion settings, normal special facilities and Indy Venture facilities get separate limits. For example, at level 5 you can allow:

- 2 normal special facilities.
- 6 Indy Venture facilities.

Use `level:slots` entries in the settings, such as:

- Normal special facilities: `5:2, 9:4, 13:5, 17:6`
- Indy Venture facilities: `5:6`

If the Indy Venture slot total is `0` for the shared bastion level, the Indy Venture Facilities section is hidden unless the bastion already has venture facilities to show.

Basic facilities are left to normal D&D5e behavior.

## Module Settings

- **Integrate with Bastion Turns**: automatically process ventures when a bastion turn advances.
- **Post Venture Summary Cards**: post the venture results to chat.
- **Hide Venture Hirelings**: hide hireling slots on venture-enabled facilities.
- **Coverage Prompt Timeout**: how long to wait for a player to answer deficit prompts.
- **Roll Prompt Timeout**: how long to wait for delegated venture rolls before the GM is prompted.
- **Shared Bastions** opens the site manager and turn controls.
- **Enable Debug Logging**: show detailed console logs for troubleshooting.

## Turn Results

For each enabled venture, the module:

1. Gets profit and loss rolls.
2. Converts the result to gold using **Gold per Point**.
3. Adds profit to venture treasury or handles a deficit.
4. Updates growth, degradation, or failure.
5. Updates temporary venture effects.

If several ventures need player rolls, the prompts are sent out together where possible so players can roll without waiting for each other in sequence.

## Deficits

If a venture loses money, the GM can configure how that loss is handled:

- Use venture treasury first.
- Automatically cover remaining losses from the character's gold.
- Ask the player or GM whether to cover the loss.

If a deficit is not covered, the venture can degrade or fail depending on its configuration.

## Troubleshooting

- **I do not see the Bastion tab**: confirm D&D5e bastions are enabled and the actor is eligible for bastion features.
- **The shared bastion opens like a normal character sheet**: open the shared bastion settings as GM and save them again. This reassigns the **Shared Bastion Sheet** to the configured shared bastion actor.
- **Tidy sheets show facility slots in the wrong place**: reload Foundry after updating the module so the latest Tidy compatibility styles are active.
- **Players cannot use normal bastion controls**: in shared bastion settings, enable **Sync Actor Ownership** and give those players Owner access.
- **A player can manage the bastion but not a venture**: check the individual venture facility permissions.
- **Boon buttons are disabled**: check the boon cost, purchase window, and per-turn or group limits.
- **The chat card says the summary is stale**: use the newest venture summary card for the current bastion turn.
- **Something is not resolving as expected**: enable **Debug Logging** and check the browser console.

### Recovering an interrupted transaction

If a payment or grant stops partway through, the affected facility can remain locked. Before advancing again, the GM can inspect it in the Foundry console. Replace the example IDs with the affected documents' IDs.

```js
const api = game.modules.get("indy-ventures").api;
const room = await fromUuid("Actor.ACTOR_ID.Item.FACILITY_ID");
api.pendingSettlement(room);
```

The stage shows what the module was attempting when it stopped. Check the wallet, treasury, starts, recorded claims and granted items or effects, including every party recipient. Correct any missing or duplicate changes manually. Only then unlock the facility using the transaction ID from the record.

```js
await api.acknowledgeSettlement(room, "TRANSACTION_ID");
```

Acknowledgement only clears the lock. It does not repeat or reverse a payment. If a turn is marked incomplete, the active GM can retry that current turn using the original D&D5e bastion turn message ID. Completed facilities are skipped.

```js
await api.retryTurn(game.messages.get("MESSAGE_ID"));
```

## Compendiums

Indy Ventures includes:

- **Venture Facilities**: example venture facilities and supporting items/effects.
- **Venture Macros**: utility macros, including a macro for copying a venture to a compendium.

The copy tools save venture configuration as a fresh template. They clear the treasury, growth and purchase history, permissions, pending transactions and active facility orders. Existing facilities on character sheets keep their data.

## Local checks

Use Node.js 24 and run `npm test` from the module directory. These checks simulate Foundry documents in memory. Test the sheets, permissions, requests and turn handling with connected clients in a disposable world before publishing.
