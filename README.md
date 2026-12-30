# Octet — a tournament overlay for OBS and Streamer.bot

Octet reads a start.gg event and shows its **top cut** in an OBS Browser Source.
The operator dock controls the event, phase, polling, format and country flags.
Use the automatic layout or choose a bracket, pool grid or standings list.
The [theming guide](docs/THEMING.md) covers CSS and local artwork.

Try the [offline demo](#quick-start-offline-no-streamerbot) first.
For a broadcast, follow [Streamer.bot setup](#streamerbot-setup) and the
[off-air checklist](docs/REMEDIATION-PLAN.md#off-air-checklist-for-each-selected-profile).

![Synthetic Top 8 showing all four losers rounds and a grand final reset](docs/octet-bracket.png)

*Sunday Invitational is a fictional example. The same eight players appear in
the [round-robin grid](docs/octet-grid.png) and [standings with ties](docs/octet-list.png).
The screenshots use stock CSS over a dark backdrop. Windows may show country initials.*

## Pieces

| Piece | What it is |
|---|---|
| `overlay/octet.html` + `formats/` | the scene (OBS Browser Source), one renderer per format |
| `octet-shared/transport.js`, `update-order.js` and `panel-core.js` | local WebSocket client, update validation, replay ordering and scene relay |
| `octet-shared/control.html` + `control.js` | operator controls for the event URL, polling, format and flags |
| `octet-sidecar.mjs` + `octet-delivery.mjs` + `octet-state.mjs` | the Node poller — fetches start.gg, pushes `octet:update` |
| `platforms/` | data providers (`startgg` + stubs). [Add a provider](docs/THEMING.md#3-add-a-provider-a-new-data-source) |
| `actions/*.cs` | the three Streamer.bot C# actions |

The helper needs Node and `ws`. The pages load their own local scripts. See the
[wire protocol](docs/PROTOCOL.md) for commands, status, results and action errors.

## Quick start (offline, no Streamer.bot)

Use a separate checkout, a terminal dedicated to the mock and unused test ports.
Close the mock before running the verification suites. Its defaults overlap the
live server ports. In PowerShell, run the following from the extracted folder.

```powershell
npm ci
$env:SB_HTTP_PORT = '7479'
$env:SB_WS_PORT = '8086'
npm start
```

Open <http://127.0.0.1:7479/> and click a scene link, then **/mock/fixture**
in the original tab to broadcast the bundled example. The mock uses a legacy
sample with illustrative scores. It does not contact start.gg. The dock cannot
show a helper status in this scene-only demo. Press Ctrl+C and close the
terminal after the trial so its test settings do not carry over to a live run.

## Streamer.bot setup

Rehearse off air before first use. Keep chat and launch triggers disabled.
Use a trusted local machine with Node ≥ 18, npm and Streamer.bot. Download a
release ZIP or clone this repository. In the folder containing `package-lock.json`,
run `npm ci --omit=dev` before starting the helper, including when using the
optional launcher. The legacy `start-octet.bat` runs a full install if
`node_modules` is missing. Use the locked install first. Repeat after a dependency update with the helper stopped.

1. **Choose the bot.** Record the instance name, ports and the exact folder
   each mapping serves. Back up existing settings. Use separate copies and
   private configuration for different profiles. On a shared endpoint, follow
   the [switching instructions](#switching-profiles-on-a-shared-endpoint).
   Pick unique, nonempty instance names. Copy `octet-profile.example.json` to `octet-profile.json` beside
   `config.json`. Set `instanceName` to the exact name in Streamer.bot's
   WebSocket greeting, `sbPort` to its WebSocket port and `guardPort` to an
   unused local port (1024–65535) unique to this profile. A blank name or
   conflicting ports prevent startup.
2. **Check the servers.** Octet currently needs a loopback WebSocket endpoint
   (default `127.0.0.1:8080`) without authentication. Keep both servers local.
   Other clients with WebSocket access can issue actions and read events,
   including tournament URLs.
   If your existing server requires authentication, keep that protection in
   place and use the offline mock until Octet supports your setup.
3. **Map only the HTTP folders.** On the local HTTP server (default
   `127.0.0.1:7474`), map `octet-overlay` to `overlay/` and `octet-shared` to
   `octet-shared/` in the same copy. Never serve the bundle root, private
   profile, config or logs. Both pages use the shared folder.
4. **Create one blocking action queue.** Put both actions below in that same
   blocking queue. Overlapping runs on the Default queue can mix arguments.
   A successful `DoAction` reply confirms queueing only. Check the actual
   status and result on the receiving page.
   - **Octet Push** uses [octet-push.cs](actions/octet-push.cs).
   - **Octet Command** uses [octet-command.cs](actions/octet-command.cs)
     for commands and status.
   - Give each action one *Core → C# → Execute C# Code* sub-action. Paste
     the corresponding file and compile it. Leave all chat triggers unbound.
5. **Configure the helper.** On first install copy `config.example.json` to
   `config.json`. Preserve an existing configuration. Keep the file private.
   Start with a blank tournament URL and `autoStart` off. Run `npm run sidecar`
   in a fresh terminal. For optional **Octet Sidecar Start**, use
   [octet-sidecar-start.cs](actions/octet-sidecar-start.cs) outside the
   blocking queue. Set `BUNDLE` to the absolute folder for this profile. Add `System.dll`
   on the **References** tab and compile. Stop the manual helper before
   testing the launcher off air. Check the guard and a fresh status.
   The launcher checks the folder, helper modules, instance profile, installed
   `ws` package and `node.exe` on `PATH`. Remove conflicting `OCTET_CONFIG` overrides.
   A launch request still needs a matching greeting and a fresh dock status.
6. **Check the pages.** Use the URLs below with your bot's ports. Confirm
   that the dock receives a fresh status. In OBS open **Docks** and add its
   URL under **Custom Browser Docks**. Test the scene in an off-air OBS
   Browser Source at 1920 × 1080. Check a known event and the replay after
   refreshing the source. Verify the [off-air checklist](docs/REMEDIATION-PLAN.md#off-air-checklist-for-each-selected-profile)
   before putting a view on air.

| Page | Example URL |
| --- | --- |
| OBS scene | `http://127.0.0.1:7474/octet-overlay/octet.html?sbport=8080&instance=My%20Bot` |
| Control dock | `http://127.0.0.1:7474/octet-shared/control.html?sbport=8080&instance=My%20Bot` |

Replace `My%20Bot` with the exact URL-encoded instance name on both pages.
A missing `sbport` uses 8080. A supplied port must contain decimal digits and
be in the range 1–65535. Malformed or conflicting options prevent a connection.
Legacy links without `instance` remember the first greeting until page reload.

The dock keeps unsaved URL and phase edits across reconnects. Press **Enter**
or use the adjacent button to submit. Press **Escape** to restore the last
confirmed value. A queue receipt alone cannot confirm success. If the dock
reports a missing action, check its name and compilation. If it reports no
sidecar response, check the helper log and profile.

After a disconnect, wait for a fresh status. A matching URL or phase confirms
your last submission. If you edited it again, the new draft remains in the
field. A Push error concerns the result. It clears on a valid replay or update.

![Connected Octet test dock with polling active and Auto start/stop checked](docs/octet-control.png)

*The sample dock is connected to a local mock and a real helper with synthetic
provider responses. The placeholder URL is for illustration.*

### Check a tournament

1. Paste an event URL in the dock and click **Set**. A new URL immediately
   replaces the previous event and its saved replay with a waiting view.
2. Choose **Poll now** for one refresh or **Start polling** to keep updating.
   Check the resolved phase, time of last poll, preview and actual scene.
   Use **Apply** for a phase override. Clear the override to use the last phase.
3. **Stop** keeps the picture and cancels further polling. To remove the saved
   result, empty the URL and click **Set**. Reload the source and check that
   it is waiting. Each installation keeps its own `octet.payload` global.
   If delivery failed, restore **Octet Push**, submit the blank URL again
   and check a freshly opened source. This also works after a helper restart.

### Switching profiles on a shared endpoint

For each profile choose a separate folder, guard and launcher. Enable the
**Application Started** trigger only for **Octet Sidecar Start** after an
off-air test. Starting the helper and starting a recurring tournament poll
are separate choices. A blank URL and `autoStart: false` keep the helper idle
until you use the dock. Leave chat unbound unless separately configured.

Two optional Booleans in `octet-profile.json` control handoff.

- `allowEnvKey` defaults to true. Set it to false on a shared machine to
  ignore inherited `STARTGG_API_KEY` values for that bot. A key in the
  profile's private config still takes precedence.
- `exitOnMismatch` defaults to false. Set it to true with automatic launch
  on both bots. A different named bot on the same endpoint then releases
  an idle helper. An in-flight poll, a pending manual refresh or an
  unconfirmed result keeps the old helper available for its owner. The
  guard prevents duplicate helpers. New fetches wait for the correct bot.

Switch off air. Wait for delivery, stop polling if desired, close the dock,
exit the first bot completely, then start the other bot. For manual launch,
stop the old helper after delivery and launch the new one yourself. Open
the matching pinned dock and refresh its scene. Verify the instance,
selection, schedule and replay before switching to Program.

## Private settings and recovery

Keep each bot's helper, files, log, launcher and keys in its own folder.
Only map the two browser folders. The helper checks the instance name on
each connection before subscribing, resuming work or sending data. This
prevents accidental profile mix-ups. Keep the server on trusted loopback
with distinct names because the name check cannot authenticate a peer.

- `OCTET_CONFIG` selects another settings path. Its directory also owns
  `octet-profile.json` and `octet-sidecar.log`. The helper keeps one old log
  as `octet-sidecar.log.1` when the active log reaches about 1 MiB.
- Remove stale `SB_WS_URL`, `SB_WS_PORT` and `OCTET_GUARD_PORT` overrides.
  Any overrides must agree with the profile. Only loopback WebSocket URLs
  are accepted. Check the log before relaunching an apparently silent helper.
- For temporary access, leave `startggApiKey` empty and set `STARTGG_API_KEY`
  only in the helper's own environment. This requires `allowEnvKey`
  to be true. Environment keys are never copied into settings.
- A missing configuration is seeded from `config.example.json`. If the file
  is unreadable or invalid the dock reports in-memory use. Stop the helper,
  back up and repair the original, then restart. A failed save keeps the
  previous file. Correct the folder permissions and repeat the change.
  Resubmitting the same URL retries a failed save and keeps the current
  picture. Confirm the warning clears before relying on a restart.

## Formats

| Format | Shows | Auto-picked when |
|---|---|---|
| `bracket` | winners/losers/grand-final tree | single, double or elimination rounds |
| `grid` | one table per round-robin pool (rank · W-L) | phase is round-robin / swiss |
| `list` | up to eight ranked players with tied placements | other or missing phase type, or a bracket with no sets |

`"format": "auto"` follows the selected phase. The sidecar fetches overall
standings and the extra data needed for the requested view. Change the dock
format to fetch a different data set. Appending `&format=list`, `&format=grid`
or `&format=bracket` to the scene URL changes that page only. Without sets a
bracket falls back to the list. Without groups a grid uses overall standings.

The bracket shows the last rounds of one phase. It never stitches phases
together. Smaller double-elimination brackets leave more room for tags.
Dense qualifying rounds use compact rows. More than four sets in one retained
round continue on numbered pages. Grids split long pools into eight-row cards.
Extra pages rotate every ten seconds.

## Providers

**start.gg** is the only implemented provider. A Round.one or TourneyBot
URL leaves your selection, replay and schedule intact. Prefer an event URL.
For a tournament URL, Octet uses the sole event or a unique Street Fighter 6
event. If the choice is ambiguous, paste the event URL.

- **With a key**, Octet uses the [documented developer API](https://developer.start.gg/docs/authentication/)
  at `https://api.start.gg/gql/alpha`. Set `startggApiKey` privately or use
  the environment as described above. Access depends on the token.
- **Without a key**, Octet uses the site's undocumented web endpoint
  `https://www.start.gg/api/-/gql`. Its availability, behavior and limits can
  change without notice. Test the event before going on air.

The provider sends `Octet/<package version>` on either route. The helper picks
the last phase in the response unless `phaseName` matches another one by name
or substring, ignoring case. An unmatched phase falls back to the last
returned phase. The dock receives both names and a warning. Missing pages,
mismatched event IDs and matches without a usable bracket round leave the
last good view intact. Labeled grand finals and resets can use their names.
A grid uses overall standings only when the provider reports no
groups. Octet leaves missing and negative scores blank and counts wins from
completed matches with a matching winner.

Large phases can require multiple requests. Each connection has a 32-page
limit. The helper permits up to 72 requests in a rolling minute, including
retries, and observes provider backoff. Other tools using the same key share
the [provider’s limits](https://developer.start.gg/docs/rate-limits/). Use a
longer polling interval if the dock reports repeated limits.

A large grid can take several minutes. The dock shows when the helper will
continue. It keeps progress in memory and checks the event and pools again
before showing the full draw. The previous picture stays visible during a
refresh of the same selection. **Poll now** can finish across several windows
without enabling recurring polling. **Stop**, a selection change or a helper
restart discards unfinished work.

## Auto start/stop

When configured, **Application Started** launches the helper. **Start polling** records recurring
polling intent in `autoStart`. A selected event and a matching bot are required
for recurring work. **Auto start/stop** (`autoSchedule`, on by default) controls
the timing once polling is active.

- An upcoming event sleeps until the next check, at most 15 minutes away for
  a future start time. Without a usable time the helper waits at least five
  minutes or the configured interval, whichever is longer. Changing the
  interval preserves a scheduled start check and provider cooldowns.
- Repeated **Start polling** clicks during a fetch share that request.
- A completed event stops recurring polling and keeps the final result on
  screen. Use **Poll now** for a correction. This does not enable polling.
- For the same event a failed refresh leaves the previous picture in place.
  A format or phase change requests fresh data even while stopped. The dock
  shows when the selection is pending. A lost connection suspends new fetches
  until the intended bot returns.

## Chat commands (optional)

**Leave chat unbound until you have tested permissions off air.** Restrict
every trigger and alias in Streamer.bot to **the broadcaster and moderators**.
The action filters command names. Streamer.bot controls who may run them.

| Allowed name | Example | Effect |
| --- | --- | --- |
| `start` | `!octet start` | Start continuous polling |
| `stop` | `!octet stop` | Stop continuous polling |
| `pollNow` | `!octet pollNow` | Fetch once |
| `status` | `!octet status` | Refresh the operator dock |
| `setFormat` | `!octet setFormat grid` | Select auto, bracket, grid or list |
| `setFlags` | `!octet setFlags off` | Set country flag visibility |

Names are case-insensitive. A dedicated trigger such as `!pollNow` also
works when explicitly configured. Other names, including `__status`, are
refused in shared chat, dedicated chat and raw input. Use explicit dock or
Stream Deck arguments for URL, phase, interval and scheduling changes.
The action sends no public chat reply.

**Upgrading the actions.** Back up the previous code and trigger settings.
Recompile Octet Command and Octet Push together on the blocking queue. If
using the optional launcher, set its private folder again and compile it
separately. Keep triggers off during the test. Verify an allowed command,
a refusal, a viewer denial, a manual start, a duplicate launch and a clean
restart before enabling any approved triggers.

## Ports

| Port | Use |
|---|---|
| 8080 / 7474 | Streamer.bot WebSocket / HTTP (shared with other SB components) |
| 7498 | example guard for one profile (`guardPort`) |
| 7479 / 8086 / 7499 | isolated test HTTP / WebSocket / guard |

## Updating an installation

Stop polling off air and wait for delivery. Back up the private profile, config,
actions and mappings. Stop the helper. Install the new lockfile with
`npm ci --omit=dev`. Keep the sidecar, its sibling modules, `platforms/`, package
metadata and both page folders from the same build. Preserve the private files.
Check the [changelog](CHANGELOG.md) for changed actions. Restart the helper,
reload the dock, refresh the OBS source and check replay before going on air.
For rollback, restore the previous build, actions, paths and matching private
files together. Verify the previous selection before showing it.

## Dev / verification

Use `npm ci` in a development checkout. The release checks ran on Windows
with Node 22.24.0 and npm 11.7.0. Close a manual mock before starting
a suite. The tests check availability of ports 7479, 8086 and 7499. They run
with a private configuration and local provider responses.

```bash
npm run verify            # offline model, sidecar, mock and provider checks
npm run verify:render     # real browser DOM, layout and control checks
npm run verify:cs         # Windows .NET Framework 4.x compiler and CPH stand-in
npm run shots             # four previews in a temporary folder
npm run shots -- --write-docs  # explicitly replace the tracked screenshots
```

The test runner enables local fixtures only in its disposable child process.
For an isolated manual test, `OCTET_ALLOW_STUB=1` permits `stub:` references
such as `stub:platforms/fixtures/stub-result.json` for a normalized local
result under the bundle. Linked or external files are rejected. Keep this
variable unset in production.
Fixture and command errors are reported in the dock.

The browser checks require an installed Edge, Chrome or Playwright Chromium.
Inspect the four previews before replacing tracked images. The generator
checks the connected mock dock, scheduling and a successful synthetic poll.
The C# harness compiles all three actions. It checks the launch parameters
with process creation intercepted. Real Streamer.bot compilation, queue and
permission checks require a separate off-air rehearsal.
For a separate, opt-in live provider check use `node tools/live-check.mjs "<event-url>"`.
This command reads `STARTGG_API_KEY` directly from its own environment and
prints results including player names. Keep that output private.

## Author & support

Built by **Ashe "Flash" Galatine**.

- Email — [AsheJunius@gmail.com](mailto:AsheJunius@gmail.com)
- X — [@FlashGalatine](https://x.com/FlashGalatine) · BlueSky — [@projectgalatine.com](https://bsky.app/profile/projectgalatine.com)
- Twitch — [FlashGalatine](https://www.twitch.tv/FlashGalatine) · Discord — [Project Galatine](https://discord.gg/K6pRfSvu2Q)
- Support — Patreon [ProjectGalatine](https://www.patreon.com/ProjectGalatine) · CashApp [$ProjectGalatine](https://cash.app/$ProjectGalatine)

## Credits & license

Released under the [MIT license](LICENSE). The start.gg client is adapted from
[Zipper](https://github.com/FlashGalatine/zipper-ticker). The scene relay and
country table come from [Tally](https://github.com/FlashGalatine/tally-scorebug)
and StreamScoreboard. See [third-party notices](THIRD_PARTY_NOTICES.md)
for dependencies and provider terms.
