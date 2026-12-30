# Shared Bastions in Indy Ventures

This guide follows two shared bastions and a personal apartment. Mira and Bren run Sharn Workshop. Kara and Oren run Wroat Inn. Tess keeps her own place.

[Player guide](#for-players) · [GM setup](#1-register-a-host) · [Turn settings](#5-set-turn-defaults) · [Transfers](#7-preview-a-transfer) · [Facility slots](#9-override-facility-slots-for-one-site)

## For players

Open the **Bastion** tab on your character sheet. Mira sees Sharn Workshop, Oren sees Wroat Inn and Tess sees her apartment. Your personal bastion pauses while you belong to a shared one. It resumes when you leave, without making up missed turns.

* **Starting work** — Check which character is paying before you confirm a facility order. Venture purchases use the venture's treasury.
* **Collecting a reward** — Choose the receiving character. By default, each character may collect once per completed order while stock lasts. Sharing control of a character with another player doesn't give that character a second claim.
* **Observing** — If the GM grants guest access, open **Shared Bastions** and use **Open sheet**. An Observer can inspect permitted progress and results. Only authorised members can spend or collect.

## Before the GM starts

Enable bastions in the D&D5e system settings. As the active GM, open **Configure Settings → Module Settings → Indy Ventures → Shared Bastions**. If you already have a shared bastion, back up the world and [review the existing roster and claims](../../../README.md#migration-and-recovery) before adding another site.

## 1. Register a host

Create a dedicated character actor for each site in the world. This actor holds the site's facilities and funds. In the example, Sharn Workshop is already registered. Select **Wroat Inn** under **Dedicated character actor** and click **Register or restore bastion**. Keep the host separate from the characters who will use it.

![Wroat Inn selected as the next host beneath Sharn Workshop](01-register-host.jpg)

## 2. Enrol a character

Set **Location** to Wroat Inn and **Manual level** to 6. Leave **Manual** selected to control the level yourself. **Highest**, **Lowest** and **Average** follow member levels, with averages rounded down. Automatic policies keep the highest level already reached even when a member leaves.

Kara is already a member in the example. Choose **Oren Reed** under **Enrol a character**, then click **Save bastion**. Save after each addition. New members start as Owners. A character already enrolled elsewhere must [leave or transfer](#7-preview-a-transfer) first.

![Wroat Inn at manual level 6 with Kara Thorne enrolled and Oren Reed selected](02-enrol-character.jpg)

## 3. Check both rosters

Click **All bastions** to compare levels and members. Use **Open sheet** to run a site or **Manage** to change its setup. Personal sites such as Tess's apartment appear in the turn checklist. If names match, a short ID suffix distinguishes them. Hover over a name or the selected actor to check the full ID.

![Sharn Workshop and Wroat Inn with two different members each](03-overview.jpg)

## 4. Grant observer access

Under **Player access and observers**, set **Guest access** to **Observer** for a non-member who should be able to inspect the site. The example also caps Player2 at Observer so they keep read-only access even if a character would grant more. Click **Save bastion** to apply the change.

![Player2 configured for Observer guest access and an Observer cap at Sharn Workshop](04-observer-access.jpg)

## 5. Set turn defaults

Open **Turn and slot defaults** below the host selector. Click **Save defaults** after changing either setting.

| Setting | When enabled |
| --- | --- |
| **Choose bastions every turn** | Foundry asks for confirmation, then opens the checklist. **Advance all** in the manager also opens the checklist. |
| **Advance shared bastions only by default** | Personal sites start unchecked and automatic turns skip them. You can still select a personal site for a particular turn. |

Both options start off in a fresh setup. When upgrading a world, check whether your old shared-only preference carried over.

![Turn and slot defaults with both turn restrictions off and split facility slots enabled](05-turn-defaults.jpg)

## 6. Advance one site

To run just the inn, click **Choose bastions** in the manager and leave only **Wroat Inn** checked. Click **Advance selected**. Sharn Workshop and both personal bastions in the screenshot stay on their current turn. Close the checklist or submit it with nothing checked to skip the turn.

![Wroat Inn is the only selected bastion in the turn picker](06-choose-bastions.jpg)

**For a normal party turn**, press Foundry's **Advance Bastion Turn** button and confirm. With both options off, each populated shared site and each eligible personal site advances once. You don't need to press **Advance all** afterwards. That would start another turn.

With D&D5e calendar tracking enabled, Foundry calls this button **Maintain Bastion**. It processes turn-based work without adding days to orders. The calendar handles elapsed time. With **Integrate with Bastion Turns** enabled, Indy Ventures processes ventures at each advancing site.

Empty sites stay paused unless you select them. If Foundry reports a missing actor or an interrupted turn, [review the affected site](../../../README.md#migration-and-recovery) before running another turn.

## 7. Preview a transfer

At Sharn Workshop, click **Leave or transfer** beside Mira Vale. Select **Wroat Inn** and click **Preview** to review what the move would cost.

![Mira Vale with Wroat Inn selected as her destination](07-transfer.jpg)

## 8. Check the cost before confirming

Mira would forfeit 50 GP on her unfinished spyglass and release one hireling. The crafting supplies would stay at Sharn, and Mira would lose further claims on that reward. Close the preview to keep her at Sharn or click **Confirm departure** to proceed.

![Sharn Workshop departure preview showing the spyglass order and crafting supplies](08-departure-preview.jpg)

A transfer takes Mira straight to Wroat. Her personal bastion stays paused. To resume it instead, choose **Leave and resume personal bastion** as the destination. Returning to Sharn later won't restore a forfeited claim. Rewards she already collected remain hers.

To retire an entire site, use **Remove registration** and review the consequences for all members. Its host stays dormant with its facilities and funds. Register the same actor again to restore the site, then enrol its members again.

## 9. Override facility slots for one site

Open **Manage → Facility slot overrides**. With **Split** selected, set the normal and venture limits separately. Each pair gives a level and its slot limit. For example, `9:4` grants four slots at level 9. Click **Save bastion** to apply the override to this site.

![Sharn Workshop with separate normal and venture facility slot limits](09-facility-slots.jpg)

In this example, the level 9 workshop can have four normal special facilities and two venture facilities. Choose **Use defaults** to follow the world settings again.

[Return to the Indy Ventures README](../../../README.md#shared-bastions)
