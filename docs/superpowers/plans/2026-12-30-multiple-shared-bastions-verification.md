# Multiple shared bastions verification

Feature branch verified on 30 December 2026. Live checks used a disposable test world.

## Automated checks

All 76 Node tests passed, along with the standard boon parser, six focused duration checks and Git whitespace checks. The suite covers duplicate names, full IDs in tooltips, and cancellation or empty selection after a native turn request. Handlebars rendered the manager, editor, observer list, migration view and both review and selection dialogs with simulated Foundry helpers.

The independent review covered character identity, ownership restoration, repeated claims, manual level resets and interrupted turns. Four additional regression tests reproduced the review findings before their fixes. They cover an interrupted migration after the registry write, legacy actions during a partial conversion, responses from the wrong player or a revoked controller, and public roll mode exposing shared results.

## Offline native turn checks

Each check ran the installed system's advanceAllFacilities function against simulated actors, messages, settings and per-facility updates. The selected sites were two shared hosts A and B with two members each, plus the independent apartment E.

| D&D 5e system | Advance all | Choose B | Empty selection | Native history entries across both confirmed turns |
| --- | --- | --- | --- | --- |
| 5.3.3 | A, B, E once each | B once | None | 0, history unavailable |
| 6.1.2 | A, B, E once each | B once | None | 2 |

## Foundry 14 GM checks

One GM client on Foundry 14.371 with D&D5e 6.1.2 verified two rosters, independent manual levels, duplicate membership rejection, observer restrictions, native turns for one and two selected sites, a replayed claim, transfer, removal and restoration. The test invoked the module's turn processing directly. The path from the D&D5e button through its confirmation was checked in the installed system source.

In a second pass the GM registered a host, enrolled members and previewed the turn and transfer dialogs. The [illustrated guide](../../screenshots/shared-bastions/README.md) uses those screens. The test world and installed module were restored from backups and verified.

## Outstanding live verification

The exact D&D5e 5.3.0 minimum and Foundry 13 remain unverified live. Before release, use the [acceptance checklist](2026-12-30-multiple-shared-bastions.md#acceptance-checks) with standard and Tidy sheets, two GMs and two players. Verify the native button, calendar updates and rests, saved permissions, controller prompts, competing claims, migration, transfer recovery and replacement GM recovery after a real disconnect.
