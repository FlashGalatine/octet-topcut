# Changelog

All notable changes to **Octet** are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The patch number
tracks the repository's commit count at release time.

Nothing was tagged between the initial release and 1.0.6, so that release
collects every change in between. Commit hashes and landing dates are noted for
traceability.

The July entries report results recorded at the time. For the December
series, Sprints 0–8 used isolated tests. Sprint 9 records the two off-air
installations. See the [remediation plan](docs/REMEDIATION-PLAN.md) for
which cases used real events and which used simulations.

## [1.0.48] — 2026-12-29

### Pre-merge review corrections

- Retry an explicit clear even after a helper restart. Retry a failed save when the same URL is submitted again. Keep the current selection when a provider has no working adapter.
- Keep scheduled start checks through interval edits, coalesce repeated Start requests and preserve a later **Poll now**. Reject mismatched event pages and unplaceable bracket matches before updating replay or stopping.
- Resume large grids within the rolling request limit. Recheck the event and pools before publishing. Show the continuation time in the dock and discard unfinished pages on Stop or a selection change.
- Confirm submitted URL and phase values across disconnects and Push failures while protecting newer edits. Remove the incomplete helper command from the mock demo.
- Regression coverage uses local test profiles and both simulated start.gg routes, including 24 pools of 16 entrants. The earlier off-air results apply to the builds identified below.
- From 1.0.33, update the package, sidecar, provider and page files together. Restart the helper, reload the dock and refresh the OBS source off air. Recheck a saved selection and a repeated clear from a new viewer. The three C# actions are unchanged.

## [1.0.33] — 2026-12-29

### Sprint 11 · Setup and release verification

- Document profile switching, polling, replay, diagnostics, theming and both start.gg routes. Clarify historical test scope and identify the website endpoint when it refuses a query.
- Replace the four screenshots with reviewed synthetic examples. Capture the dock only after a successful local poll. Check the documented JSON against the helper and replay bus during `npm run verify`.
- Verified the extracted demo, production dependencies, profile templates, pinned dock and source, 88 browser checks and all three actions in the Windows harness. Sprint 9 records the separate off-air runs. No additional live provider or chat coverage is implied.
- From 1.0.31, update package metadata and helper files together and restart the helper for the version and error message. The actions and browser behavior are unchanged. Existing C# actions need no recompilation.

## [1.0.31] — 2026-12-29

### Sprint 9 · Actions and off-air rehearsal

- Restrict command names and arguments from chat. Keep status probes quiet and report failed pushes. Check the launcher’s configured paths and dependencies before starting Node.
- Add opt-in profile handoff and an option to ignore inherited API keys. Identify the installed package version on both start.gg routes.
- Keep dense qualifying rounds in view. Put a reset after its grand final even if their round numbers match. Use spare space in smaller brackets for longer player tags.
- Upgrade the sidecar, provider, overlay and shared files together. Recompile both bus actions and the launcher if used. Keep the bus actions on one blocking queue. Review the private profile, restart the helper and refresh both pages. Leave all chat triggers disabled unless separately configured and tested.
- Verified on Windows with the Node suites, 88 browser checks and the C# harness. Both Streamer.bot 1.0.7 installations passed separate off-air rehearsals with OBS, including automatic helper launch, recovery and replay clearing. Two past double-elimination events used the website route. The keyed route, round robin and chat input used local simulations.

## [1.0.26] — 2026-12-29

### Sprint 8 · Operator controls and OBS layouts

- Preserve unsaved edits across status messages and reconnects. Show phase fallback, action failures and queue problems in the dock. Check the local port and bot greeting on both pages.
- Swap the header and picture only after successful rendering. Split long pools into cards, rotate oversized views with a page counter, label played resets and support local flag styling.
- Replace the sidecar, `overlay/` and `octet-shared/` together, including the new `control.js` and `transport.js`. Restart the helper, set the URL-encoded `instance` and `sbport` on both pages, then reload both. No action changes required.

## [1.0.24] — 2026-12-29

### Sprint 7 · start.gg data integrity

- Read bracket and pool pages in order, deduplicate IDs and verify totals. Refuse partial updates, including a broken final page. Limit nested requests and count retries in the request budget.
- Distinguish genuine zero from absent points. Use explicit live states and matching winner IDs for results. Send the configured and selected phases and warn on fallback.
- Replace the sidecar and the complete `platforms/` directory, including the new `startgg-pages.js`. Restart the helper. No action changes required.

## [1.0.22] — 2026-12-29

### Sprint 6 · One helper per profile

- **Required setup change.** Copy `octet-profile.example.json` to `octet-profile.json` beside each private configuration. Supply the exact bot name, its WebSocket port and a unique guard port. Deploy the new `octet-state.mjs` with the sidecar, delivery module and providers. Restart the helper.
- Wait for a matching greeting and subscription on every connection. Retain undelivered results for their intended profile only.
- Keep invalid files intact. Replace valid settings atomically, keep environment keys in memory and rotate the local log. No action or page changes required.

## [1.0.20] — 2026-12-29

### Sprint 5 · Delivery and replay

- Confirm a result only when the matching broadcast returns. Keep the latest pending picture through a disconnect, even after an event ends. Bound retries and report an unconfirmed result in the dock.
- Clear stale replay on a selection change, order updates on both pages and refresh a stopped event once when its presentation changes. Include visible metadata in change detection.
- Copy `octet-sidecar.mjs`, the new `octet-delivery.mjs`, `platforms/`, `octet-shared/` and `overlay/` together. Restart the helper and reload both pages.

## [1.0.18] — 2026-12-29

### Sprint 4 · Poll scheduling

- Discard obsolete results after a selection change or Stop. Coalesce pending refreshes and preserve polling intent for Poll now.
- Limit a request including body reads to ten seconds and a full poll to 45 seconds. Respect long configured intervals and provider retry delays.
- Replace the sidecar and the complete `platforms/` folder together and restart the helper.

## [1.0.16] — 2026-12-29

### Sprint 3 · Commands and fixture access

- Match command names case-insensitively, reject invalid input with a dock diagnostic and stop polling when the event URL is cleared.
- Local fixtures now require explicit test opt-in and a JSON file inside the repository. Errors omit file contents and paths.
- Replace and restart the sidecar. Keep chat unbound until the command action has been updated and permissions verified.

## [1.0.14] — 2026-12-29

### Sprint 2 · Bracket and dock

- Show all four losers rounds in a double-elimination Top 8, keep a played reset and skip an unused reset placeholder after completion. The earlier three-round trim could hide two players.
- Give player tags priority over long sponsor prefixes. Insert status and preview values as plain text in the dock.
- Refresh the overlay and control folders and reload both pages. Chat remains disabled pending the action filter.

## [1.0.12] — 2026-12-29

### Sprint 1 · Verification

- Added queue and replay behavior to the mock, fresh command checks, local provider tests and Windows action checks. The launcher is compiled only.
- Pinned Playwright Core for development. The suites refuse occupied ports and write preview screenshots outside the checkout. Use `npm ci` to refresh the development install.
- No changes to installed components. The local checks do not establish live tournament or Streamer.bot behavior.

## [1.0.10] — 2026-12-29

### Sprint 0 · Installation readiness

- Updated the locked `ws` dependency to 8.23.4. Stop the helper and run `npm ci --omit=dev` in the release folder before restarting it.
- Documented the shared blocking queue for Push and Command, separate profile folders, HTTP mappings and off-air checks. Keep chat disconnected until the command filter is installed and permissions are tested.
- Both npm audits reported zero vulnerabilities. The offline suite passed 59 checks and the browser suite passed 13. Live action and queue tests remain pending.

## [1.0.6] — 2026-07-29

### Added

- **Auto start / stop polling around the event window** (`config.autoSchedule`,
  default **on**). This release reduced requests outside the event window.
  - A poll that returns `completed` pushes the final payload and then stops
    polling by itself — the final top cut stays on the overlay.
  - A poll that returns `upcoming` sleeps until the event's start.gg start time
    and resumes normal polling when the event goes live, re-checking every
    5 minutes when there's no start time and at most every 6 hours for far-off
    dates (so a moved schedule is caught).
  - Errors keep the existing backoff; `start` / `pollNow` always force a poll.

  `startAt` now rides the normalized provider result (start.gg `event.startAt`
  epoch → ISO). New `setAutoSchedule` command and an `auto` block in
  `octet:status` (`eventState` / `startAt` / `waitingUntil` / `stopped`); the
  control page gains an "Auto start/stop" checkbox and a WAITING /
  event-complete status readout. The original local run reported 59 verification
  checks and 13 browser checks. This predates the expanded queue and provider tests.
  (`5e62222`, 2026-07-29)
- **Top-cut trimming for full brackets.** When the final phase *is* the whole
  bracket (no dedicated Top 8 phase), start.gg returns every round;
  `keepLastRounds()` keeps the last 2 winners + 3 losers rounds (last 3 winners
  for single elimination). This omitted the first losers round of a standard
  double-elimination Top 8. Sprint 2 corrected that behavior. (`33b487a`, 2026-07-24)

### Changed

- **Bracket layout: centered tree with the Grand Final beside it.** The
  winners/losers column was `1fr` and filled the stage, shoving the Grand Final
  band to the far edge. Both grid columns are now content-sized so the GF hugs
  the tree, and the bracket is centered in the stage.
  (`585df06`, 2026-07-23)

### Documentation

- README: clone / Download-ZIP first setup step, plus the standard Author &
  support and Credits & license blocks matching the sibling components.
  (`b9fb05f`, 2026-07-25)

## [0.1.0] — 2026-07-22

Initial release — format-agnostic Top-8 / top-cut tournament scene for
Streamer.bot. (`97913c1`)

### Added

- **start.gg provider** — resolves the final phase (the top cut), auto-detects
  the display format from its `bracketType`, and fetches sets, standings and
  pool data with country flags.
- **Three renderers** chosen by the payload format or a `?format=` override:
  bracket tree, round-robin grid, and standings list.
- **Theme-agnostic styling** — everything skinned by `octet.css` `:root` custom
  properties.
- `panel-core` WebSocket transport, the `octet-sidecar` poller (guard port
  `:7498`), three dumb-cache C# actions, and an operator control page.

The original notes reported 51 verification checks, 13 browser checks and
end-to-end trials with Evo 2024 and Solution to Sunday 11. The historical
report does not identify the current installations or establish coverage of
the later action, scheduling or pagination changes.

[1.0.6]: https://github.com/FlashGalatine/octet-topcut/compare/97913c1...53893e2
