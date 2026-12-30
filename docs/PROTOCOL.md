# Octet wire protocol

[Streamer.bot setup](../README.md#streamerbot-setup) links the helper, the
operator dock and the OBS Browser Source through two actions on **one blocking
queue**. A successful `DoAction` reply confirms queueing. The action runs later.
Each listener receives the resulting `General.Custom` events. Their `data` may
be an object or a JSON string. The examples below show decoded data and use
fictional events and players.

| Path | Action | What the receiver sees |
| --- | --- | --- |
| Helper → scene and dock | `Octet Push` | `octet:update` for a fresh picture or a saved replay |
| Dock, Stream Deck or approved chat → helper | `Octet Command` | `octet:command` with a name and text value |
| Helper → dock | `Octet Command` | `octet:command` named `__status` containing a serialized `octet:status` |
| Action failure → dock | Either action | `octet:error` if the broadcast channel still works |

## Connection and replay

The [page client](../octet-shared/transport.js) and [helper](../octet-sidecar.mjs)
wait for `Hello`, check `info.name` and subscribe to `general.Custom`.
They require a successful subscription receipt within the five-second
greeting and subscription window. Pin `instance` and `sbport` on both page
URLs. A legacy page without `instance` remembers the first name until reload.
The helper requires its own private profile. This guards against a profile
mix-up. Any client with access to the unauthenticated socket can still call
actions and receive the broadcasts. Keep the endpoint on trusted loopback.

Both pages request `Octet Push` without `octetPayload` on connection. The
action broadcasts the persisted `octet.payload` string to **all** subscribers.
If it has no saved result it sends an untimed waiting update with
`tournament: null`, list format and empty arrays. A sync does not fetch data.

## `octet:update`

On a fresh push the helper passes the serialized update in `args.octetPayload`.
[Octet Push](../actions/octet-push.cs) stores it before broadcasting. An
unchanged poll usually sends only a status. This example shows a zero score
and a completed winner.

```json
{
  "type": "octet:update",
  "tournament": {
    "name": "Sunday Invitational",
    "platform": "startgg",
    "url": "https://www.start.gg/tournament/sample/event/sf6",
    "state": "completed"
  },
  "format": "bracket",
  "phaseName": "Final",
  "bracketType": "SINGLE_ELIMINATION",
  "showFlags": true,
  "generatedAt": "2026-08-01T20:15:00.000Z",
  "selectedAt": "2026-08-01T20:00:00.000Z",
  "standings": [
    { "placement": 1, "name": "Aster", "flag": "🇨🇦" },
    { "placement": 2, "name": "Clover", "flag": null }
  ],
  "sets": [
    {
      "id": "1", "roundText": "Final", "round": 1,
      "state": "completed", "winner": 2,
      "p1": { "name": "Clover", "score": 0, "flag": null },
      "p2": { "name": "Aster", "score": 3, "flag": "🇨🇦" }
    }
  ],
  "groups": []
}
```

- `standings` carries up to eight players ordered by placement and name.
  Ties keep their rank. Names can contain a sponsor prefix such as `Team | Aster`.
  `showFlags` controls display. The flag data can still travel when hidden.
- For `bracket`, positive and negative rounds identify the winners and
  losers sides. Each match needs a nonzero integer `round` unless
  `roundText` identifies a grand final or reset. An unused reset alone
  cannot complete a bracket. Pool matches do not need a bracket round.
  `winner` is 0 for undecided, 1 for `p1` or 2 for `p2`. A missing player
  displays as `TBD`. A null score displays blank.
- `grid` uses group standings with wins and losses. `list` uses overall
  placements. A page override cannot request missing data. Change the
  selection in the dock to fetch a different format.

### Ordering and delivery

The helper timestamps a selection at startup and advances `selectedAt` for
a **changed URL** or **explicit clear**. It immediately sends a new waiting
update. For a chosen URL the tournament has an empty name and `upcoming`
state. Clearing the URL
sends a null tournament and stops polling. Repeat a clear to replace a stale
saved replay after a failed delivery, even across a helper restart. Reapplying
the same nonempty URL keeps the current results and retries a failed save.

Each page [checks the update](../octet-shared/update-order.js) and compares
`selectedAt` before `generatedAt`. After a timed selection, an older or
missing selection cannot overwrite it. Legacy messages with only `generatedAt`
work until the first timed selection. The scene prepares a complete picture
before replacing the header and layout.

The [delivery queue](../octet-delivery.mjs) sends one action at a time.
A result is confirmed by an update matching **both timestamps**. A refusal,
action error or missing confirmation within 1.2 seconds triggers up to three
retries after 400, 800 and 1600 ms. Newer results supersede obsolete work.
Refresh or reconnect after exhaustion. A pending result survives a socket
disconnect, even after auto-stop. It lives in memory. After process exit
the saved Streamer.bot replay is the recovery source.

## `octet:command`

[Octet Command](../actions/octet-command.cs) accepts explicit `command` and
`value` arguments. It preserves typed Boolean false by converting it to text.
This example switches flags off.

```json
{ "type": "octet:command", "command": "setFlags", "value": "False" }
```

| Name | Input and effect |
| --- | --- |
| `setUrl` | A start.gg event or tournament URL. Blank clears the selection and replay, including repeated clears. |
| `start` | Start recurring polling of the selected event and save `autoStart`. |
| `stop` | Disarm recurring polling, cancel pending fetches and retain the picture. |
| `pollNow` | Refresh once. Preserve recurring intent and scheduled waits subject to provider backoff. |
| `setInterval` | Decimal milliseconds, clamped to 15000–3600000. The dock displays seconds. |
| `setFormat` | `auto`, `bracket`, `grid` or `list`. |
| `setPhase` | Phase name or substring. Blank chooses the last phase. |
| `setFlags` | Show or hide country flags. Reuse the matching picture or fetch once if needed. |
| `setAutoSchedule` | Enable or disable schedule-aware polling. Enabled by default. |
| `status` | Ask for a fresh dock status. Sends no chat reply. |

Names and switch values are case-insensitive. Switches accept `on/off`,
`true/false`, `yes/no` or `1/0`. The helper reports invalid settings without
applying them. With a URL selected, a format or phase change fetches even
while stopped. For the same event, failed refreshes keep the last picture.
With no URL, display preferences can be saved without fetching.

Chat is optional and starts unbound. Restrict **every** trigger and alias to
the broadcaster and moderators in Streamer.bot. The action recognizes
`commandId` or a leading `!`. Shared `!octet`, dedicated chat names and bare
`rawInput` accept only `start`, `stop`, `pollNow`, `status`, `setFormat` and
`setFlags`. A refusal emits one warning without arguments and sends no command.
Only the helper should supply the reserved `__status` through explicit arguments.

### Polling

**Launching the helper** and **starting an event** are independent. A saved
`autoStart` resumes polling after the matching bot connects if the URL is set.
A disconnect pauses new fetches. Duplicate requests coalesce. Network polls
start at least two seconds apart. Each active poll has a 45-second limit.
Each start.gg request, including reading its body, has a 10-second deadline.

The local limit counts 72 requests per rolling minute, including retries.
A grid can pause before its deadline or on the local limit and continue in
a new poll. Only the current selection owns its in-memory pages. The helper
rereads the event, checks its ID, state and selected phase, then verifies the
group listing and opening standings and matches before publishing a resumed
grid. Changed groups fail the refresh. Stop, a URL change, a phase or format
command, and a restart discard progress. No partial update, completion or
failed poll is reported during this wait. Provider `Retry-After` still applies.

With `autoSchedule` on, a successful recurring poll for an upcoming event
waits until the start time or 15 minutes, whichever is sooner. Without a
usable future time the wait is the longer of five minutes and the configured
interval. Editing the interval keeps the scheduled start check. A second
`start` during an active recurring fetch adds no work. A completed result
stops recurring work. Use `pollNow` for a later correction. With scheduling
off, polling continues until stopped or cleared.

## `octet:status` inside `__status`

Status is ephemeral. The following abbreviated envelope shows the extra
serialization. Decode `value` once after reading the command.

```json
{ "type": "octet:command", "command": "__status", "value": "{\"type\":\"octet:status\",\"polling\":true}" }
```

A full decoded status while waiting for the scheduled start looks like this.

```json
{
  "type": "octet:status",
  "statusAt": "2026-08-01T19:58:00.100Z",
  "polling": true,
  "url": "https://www.start.gg/tournament/sample/event/sf6",
  "platform": "startgg",
  "format": "auto", "resolvedFormat": "bracket",
  "configuredPhase": null, "resolvedPhase": "Final", "phaseName": "Final",
  "phaseWarning": "", "selectionPending": false, "showFlags": true,
  "intervalMs": 30000,
  "lastPollAt": "2026-08-01T19:58:00.000Z",
  "nextPollAt": "2026-08-01T20:00:00.000Z", "continuingAt": null,
  "commandError": "", "deliveryError": "", "storageError": "", "lastError": "",
  "auto": {
    "enabled": true, "eventState": "upcoming",
    "startAt": "2026-08-01T20:00:00.000Z",
    "waitingUntil": "2026-08-01T20:00:00.000Z", "stopped": null
  }
}
```

- `statusAt` increases within the helper process, independently of result
  timestamps. The dock ignores older snapshots. `lastPollAt` includes failed
  attempts. `nextPollAt` is the next recurring timer or null.
  `continuingAt` is the earliest scheduled resumption of an unfinished
  fetch, including a one-shot refresh. It is null outside that wait.
- `format` and `configuredPhase` record operator preferences. The `resolved`
  fields describe the fetched view. `phaseName` preserves compatibility.
  `phaseWarning` explains a fallback. `selectionPending` indicates a new
  display choice awaiting results.
- `auto.eventState` and `auto.startAt` reflect the last successful poll.
  `waitingUntil` is the scheduled wake time when sleeping. `stopped` becomes
  `"completed"` after automatic completion.
- `commandError`, `deliveryError` and `storageError` identify separate failures.
  `lastError` summarizes the current problem, including a provider failure.
  Invalid private settings can leave the helper operating in memory. Repair
  the original file before restarting.

## `octet:error` and diagnostics

```json
{ "type": "octet:error", "message": "Octet Push failed" }
```

The dock reports action failures. The scene keeps its last complete picture.
If the result was stored before the broadcast failed, a later sync can replay
it. When the error broadcast also fails, check the action log and timeout.
The dock clears a Push warning on the next accepted result. A fresh matching
status confirms an unchanged URL or phase submission even after a disconnect.
Further typing or Escape cancels that pending confirmation.
The dock requests status every four seconds. A queued probe with no echo
points to the action or queue. Two relayed probes without replies indicate
a silent helper.

Routine probes and status replies stay out of the action information log.
The helper writes fixed diagnostics beside the private config in
`octet-sidecar.log` and keeps one rotated `.1` file. For profile guards,
settings, credentials and safe switching see [setup](../README.md#private-settings-and-recovery).

## The normalized model (provider contract)

`fetchTopCut(id, config, originalUrl)` receives a cancellation signal in
`config.signal` from the helper. A normalized grid result can look like this.

```json
{
  "tournamentName": "Sunday Invitational",
  "state": "in_progress", "startAt": "2026-08-01T20:00:00.000Z",
  "format": "grid", "bracketType": "ROUND_ROBIN", "phaseName": "Pools",
  "standings": [], "sets": [],
  "groups": [
    { "label": "A", "standings": [
      { "placement": 1, "name": "Aster", "flag": "🇨🇦", "wins": 1, "losses": 0 },
      { "placement": 2, "name": "Clover", "flag": null, "wins": 0, "losses": 1 }
    ] }
  ]
}
```

The helper wraps `tournamentName` in `tournament.name`, adds the platform,
URL, flags switch and timestamps, and uses `startAt` for scheduling. The
adapter may include a `phaseWarning` for the dock. Use null for an absent
start time. For offline testing only, `OCTET_ALLOW_STUB=1` allows a normalized
JSON fixture under the bundle, for example `stub:platforms/fixtures/stub-result.json`.
Network paths, symlinks and files outside the bundle are refused. Keep fixtures
disabled in production. See [theming and extensions](THEMING.md).

### start.gg completeness

The event query asks for eight overall placements. Brackets page by 32 sets.
The first pool query asks for three groups with 16 standings and 32 matches
each. Continue the [group list](https://developer.start.gg/docs/examples/queries/phase-groups-in-phase/)
and then each group's standings and [sets](https://developer.start.gg/docs/examples/queries/sets-in-phase-group/)
independently. Bracket pages must identify the selected event. Phase and
group pages must identify their requested parent. Stable totals and unique
IDs are required. Repeated IDs update their original positions. A missing page, inconsistent count or refused query
fails the poll before replacing the picture or auto-stopping.

Only explicit active states display as live. Missing and negative scores
display blank. A completed set needs a matching entrant ID for a winner.
The adapter does not infer disqualification from a negative number. The
website and developer routes share normalization. See the [provider setup](../README.md#providers)
for their different availability and credential requirements.
