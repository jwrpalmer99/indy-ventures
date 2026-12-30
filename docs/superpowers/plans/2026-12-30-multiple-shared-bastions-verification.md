# Multiple shared bastions verification

Implementation on the local feature branch, 30 December 2026. No live world changes.

## Automated checks

All 72 Node tests passed, together with the standard boon parser, six duration checks, undefined and unused variable checks for the module, and Git whitespace checks. Handlebars rendered the manager, editor, observer list, migration view and both review and selection dialogs with simulated Foundry helpers.

The independent review covered character identity, ownership restoration, repeated claims, manual level resets and interrupted turns. Four additional regression tests reproduced the review findings before their fixes. They cover an interrupted migration after the registry write, legacy actions during a partial conversion, responses from the wrong player or a revoked controller, and public roll mode exposing shared results.

## Offline native turn checks

Each check ran the installed system's advanceAllFacilities function against simulated actors, messages, settings and per-facility updates. The selected sites were two shared hosts A and B with two members each, plus the independent apartment E.

| D&D 5e system | Advance all | Choose B | Empty selection | Native history entries across both confirmed turns |
| --- | --- | --- | --- | --- |
| 5.3.3 | A, B, E once each | B once | None | 0, history unavailable |
| 6.1.2 | A, B, E once each | B once | None | 2 |

## Outstanding live verification

No disposable Foundry 13 or 14 client pairs were available for this run. The exact D&D 5e 5.3.0 minimum remains unverified. Before deployment, use the [acceptance checklist](2026-12-30-multiple-shared-bastions.md#acceptance-checks) with standard and Tidy sheets, two GMs and two players. Verify native calendar updates and rests, saved permissions, controller prompts, competing claims, migration, transfer recovery, and replacement GM recovery after a real disconnect.
