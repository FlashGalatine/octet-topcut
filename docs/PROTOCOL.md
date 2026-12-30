# Octet wire protocol

Octet is Streamer.bot-native. Everything crosses SB's WebSocket (`:8080`) as a
`General.Custom` broadcast whose `data` carries a `type`. These four message paths share the same bus.

| Direction | SB action | `data.type` | Who sends |
|---|---|---|---|
| state → scene | `Octet Push` | `octet:update` | sidecar (fresh) / `Octet Push` replay (sync) |
| control → sidecar | `Octet Command` | `octet:command` | control page, chat, Stream Deck |
| sidecar → control | `Octet Command` (`__status`) | `octet:command` containing `octet:status` | sidecar (ephemeral, never persisted) |
| error | `Octet Push` / `Octet Command` | `octet:error` | either C# action's catch |

The shared `transport.js` checks the local endpoint and instance greeting. The scene relay (`panel-core.js`) renders valid `octet:update` messages and leaves action errors off air.
The sidecar reads commands and observes broadcasts to confirm delivery. The dock decodes status, previews updates and reports action errors.

## `octet:update` — the render payload

Pushed by the sidecar as the `octetPayload` arg of `Octet Push`; persisted to the
SB global `octet.payload` and rebroadcast verbatim (so a scene added mid-event
paints on connect).

```jsonc
{
  "type": "octet:update",
  "tournament": {                 // null before a URL is configured
    "name": "Solution to Sunday 11 — Street Fighter 6",
    "platform": "startgg",
    "url": "https://www.start.gg/tournament/…/event/street-fighter-6",
    "state": "in_progress"        // upcoming | in_progress | completed
  },
  "format": "bracket",            // bracket | grid | list  (what the scene renders)
  "phaseName": "Top 8",           // the target phase (final phase / top cut)
  "bracketType": "DOUBLE_ELIMINATION",
  "showFlags": true,              // client-side render gate; flags always travel
  "generatedAt": "2026-07-22T20:15:00.000Z",
  "selectedAt": "2026-07-22T20:00:00.000Z",

  "standings": [                  // ranked placements; ties preserved (5/5, 7/7)
    { "placement": 1, "name": "Punk", "flag": "🇺🇸" },   // flag is emoji or null
    …up to 8
  ],

  "sets": [                       // bracket tree (empty for list/grid or upcoming)
    {
      "id": "77453417",
      "roundText": "Grand Final", // "Winners Semi-Final", "Losers Final", …
      "round": 3,                 // >0 winners, <0 losers (magnitude = depth)
      "state": "completed",       // completed | in_progress | upcoming
      "winner": 2,                // 0 none, 1 = p1, 2 = p2
      "p1": { "name": "Punk", "score": 0, "flag": "🇺🇸" },  // score null when unplayed
      "p2": { "name": "Big Bird", "score": 3, "flag": "🇦🇪" }
    }
  ],

  "groups": [                     // round-robin pools (grid only; [] otherwise)
    { "label": "A", "standings": [
      { "placement": 1, "name": "Aria", "flag": "🇺🇸", "wins": 3, "losses": 0 }
    ] }
  ]
}
```

- **Empty** (a replay request with no saved value): `tournament:null`,
  `format:"list"`, `standings/sets/groups:[]`.
- Names may carry a sponsor prefix (`"FLY | Punk"`); TBD slots are `"TBD"` with
  `score:null`.

A new selection gets a fresh `selectedAt` and a deliberate empty update.
The scene and dock compare this selection timestamp before `generatedAt`
and ignore older replays. Legacy senders can start with just `generatedAt`.
An empty update with neither timestamp cannot erase a newer timed result.

The sidecar serializes actions. An accepted queue receipt does not confirm
delivery. The matching result broadcast confirms it. After a refusal, execution
error or timeout it retries the latest result up to three times with backoff.
Reconnecting resumes pending delivery even after an automatic stop. Pending
data is in memory. The action's stored replay remains the recovery source
after a process restart.

## `octet:command` — control → sidecar

Relayed by `Octet Command`. The control page/Stream Deck send
`{ command, value }`. The action converts typed Boolean values to text for the helper.

| command | value | effect |
|---|---|---|
| `setUrl` | tournament/event URL (test fixtures require `OCTET_ALLOW_STUB=1` and a local, in-repository JSON file) | a different source clears results immediately, clearing the URL also stops polling |
| `start` / `stop` | — | start/stop polling (persisted as `autoStart`) |
| `pollNow` | — | fetch once without enabling or rescheduling continuous polling |
| `setInterval` | ms (floored 15 000) | poll cadence |
| `setFormat` | `auto` \| `bracket` \| `grid` \| `list` | force/auto the display format (re-fetches) |
| `setPhase` | phase name (blank = final phase) | override which phase is the top cut |
| `setFlags` | `on`/`off`/`true`/`false` | reuse matching results or fetch once if needed |
| `setAutoSchedule` | `on`/`off` (default on) | auto start/stop: a poll that returns `completed` pushes the final payload then **stops polling**; one that returns `upcoming` **sleeps until the event's start time** (re-checking every 5 min without one, and at most every 15 minutes for far-off dates) and resumes normal polling when the event goes live. `start` and `pollNow` request fresh results subject to rate limits. |
| `status` | — | request an `octet:status` snapshot |

The sidecar normalizes command names without changing values. Invalid values
and unknown commands produce a diagnostic while retaining the last settings.
The command action recognizes a chat trigger by `commandId` or a leading
`!`. Shared `!octet`, dedicated names and bare `rawInput` can relay only
`start`, `stop`, `pollNow`, `status`, `setFormat` and `setFlags`. It normalizes
case, refuses reserved names, logs one warning and emits no command on
refusal. Set broadcaster and moderator permissions on every trigger and alias.
Only trusted explicit arguments should carry `__status`. Routine probes and
status replies stay out of the information log.

A selection change cancels obsolete work. Stop also clears pending refreshes.
Each provider request has a 10-second limit including the body. An entire poll,
including pages and retries, has 45 seconds. Network polls start at least two
seconds apart and honor a provider retry delay. Duplicate requests while busy
coalesce. `nextPollAt` is the next recurring timer in UTC or null.

Format and phase changes fetch once with a selected URL even while stopped.
With no URL, preferences are saved without sending a result. The dock receives
`selectionPending` while a preference awaits data and `deliveryError` when
a broadcast cannot be confirmed.

On every connection, the sidecar waits for a `Hello` whose `info.name`
matches the configured instance exactly. It subscribes to `general.Custom`
only on a match and waits for a successful receipt before accepting messages.
The latest unsent result remains private to the helper while it reconnects.
A missing greeting or subscription response times out after five seconds.

## `octet:status` — sidecar → control (ephemeral)

Rides `Octet Command` as the reserved command `__status` (value = the status
JSON), so it never clobbers the persisted `octet.payload`. The sidecar ignores
its own echo.

```jsonc
{ "type": "octet:status", "polling": true, "url": "…", "platform": "startgg",
  "format": "auto", "resolvedFormat": "bracket", "phaseName": "Top 8",
  "statusAt": "2026-08-01T00:00:00.000Z", "commandError": "",
  "configuredPhase": null, "resolvedPhase": "Top 8", "phaseWarning": "",
  "showFlags": true, "lastPollAt": "…", "nextPollAt": "…", "lastError": "", "intervalMs": 30000,
  "deliveryError": "", "storageError": "", "selectionPending": false,
  "auto": { "enabled": true, "eventState": "upcoming",
    "startAt": "2026-08-01T00:00:00.000Z", "waitingUntil": "2026-08-01T00:00:00.000Z",
    "stopped": null } }
```

`statusAt` is a monotonically increasing UTC timestamp for dock snapshots.
It is independent of the picture timestamps. An older snapshot cannot
overwrite a confirmed choice. `commandError` reports an invalid command or
argument. The dock waits for two relayed probes without a status before
reporting a silent helper. A missing receipt or command broadcast is an
action problem and is reported separately.

`configuredPhase` is the saved override or null. `resolvedPhase` names the
last successfully fetched phase, or null if none was selected. `phaseWarning`
explains a failed name match or an event without phases. The older `phaseName`
field remains for compatibility.

`storageError` reports a read-only recovery or a failed settings save.
It remains visible independently of a subsequent successful poll.

The `auto` block describes the auto-scheduler (see `setAutoSchedule` above):
`eventState`/`startAt` are what the last successful poll said about the event
(`startAt` is `null` when the platform has no date), `waitingUntil` is set while
polling is on but sleeping for the start time (the next poll fires at that
instant), and `stopped` is `"completed"` after the scheduler stopped polling
itself, `null` otherwise.

## `octet:error`

The dock displays action failures such as
`{ "type": "octet:error", "message": "Octet Push failed" }`.
The scene retains its last complete view, including the header. A failed
broadcast leaves the newly stored snapshot available for replay. When the
error broadcast also fails, the local warning and receipt timeout remain.

## The normalized model (provider contract)

Every provider's `fetchTopCut(id, config, url)` resolves to this shape; the sidecar
wraps it into `octet:update` (adding `tournament`, `showFlags`, `generatedAt`):

```jsonc
{ "tournamentName": "…", "state": "in_progress", "startAt": "2026-08-01T00:00:00.000Z",
  "format": "bracket",
  "bracketType": "DOUBLE_ELIMINATION", "phaseName": "Top 8",
  "standings": [ { "placement", "name", "flag" } ],
  "sets":      [ { "id", "roundText", "round", "state", "winner", "p1", "p2" } ],
  "groups":    [ { "label", "standings": [ { …, "wins", "losses" } ] } ] }
```

Providers live in [`../platforms/`](../platforms) and register in
[`index.js`](../platforms/index.js). Display formats live in
[`../overlay/formats/`](../overlay/formats) and register in
[`index.js`](../overlay/formats/index.js). See [THEMING.md](THEMING.md) to add either.

### start.gg completeness

The event request reads the Top 8 only. Brackets page by 32 sets. The initial
pool query requests three groups, each with 16 standings and 32 matches.
Continue the [group list](https://developer.start.gg/docs/examples/queries/phase-groups-in-phase/)
and then each affected group's standings and [sets](https://developer.start.gg/docs/examples/queries/sets-in-phase-group/)
independently. Within a connection, IDs determine uniqueness and first-seen
order. Totals and page counts must stay consistent. A refusal, malformed
response or limit aborts the poll before replacing the cache or auto-stopping.

Only explicit in-progress states show as live. Zero is a score. Missing or
negative values render without points. A winner requires a matching entrant
ID on a completed match. The adapter does not infer disqualification from a
negative number. Confirm live phase order, actual object costs, resets and
disqualifications during provider rehearsal.
