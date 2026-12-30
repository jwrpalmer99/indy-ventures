# Indy Ventures

Indy Ventures adds business-style ventures to D&D5e bastions in Foundry VTT. A bastion can run an apothecary, tavern, cult, workshop, or other venture, earn or lose gold each bastion turn, and spend venture treasury on configurable rewards.

The module works inside the existing D&D5e bastion experience. You still build and manage bastion facilities on character sheets; Indy Ventures adds automation, rewards, and optional shared-bastion support.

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
- Optional shared bastion support for parties that manage one bastion together.
- Optional separate slot limits for normal special facilities and Indy Venture facilities.
- A dedicated **Shared Bastion Sheet** for shared bastion actors.

## GM Setup

1. Enable D&D5e bastions in the D&D5e system settings.
2. Make sure the bastion actor can use bastions. For shared bastions, a GM can set the **Bastion Level** on the shared bastion sheet instead of adding character class levels.
3. Add a special facility to the bastion.
4. Open the facility item and go to **Details -> Venture Automation**.
5. Check **Enable Venture**.
6. Set the venture name, profit die, loss die, GP per point, and growth options.
7. Click **Open Boon Editor** to add rewards players can buy with venture treasury.
8. Advance a bastion turn as normal.

The module includes example venture facilities in **Compendium Packs -> Indy Ventures -> Venture Facilities**. You can drag these into a bastion and adjust them for your campaign.

A GM must be connected to process turns and player transactions. With multiple GMs online, one GM handles the writes. A player request uses a temporary whisper to that GM so Foundry can identify the sender. The module removes the request after processing it.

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

Use the current turn's card for purchases and withdrawals. A failed venture keeps its venture slot and stops selling boons. Venture withdrawals go to the bastion actor, including the shared host. Ordinary venture items and single-character effects also go to that actor. Venture modifiers apply to the facility.

A party effect from a shared venture goes to player-owned characters assigned to players with at least Limited access to the shared bastion, including offline players. A personal venture's party effect goes to all player-owned characters except the shared host. The boon editor preserves existing party scope and custom reward icons.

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

On a shared bastion, the starting cost is paid by the requesting player's assigned character, not by the shared bastion actor. Completed rewards are also granted to the collecting player's assigned character. The GM can set a shared reward pool, such as 3 rewards for a bastion with 5 owners. By default, each player can collect once from that pool; on shared bastions the GM can turn off **Restrict rewards to 1 per player** for a boon so the same player can collect more than once until the reward pool is empty.

Players can start available facility boons from the bastion interface if they can manage the bastion. In-progress boons show their remaining bastion turns and can be cancelled before completion with confirmation. When a bastion turn advances, facility boon progress updates automatically; completed boons show a **Collect** button.

Set a facility or bastion start limit to `0` for unlimited starts. Cancelling work frees its hirelings. The cost and the start still count for that turn.

## Shared Bastion

Shared bastion mode is for campaigns where the party manages one bastion together instead of each player having a separate bastion.

Configure it from **Configure Settings -> Module Settings -> Indy Ventures -> Shared Bastion**.

1. Choose the character actor that represents the shared bastion.
2. Choose a default player permission.
3. Set player overrides if needed.
4. Turn on **Sync Actor Ownership** if players should use D&D5e's normal bastion controls.
5. Turn on **Advance Only Shared Bastion** if the D&D5e advance button should advance only the shared bastion.

If **Advance Only Shared Bastion** is on and the host is missing, advancement stops. Select a valid host before advancing again.

When a GM chooses a new shared bastion actor, the shared default permission is set to `Owner`. Individual player overrides are left unchanged.

The shared bastion must be a real D&D5e character actor, but it does not need character class levels. GMs see a **Bastion Level** control at the top of the shared bastion sheet while the sheet is in edit mode. Set it to the party's bastion level, usually at least 5, and the module uses that fake level for bastion eligibility, facility search, and facility slot limits. If no fake level is set, the shared bastion falls back to the actor's real character level.

When shared bastion mode is enabled, the normal **Bastion** tab on a player character opens the shared bastion. The module does not add a second shared-bastion button.

The selected shared bastion actor uses the **Shared Bastion Sheet**. This sheet focuses on the bastion view and hides the normal character tabs, ability sections, level details, inventory, and other character-sheet areas that are not needed for a party bastion. The GM does not normally need to select it manually; the module assigns it to the shared bastion actor when shared bastion settings are saved.

`tidy5e-sheet` is optional. If you use it, the module keeps the same shared bastion behavior on Tidy character sheets. The player character's existing Bastion tab opens the shared bastion, the shared bastion sheet can use Tidy's bastion controls when Tidy is the configured sheet/default, and split normal/Indy Venture facility slots are shown in the bastion view.

### Shared Permissions

Shared bastion permissions control what each player can do:

- `None`: cannot see shared venture results.
- `Limited`: can see shared venture results.
- `Observer`: can see shared venture results.
- `Owner`: can manage allowed ventures, answer venture prompts, buy boons, claim treasury, and, with ownership sync enabled, use normal D&D5e bastion controls.

GMs can also set permissions on each individual venture facility. The player's actual access is capped by both permissions. For example, a player can be an Owner of the shared bastion but only an Observer on a specific venture.

Shared facilities with different audiences produce separate summary cards. Changing access affects future cards and updates. It cannot recall information already delivered.

When the shared host changes or sharing is disabled, Indy Ventures restores the sheet and ownership entries it recorded, leaving subsequent manual edits alone. Check the former host manually for grants made before this tracking was installed.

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
- **Shared Bastion**: open the shared bastion configuration window.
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
