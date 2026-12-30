# Octet remediation plan

Reviewed **29 December 2026** against [main at f26c484](https://github.com/FlashGalatine/octet-topcut/commit/f26c4841b7d014d6212ea437fe7910655272c6a2), package 1.0.6. The inventory and measurements below describe the original audit baseline.

**Sprint 0.** The lock now selects `ws` 8.23.4. [Setup](../README.md#streamerbot-setup) covers the blocking queue, installation paths and chat restrictions. Both npm audits found zero issues after a clean install. Sprint 9 completed the real queue checks after the command, data and profile safeguards were in place.

The 18 November 2026 plan reviewed the same revision. It recorded 37 unresolved findings, including one deferred family decision. This review adds nine findings, OCT-76 through OCT-84. Each has one owning sprint below. Follow-up work in other sprints contributes to the same acceptance test.

| Inventory | High | Medium | Low | Informational | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carried forward | 2 | 9 | 16 | 10 | 37 |
| Added in December | 2 | 6 | 1 | 0 | 9 |
| Total | 4 | 15 | 17 | 10 | 46 |

High and medium findings have first priority within their dependencies. The profile handoff risk applies when bot instances share an endpoint. The NFC styling finding applies only to the proposed theme.

## What the audit established

- **Bracket correctness.** A complete double-elimination Top 8 without a reset displayed six names and eight of ten matches. Both players eliminated in the first losers round disappeared. Keeping four losers rounds in a temporary browser trial showed eight names and ten matches within 1,568 of 1,728 available pixels. The same trial fit all 11 sets with a played reset. Single elimination showed all seven sets in both versions. OBS review is pending.
- **Tournament identity.** A delayed result for completed event A arrived after switching to B. The sidecar labelled A’s results with B’s URL and stopped without fetching B. In a separate test a stopped sidecar retained A after switching events and republished it on a flags change.
- **Profile identity.** When a simulated bot was replaced at the same address, the running sidecar sent its old URL to the replacement, accepted a flags command and published the first profile’s results there. This was a local simulation. Neither real bot participated.
- **Installation readiness.** The existing test suites passed with a known dependency advisory, incomplete brackets and stale updates still reproducible. A green baseline alone cannot establish readiness for a first live event.

### Integration inventory

| Surface | Evidence on 29 December | Required for first use |
| --- | --- | --- |
| NFC Streamer.bot 1.0.7 | The running action list and saved settings showed no Octet actions. No Octet queue, command or alias, HTTP maps or saved replay appeared in the installation. | Verify profile identity, maps, queue, action compilation and replay off air. Check the operator dock and browser source together. |
| Galatine Streamer.bot 1.0.7 | Closed during review. The saved actions, embedded code, queue, commands, maps and stored state showed no Octet installation. | Repeat the runtime checks separately if selected for installation. A successful NFC test cannot establish Galatine’s status. |
| OBS | No Octet source, scene or browser target in the running NFC setup. Neither saved collection had a matching browser source. No running Octet sidecar was found. | Review a temporary 1920 × 1080 transparent browser source at actual output size. Keep the program output unchanged. |
| NFC StreamKit | Eleven Octet CSS properties in its design guide. No active Octet page, event consumer or source wiring found. Static Top 8 posters, Tally’s roster and Zipper’s ticker have separate jobs. | First verify stock Octet. If an NFC presentation is wanted, test the kit’s local fonts, styling and flags in a separate StreamKit change. Preserve the poster workflow and existing overlays. |

No live tournament queries, chat messages, real Octet action runs or OBS changes were part of this audit. No deployment choice, automatic launch or shared tournament state is implied by the other plugins’ setup.

### How the baseline was tested

| Check | Result and scope |
| --- | --- |
| Clean locked installation | Node 22.24.0 and npm 11.7.0. Full and production-only `npm audit` reported the same high advisory for `ws` 8.21.1. An isolated lockfile update to 8.23.4 brought both to zero. See [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) and the [8.23.0 fix](https://github.com/websockets/ws/releases/tag/8.23.0). |
| Existing suites | `npm run verify` passed 59/59 and `npm run verify:render` passed 13/13 on both the original and the dependency trial. Supplied the undeclared `playwright-core` 1.65.0 separately with headless Edge 159. The render suite checks the DOM, without comparing pixels. |
| Additional browser checks | Local pages with synthetic messages, fixed 1920 × 1080 viewport, stock CSS and temporary NFC variants. Counted distinct names, matches and rows fully inside the frame. Checked replay order, errors and form edits. |
| Sidecar and provider | Ran the real sidecar against disposable local peers with intercepted provider responses. Exercised delayed polls, stop, reconnect, refusal, state files and profile switches. Replayed 13 scenarios through each of the keyed and keyless adapter paths with synthetic inputs. |
| Windows action checks | Compiled all three C# sources against a stand-in for `CPH`. Exercised command parsing, push, replay and a simulated broadcast failure. Launcher compile only. Real argument types, permissions, compilation and queue timing remain to be checked in Streamer.bot. |

## Decisions carried forward

All six decisions from 18 November still apply. They describe the target behavior.

1. **Chat** is limited to the broadcaster and moderators. Accept only `start`, `stop`, `pollNow`, `status`, `setFormat` and `setFlags`, case-insensitively. Keep URL, phase, interval and auto-schedule changes in the dock. Reserve internal status traffic for the sidecar.
2. **Fixtures** require `OCTET_ALLOW_STUB=1` and files confined to the repository. Normal use has no fixture access.
3. **Format and phase** changes fetch once when a URL is set, even while stopped. Flags reuse current matching data or fetch once if none is available. With no URL, save the choice and report status. Preserve the polling setting.
4. **Failure** keeps the last good picture, including its header, for the same event. The operator sees the error in the dock. Keep diagnostics off the broadcast.
5. **Poll now** performs one fetch without enabling continuous polling or losing a scheduled wait. Operators can use this to pick up a correction after completion.
6. **Changing the URL** immediately replaces the previous results and saved replay with a deliberate empty waiting state, even if the first new fetch fails. Clearing the URL also stops polling. Reapplying the same URL must preserve good results.

Use one **blocking** action queue per installation for `Octet Command` and `Octet Push`. Keep the optional launcher outside it. Status stays on the command action. Earlier Tally tests on Streamer.bot 1.0.7 observed argument overlap in 25/25 Default-queue trials and 0/25 blocking-queue trials. Repeat this with Octet. A `DoAction` receipt confirms queueing only.

## Sprint plan

**Pre-merge review corrections.** The ten findings are covered by regressions
on the affected branches. These checks use local processes, synthetic responses
and saved event data. The earlier off-air observations apply to the builds
listed below. Sprint 10 stays deferred.

| Change | Regression coverage |
| --- | --- |
| Selection and recovery | Reject placeholder providers, retry a failed save with the same URL and repeat a failed clear before and after restart. Check the saved settings and a fresh viewer. |
| Scheduling | Edit the interval during a scheduled start and check the actual wake time. Repeat Start during completion and verify that a later manual poll still works. |
| Provider data | Reject incorrect or missing event IDs and unplaceable rounds. Keep the last good bracket and polling until a valid final arrives. |
| Large grids | Complete 24 pools of 16 across request windows. Check every record, revalidate pools and cancel stale work. Preserve manual intent and provider backoff. |
| Dock and mock | Reconcile submitted URLs and phases after interruption, preserve newer edits and test the subsequent clear. Keep the mock landing page limited to the scene demo. |

**Sprint 11 release verification at 1.0.33.** The setup, protocol, provider guidance and styling examples now describe the delivered behavior. Checked the headers of all three actions and the package version on both provider routes. The verification suite parses the wire examples, exercises a command and a replay, and compares status fields with the running helper. Inspected four new synthetic previews before replacing the tracked images, including a connected dock with scheduling enabled.

An extracted package passed the offline demo, both pinned page links against an isolated mock, production-only startup, disabled fixtures and the action setup checks. Both npm audits found zero vulnerabilities. The browser suite passed 88 checks and the Windows harness compiled all three actions. The two real installations and the limits of historical coverage are recorded below. Sprint 10 remains deferred across the family.

**Sprint 9 completed with 1.0.31.** The operator approved the OBS layouts, automatic helper launch on each profile, separate tournament data, disabled chat and synthetic coverage for cases unavailable live. The Windows harness exercised the pasted actions, including the chat filter, quiet status probes, failed pushes and a missing dependency. No live chat commands or aliases were bound.

Both Streamer.bot 1.0.7 installations passed off-air checks in turn. Each ran a dedicated blocking queue, served all 13 checked page assets, launched its own helper and rejected the wrong instance. Checked duplicate launch, restart, saved-state isolation, typed switches, polling, failed push recovery, reload, replay and clear. The optional NFC theme and the stock styling were verified in temporary OBS scenes. Both saved replays were empty at the end. The original scene and unrelated services were restored. No permanent source was added.

The website route returned two completed double-elimination events. Each had a qualifying bracket and a Top 4. One final shared its round number with a played reset. The other event included an absent score and a negative score. Verified ordering, winners, scores, ties and both phases in both themes. Compact rows, paging and wider cards for shorter brackets resolved clipping. Full Top 8, round robin, the keyed route and active-event transitions used synthetic data. No live keyed, round-robin, ongoing-event or chat test is claimed.

**Sprint 8 update.** The scene and dock share a loopback transport and validate replay before displaying it. Local tests cover edits, acknowledgements, disconnects, paging, recovery and local flag selectors. The operator approved the layouts. StreamKit carries the optional theme in a separate review. Permanent scene placement remains an operator choice.

**Sprint 7 update.** Both simulated start.gg transports now reject incomplete responses, follow continuations and distinguish played points and known live states. The helper reports phase fallback and bounds the request count. Sprint 9 checked labels and phase order on two real events. Exact provider-side costs and a confirmed disqualification remain unverified.

**Sprint 6 update.** The helper now requires a private instance profile. Simulations cover a reused endpoint, pending results, a silent peer, duplicate launches, damaged settings and a failed file replacement. Both names and startup behaviors were verified in Sprint 9.

**Sprint 5 update.** A changed URL now clears replay immediately. Both pages reject older results. The sidecar verifies broadcasts, retries the newest pending update and refreshes a stopped selection on demand. Sprint 9 repeated the action failure checks on Windows.

**Sprint 4 update.** A selection change or Stop now cancels superseded work. Poll now preserves the recurring schedule. The local suite exercises both provider paths, delay, deadline, retry and event-switch cases.

**Sprint 3 update.** The sidecar now enforces opt-in local fixtures, validates commands and stops on a cleared selection. Sprint 9 verified the action-level filter locally. Chat remains disabled.

**Sprint 2 update.** The dock builds text nodes and the bracket retains four losers rounds. Short tags now take priority over sponsor text. Both presentations passed OBS review.

**Sprint 1 update.** The test harness now confirms child readiness, waits for fresh status, exercises the local provider and compiles the action sources on Windows. Screenshot previews go to temporary storage. Sprint 9 added private recordings of two completed events.

Use this order for the PR stack. The main dependencies are the test harness before runtime fixes, poll ownership before delivery and provider work, and profile isolation before a two-bot rehearsal. Track unavailable recordings and live checks separately. Record them as pending until verified or explicitly waived.

| Sprints | Deliverable | Findings |
| --- | --- | ---: |
| [0](#sprint-0-dependencies-and-installation-readiness) and [1](#sprint-1-reliable-regression-tests) | Clean installation, reliable tests and mock | 5 |
| [2](#sprint-2-correct-and-safe-presentation) and [3](#sprint-3-command-handling-and-fixtures) | Complete bracket, safe display and command handling | 6 |
| [4](#sprint-4-poll-ownership-deadlines-and-scheduling) and [5](#sprint-5-delivery-ordering-and-replay) | Correct event, timing and delivery | 12 |
| [6](#sprint-6-profile-isolation-and-durable-settings) and [7](#sprint-7-startgg-data-integrity) | Separate profiles, complete provider results | 9 |
| [8](#sprint-8-operator-controls-viewer-recovery-and-nfc-layout) and [9](#sprint-9-actions-and-off-air-rehearsal) | Dock, layouts, C# actions and rehearsal | 9 |
| [10](#sprint-10-family-authentication-deferred) | Family authentication, deferred | 1 |
| [11](#sprint-11-documentation-and-release-verification) | Setup walkthrough and release evidence | 4 |

### Sprint 0. Dependencies and installation readiness

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-76 · High · New | [The lockfile](../package-lock.json) installs the affected `ws` version. Refresh it within the existing compatible range. From a clean `npm ci`, repeat both audits and suites. Confirm the advisory is gone and inspect the resolved dependency diff. |
| OCT-06 · Medium | [Setup](../README.md) omits chat permissions. Make chat optional and disabled for initial testing. Document the broadcaster and moderator restriction on every trigger and alias. Verify the C# filter in Sprint 9 before binding chat. |
| OCT-01 · Low | The [dock](../octet-shared/control.html) can send overlapping commands. Document the shared blocking queue and what a queued receipt means. Exercise simultaneous dock, sidecar and replay requests. Confirm arguments survive, updates arrive and there is no deadlock. Record real click-to-status latency at rehearsal. |

**Gate.** The dependency trial must pass on the committed lockfile. Document the two HTTP mappings, the queue, the dependency install and the profile checklist below. Record the baseline before changing an installation. No live setup is needed to start Sprint 1.

### Sprint 1. Reliable regression tests

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-26 · Informational | Align the [mock](../mock-sb-server.mjs) with queue receipts, unknown actions, rejected pushes, broadcast replay to all listeners and action errors. Add controlled overlap, delayed and failing requests, profile changes, a local provider and a Windows `verify:cs` harness for all three actions. Exercise both chat paths and both push modes. Compile the launcher without starting it. |
| OCT-51 · Informational | Replace four unconditional successes and waits satisfied by old messages in [verify.mjs](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/verify.mjs#L220-L255). Check a fresh response after each command, including interval, phase, status, stop and Poll now. Require a connected dock before testing loss in [verify-render.mjs](../verify-render.mjs). Demonstrate each repaired assertion catches its failure. |

**Gate.** Pin the browser driver as a development dependency. Run both suites from a clean install with an identified browser. Fail clearly on a missing browser, occupied side port or dead child process. Terminate only children started by the suite. Write screenshots to temporary storage by default. Run the C# checks on Windows. Add synthetic fixtures now and replay sanitized recordings when available.

### Sprint 2. Correct and safe presentation

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-05 · High | Build the [dock’s status and preview](../octet-shared/control.html) with text nodes. Treat every incoming display value as data. Verify markup-like strings appear literally and never add elements or trigger behavior. Exercise both status and update paths. |
| OCT-41 · High | [The bracket](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/overlay/formats/bracket.js#L82-L104) retains only three losers rounds. Keep the last four for double elimination, the two winners rounds and the appropriate finals. Check eight distinct players and all ten sets on the no-reset fixture. Cover played and unplayed resets, a bye, a second-slot winner and a three-round single-elimination cut. |
| OCT-84 · Medium · New | A long sponsor prefix hid all 16 player tags across eight visible matches in stock and NFC tests. Scores and sponsors remained visible, even with flags off. [The shared name cell](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/overlay/octet.css#L125-L129) clips the entire label. Give the tag priority, shorten the sponsor first and check visible characters with short, long and multiple sponsors. |

**Gate.** Use two winners semifinals, a winners final, four losers rounds with 2, 2, 1 and 1 sets, and a grand final. Verify the retained IDs, visible tags and positions. Exercise long names, flags and live scores. At 1920 × 1080, check bounds and collisions in the stock view. Record a separate operator review in OBS before approving the layout for air.

### Sprint 3. Command handling and fixtures

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-07 · Medium | Enforce the opt-in fixture policy in the [sidecar](../octet-sidecar.mjs). Use an ignored local test directory, check the resolved target and reject network paths and escapes. Return a short diagnostic without paths, file contents or credentials. Test disabled, allowed, invalid and out-of-scope cases. |
| OCT-60 · Medium | Normalize command names to the protocol spelling. The dedicated chat path in the C# harness produced `pollnow` while the sidecar expects `pollNow`. Test mixed case on both chat paths and the dock. Reject unknown commands and invalid values visibly without changing settings. |
| OCT-67 · Low | Clearing the URL must cancel the timer and outstanding work, stop polling and report the empty state. Start or Poll now with no URL should produce one actionable message and no retry loop. |

**Gate.** Run the mock command matrix with fixtures disabled and enabled. Confirm the sidecar still accepts legitimate dock-only commands. Repeat the chat portion against the real action source in Sprint 9.

### Sprint 4. Poll ownership, deadlines and scheduling

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-15 · Medium | The [poll loop](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L156-L285) can publish stale results and drop the next poll. Capture URL, phase, format and a generation per request. Invalidate outdated work on changes or Stop. Guard success, errors, timer cleanup and automatic completion. Coalesce pending requests and run the latest eligible one. |
| OCT-61 · Medium | Bound each [provider request](../platforms/startgg.js), including body reads, to 10 seconds and each active poll, including retries and pages, to 45 seconds. Cancel on timeout, report the failure and let queued work proceed. Large grids can pause between bounded polls without publishing partial results. |
| OCT-68 · Low | Error backoff currently shortens long intervals. Honor the configured interval and provider retry delay, including `Retry-After`. Space rapid commands. Test a one-hour interval and a burst of ten changes in one second with at most two fetches for the burst. |
| OCT-73 · Low | Poll now currently persists polling as enabled. Separate a single refresh from the recurring timer. Test stopped, waiting and active states, including a request made during a slow poll. |

**Gate.** Hold A open, select B, then release A as completed and again as failed. Only B may determine the new results, error and next timer. A separate Stop trial produced one late push in December. Require zero after Stop and a working subsequent Start.

### Sprint 5. Delivery, ordering and replay

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-40 · Medium | [Changing flags](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L306-L316) on a cold start published a blank graphic. Reuse only data fetched for the current selection or request one refresh. Never erase valid stored results because memory is empty. |
| OCT-63 · Medium | Changing format or phase while stopped made zero requests. Run the one-shot path and retain the polling setting. Distinguish a saved preference from data actually displayed when the fetch fails. |
| OCT-69 · Low | Retain the latest pending update while disconnected and deliver it on reconnect, including a final result after automatic stop and an upcoming event during sleep. Discard superseded pending data on a URL change. |
| OCT-03 · Low | A replay one second older replaced the current event on both pages. Order updates by event generation and `generatedAt` in the [transport](../octet-shared/panel-core.js) and preview. Reject late replays without blocking intentional clears, reconnects, restarts or legacy payloads. Serialize sends, correlate replies, bound the wait and clear in-flight state on disconnect. |
| OCT-02 · Informational | Coalesce redundant statuses. A fast poll, immediate failure or overlapping change should end with one current status and no stale queued copy. |
| OCT-75 · Informational | Apply the deliberate reset on a different URL before the next result. Invalidate cached data, retries and completion state. Test a failed switch, flags after a switch and a fresh viewer reconnect. Reduce the six-hour upcoming sleep cap to 15 minutes and retain a five-minute minimum for an unknown start time. |
| OCT-78 · Medium · New | The [sender](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L336-L387) ignored a refused final push. No error or redelivery followed reconnect. The [action](../actions/octet-push.cs) can save the replay before a failed broadcast. Distinguish rejection, queue acceptance and observed broadcast. Report unresolved delivery and retry the latest matching result with bounded backoff. |
| OCT-79 · Medium · New | [Change detection](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L319-L332) omitted a player flag and round metadata. Four polls changing only a flag, then round and label, then score produced cumulative push counts of 1, 1, 1 and 2. Include every visible field. An identical refresh should still produce no duplicate. |

**Gate.** Test two subscribers, a late join, a refused or missing receipt, a queued action that fails, a disconnect and a successful retry after completion. Confirm the stored replay, scene and dock converge on the same event with no endless retry. Repeat the broadcast failure case with the C# harness in Sprint 9.

### Sprint 6. Profile isolation and durable settings

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-62 · Medium | A settings change replaced malformed [configuration](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L93-L133) with defaults. Distinguish missing, unreadable and invalid files. Validate types, report read-only recovery, preserve the original bytes and serialize atomic writes. Test an interrupted write and a rapid sequence of saves. |
| OCT-70 · Low | An environment-only test key appeared in saved settings. Separate runtime secrets from persisted fields. Redact logs and diagnostics, limit log size to about 1 MB, log startup and guard failures and exit nonzero on fatal errors. Give test children only the environment they need. |
| OCT-77 · High · New | The [connection](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-sidecar.mjs#L336-L365) accepts a different bot at the same address. Bind each enabled profile to a verified instance on first connection and every reconnect. Before a match, withhold subscriptions, commands, status and replay. Keep settings, logs, credentials, pending data, process guards and startup ownership separate. |

**Gate.** Simulate A → B → A on a reused endpoint, a missing or mismatched greeting and a duplicate launcher. No cross-profile messages, setting changes or results may escape. Verify the expected instance identifier on each selected real bot at rehearsal. An identity check prevents accidental mix-ups. It does not authenticate a peer.

### Sprint 7. start.gg data integrity

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-43 · Medium | The [pool query](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/platforms/startgg.js#L419-L434) treated a 429 and a missing connection like a valid empty collection. Permit the single-table fallback only for confirmed empty groups. Propagate transport and GraphQL errors, retain the last good view and distinguish incomplete groups. |
| OCT-72 · Low | The [set reader](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/platforms/startgg.js#L399-L417) returned four rows for three IDs and cut a five-page fixture from 300 to 240. Deduplicate by ID, verify totals, page within limits and report incompleteness. Verify ordering preserves the deciding sets. Check group, standing and group-set pagination too. |
| OCT-71 · Low | Do not display negative scores as played points. Confirm the provider’s disqualification representation before showing DQ. Preserve genuine zero and distinguish missing scores. Use an authoritative winner and test both slots. Use or remove the unused display-score field. |
| OCT-74 · Low | [State mapping](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/platforms/startgg.js#L222-L269) showed called and ready sets as live. Exercise numeric and textual states, upcoming, in progress, completed and unknown. Verify pool win/loss totals agree with completed results only. |
| OCT-14 · Informational | A missing phase name silently selected the last phase. Show the requested and resolved phase, warn on fallback and verify ordering against a real multi-phase event. Test no phase and several groups in the selected phase. |
| OCT-80 · Medium · New | Invalid data can look final. A missing sets connection on a completed event produced an empty update and automatic stop. A missing later page returned partial results. Null or blank ranks became zero and invalid scores could become zero. Validate structure and values before ranking, updating the cache or declaring completion. |

**Gate.** Replay each case through both adapter paths and the full sidecar. Only a complete, validated response may replace the last good picture or trigger completion. The [group request](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/platforms/startgg.js#L91-L113) asks for up to 32 groups, 32 standings and 200 sets per group. Measure real query cost and pagination against the [published API limits](https://developer.start.gg/docs/rate-limits/). Requested maxima alone do not establish a live rejection.

### Sprint 8. Operator controls, viewer recovery and NFC layout

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-64 · Low | The [dock](https://github.com/FlashGalatine/octet-topcut/blob/f26c4841b7d014d6212ea437fe7910655272c6a2/octet-shared/control.html#L149-L205) lost an edited URL on blur when status arrived. Keep a visible unsaved edit until its own acknowledgement, with Escape to revert. Test slow and out-of-order acknowledgements. |
| OCT-65 · Low | Distinguish a closed socket, missing action, queued but failed action and a silent helper. Surface refusal and clicks while offline. Require two missed probes before declaring silence. Warn on a Default-queue receipt. A receipt alone cannot verify that a custom queue is blocking. |
| OCT-66 · Low | Validate `sbport` consistently on both pages. Accept decimal ports 1–65535 only and keep connections on loopback. Test missing, malformed and out-of-range values, a valid alternate port and any explicit URL override. Do not silently connect a misconfigured profile to a different bot. |
| OCT-24 · Low | An action error replaced the picture with its message and left the dock error empty. A null set also changed the heading before rendering failed. Validate input, render the complete [scene](../overlay/octet.js) off screen and swap on success. Show errors only in the dock and test recovery after the next good update. |
| OCT-81 · Medium · New | The [grid](../overlay/formats/grid.js) can overflow the [fixed frame](../overlay/octet.css). A single pool of 32 had only 18 fully visible stock rows. Choose a readable paged layout or an explicit alternative for oversized results. Account for every row, show the page or limit and prevent silent clipping. |
| OCT-82 · Low · New | NFC’s theme alone did not load its font on the test host. On the dark test background, the winning score had about 2.1 to 1 contrast. Load the kit’s bundled fonts explicitly, choose a legible score color and test font fallback and long names. This Windows browser rendered the two flag emoji as CA and JP. Check actual OBS output before choosing a local flag treatment. Keep NFC-specific styles separate from stock Octet. |
| OCT-83 · Medium · New | With a cleared URL the dock retained the old value and Set sent it back. A focused flags switch missed a status and the phase input stayed empty. Reconcile confirmed clears, rejected changes and server values without overwriting unsaved edits. Expose configured and resolved phases separately. |

**Layout tests.** Counts are fully visible rows out of rows supplied. The NFC trials applied the design guide in memory. The bundled-font trial included the experimental fourth losers round. The score measurement used blue `#0a35e0` over a composited `#171c29` row. Backgrounds vary by scene. These are browser measurements, pending OBS review.

| Synthetic grid at 1920 × 1080 | Stock | NFC properties alone | NFC with bundled fonts |
| --- | ---: | ---: | ---: |
| 2 pools of 4 | 8/8 | 8/8 | 8/8 |
| 4 pools of 8 | 32/32 | 32/32 | 32/32 |
| 8 pools of 8 | 64/64 | 60/64 | 64/64 |
| 12 pools of 4 | 48/48 | 48/48 | 48/48 |
| 1 pool of 32 | 18/32 | 17/32 | 19/32 |

**Gate.** Run the dock tests through disconnect and reconnect. Assert visible bounds, legibility and complete coverage for bracket, grid and list, with and without flags. Review at broadcast scale against a light and a dark backdrop. If the NFC theme proceeds, record its StreamKit revision and separate OBS approval.

### Sprint 9. Actions and off-air rehearsal

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-27 · Low | [Octet Command](../actions/octet-command.cs) logs every heartbeat. Silence routine probes and status replies at normal level. Log a single sanitized warning for refusals and avoid recording arguments. |
| OCT-11 · Low | The [optional launcher](../actions/octet-sidecar-start.cs) assumes a machine-specific directory and installed dependencies. Require explicit bundle configuration and check Node, the working folder, entry point and installed `ws`. Preserve hidden launch without inherited server sockets. Verify a missing dependency, duplicate start and clean restart per profile. |

Complete the C# work in one installation pass. Apply decision 1 to `!octet`, dedicated triggers and raw-input command parsing. Reject reserved and unrecognized chat names. Check every allowed name in two letter cases, both Boolean values, both deny paths and legitimate dock commands. Preserve action errors and replay compatibility. Update all action headers and the launcher’s `System.dll` instructions.

**Gate.** Run the Windows harness, both Node suites and the selected profiles’ rehearsal below. Record any pending real-bot checks separately. Do not enable unverified triggers or auto-start by default.

### Sprint 10. Family authentication, deferred

**OCT-08 · Informational.** Keep WebSocket authentication on the shared family backlog. Test compatibility across all clients when that project proceeds. Until then keep the supported setup local to the trusted machine, document the residual access and avoid weakening existing server settings. Skip this sprint when proceeding to Sprint 11.

### Sprint 11. Documentation and release verification

| Finding | Fix and acceptance test |
| --- | --- |
| OCT-33 · Informational | Reconcile the [protocol](PROTOCOL.md), [theming guide](THEMING.md), README, action headers and provider version string. Cover all four surfaces, the status payload inside its command envelope, push versus replay, errors, timestamps, polling intent, chat restrictions, fixture policy, logs and real model fields. Document the three supported formats and that a page override alone cannot fetch missing data. |
| OCT-35 · Informational | Correct the keyless route description in the README and [notices](../THIRD_PARTY_NOTICES.md). It uses the site’s own undocumented web endpoint. Distinguish it from the documented keyed API and explain that availability may change. |
| OCT-36 · Informational | Qualify historical validation claims in the [changelog](../CHANGELOG.md) and action comments. Record the versions, suite scope, profiles exercised, synthetic results and remaining live checks for each release. |
| OCT-38 · Informational | Caption sample data, regenerate the bracket, grid and list images, and capture the connected dock with scheduling visible. Use synthetic or cleared names. Inspect the four outputs before replacing tracked images. |

**Gate.** Walk the README from a clean extracted bundle. Verify both suites, production dependencies and action instructions. Correct every discrepancy from rehearsal. Record which installations and shots were actually reviewed and which remain pending.

## Verification before first use

### Isolated development

Use a separate worktree and disposable configuration. The mock’s default `npm start` and the default sidecar settings overlap normal Streamer.bot ports. Use the suites’ isolated endpoints (HTTP 7479, WebSocket 8086, guard 7499), confirm ownership and keep development pages away from live sockets. Run both suites for every sprint, plus the Windows action harness when applicable. Check the dependency tree again after any lockfile change.

### Provider evidence

For future keyed verification, obtain permission and capture a complete double-elimination Top 8 poll and a round-robin poll using a temporary environment credential. Keep raw replies private. Remove names, identifiers and credentials from any committed fixtures and verify the sanitized data preserves relationships and ties. Compare the normalized results with the source. Record the actual group query size, phase order, multi-group behavior, disqualification values, final labels and whether an unused reset appears. Supplement missing cases with explicitly synthetic fixtures. Do not claim provider validation from simulations.

### Off-air checklist for each selected profile

1. Confirm output is idle. Record the intended bot, version, instance identity, server addresses and existing state. Decide separately which profiles should run Octet, whether to start it automatically and whether any chat control is wanted. Keep profile state separate for testing.
2. Prepare a versioned bundle, run `npm ci --omit=dev` and keep the profile’s configuration private. Map `/octet-overlay` to `overlay/` and `/octet-shared` to `octet-shared/` on the same local HTTP server. Verify which copy is served, both pages, the imported renderer modules, CSS and shared transport.
3. Compile the two bus actions in one blocking queue and the optional launcher separately. Confirm the helper belongs to the intended bot. Check a successful action, a missing action and a controlled failure. Compare receipts with actual execution and broadcasts.
4. Open `/octet-overlay/octet.html` in a temporary OBS source and `/octet-shared/control.html` in the dock. Supply the selected profile’s WebSocket port via `sbport` on both pages. Verify the received URL, phase, flags and auto-schedule Booleans, stop, manual poll, clear, format changes and recovery from errors. Use synthetic results before real event data.
5. Reload the source and dock, reconnect the helper, restart and switch profiles off air. Verify correct replay or an empty waiting state, no cross-profile data, no duplicate helper and no effect on other plugins. Check trigger permissions and argument handling locally before enabling any approved chat binding.
6. Record the build, profile, timings, screenshots and operator verdict. On failure, stop only the trial helper, restore the previous maps, actions, triggers, state and OBS setup, and verify the original sources. For a first installation, rollback returns to no Octet integration.

## Delivery rules

- Keep one stacked PR per implementation sprint, merge commits and maintainer-controlled merges. Make one tagged release per delivered sprint and push its tag with its branch. Compute the patch number from the actual commit count immediately before the release commit. This review changes the history used by that calculation.
- Keep the prior pasted actions compatible for a release. Document which actions need recompilation, which sidecar or provider files require a restart, and which page changes require reloading the dock and refreshing OBS. Shared transport changes affect both pages.
- Keep operator configuration, credentials, raw captures and local installation details out of release artifacts. Ship the optional NFC integration through its own StreamKit review. The current scope leaves additional providers, arbitrary format registration and automatic detection of post-completion score corrections for later work.
