# Octet — a live Top-8 / top-cut tournament scene for OBS, driven by Streamer.bot

Octet is a single OBS browser source that shows a tournament's **final bracket
(top cut)** and updates live as sets finish. It reads **start.gg** now (other
services are drop-in). Two things make it flexible:

- **Format-agnostic** — the same data renders as a **bracket tree**, a **grid**
  (round-robin pools), or a **standings list**. Octet auto-picks from the
  bracket type, or you force one.
- **Theme-agnostic** — reskin it entirely in CSS to match your StreamKit; the JS
  only sets text and classes. See [docs/THEMING.md](docs/THEMING.md).

Before setting up a live event, review the [known issues and remediation plan](docs/REMEDIATION-PLAN.md)
for bracket coverage, chat permissions and the off-air installation checklist.

![bracket](docs/octet-bracket.png)

<sub>Grid (round-robin) and list formats: [docs/octet-grid.png](docs/octet-grid.png) · [docs/octet-list.png](docs/octet-list.png)</sub>

## Pieces

| Piece | What it is |
|---|---|
| `overlay/octet.html` + `formats/` | the scene (OBS Browser Source), one renderer per format |
| `octet-shared/transport.js` + `panel-core.js` | the shared WebSocket client and scene relay (raw WS, no CDN — works offline in OBS CEF) |
| `octet-shared/control.html` + `control.js` | operator controls for the event URL, polling, format and flags |
| `octet-sidecar.mjs` + `octet-delivery.mjs` + `octet-state.mjs` | the Node poller — fetches start.gg, pushes `octet:update` |
| `platforms/` | data providers (`startgg` + stubs); [add one](docs/THEMING.md#3-add-a-provider-a-new-data-source) |
| `actions/*.cs` | the three Streamer.bot C# actions |

Only runtime dependency anywhere is `ws`. Nothing from npm ships to the browser.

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
to display sample data. No sidecar or streaming account is needed. Close this
terminal after the trial so its test settings do not carry over to a live run.

## Streamer.bot setup

Rehearse off air before first use. Keep chat and launch triggers disabled.
Use a trusted local machine with Node ≥ 18, npm and Streamer.bot. Download a
release ZIP or clone this repository. In the folder containing `package-lock.json`,
run `npm ci --omit=dev` before starting the helper, including when using the
optional launcher. Repeat after a dependency update with the helper stopped.

1. **Choose the bot.** Record the instance name, ports and the exact folder
   each mapping serves. Back up existing settings. Use separate copies and
   private configuration for different profiles. Follow the profile switch
   instructions below on a shared endpoint. Pick unique, nonempty instance
   names. Copy `octet-profile.example.json` to `octet-profile.json` beside
   `config.json`. Set `instanceName` to the exact name in Streamer.bot's
   WebSocket greeting, `sbPort` to its WebSocket port and `guardPort` to an
   unused local port (1024–65535) unique to this profile. A blank name or
   conflicting ports prevent startup.
2. **Check the servers.** Octet currently needs a loopback WebSocket endpoint
   (default `127.0.0.1:8080`) without authentication. Keep the endpoint local.
   If your existing server requires authentication, keep that protection in
   place and use the offline mock until Octet supports your setup.
3. **Map the HTTP folders.** On the local HTTP server (default
   `127.0.0.1:7474`), map `octet-overlay` to `overlay/` and `octet-shared` to
   `octet-shared/` in the same copy. Both pages use the shared folder.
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
   blocking queue. Set `BUNDLE`, add the `System.dll` reference, compile
   and check startup manually before considering an automatic trigger.
   The launcher checks the folder, helper modules, instance profile, installed
   ws package and node.exe on PATH. Remove conflicting OCTET_CONFIG overrides.
   A launch request still needs a matching greeting and a fresh dock status.
6. **Check the pages.** Use the URLs below with your bot's ports. Confirm
   that the dock receives a fresh status. Test the scene in an off-air OBS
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

![control](docs/octet-control.png)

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
  only in the helper's own environment. A key explicitly stored in the file
  takes precedence. Environment keys are never copied into settings.
- A missing configuration is seeded from `config.example.json`. If the file
  is unreadable or invalid the dock reports in-memory use. Stop the helper,
  back up and repair the original, then restart. A failed save keeps the
  previous file. Correct the folder permissions and repeat the change.

## Formats

| Format | Shows | Auto-picked when |
|---|---|---|
| `bracket` | winners/losers/grand-final tree | phase is single/double elimination |
| `grid` | one table per round-robin pool (rank · W-L) | phase is round-robin / swiss |
| `list` | ranked standings 1–8 (ties preserved) | anything else, or before the bracket starts |

`format:"auto"` (default) reads the final phase's bracket type. Override per-source
with `?format=`, or globally from the control page / `config.json`. A source
override can show only the data already fetched. Select a format in the dock
to fetch its data. The grid splits long pools into eight-row cards. Extra
pages rotate every ten seconds and display their position. A bracket shows
the top cut of the selected phase. It never stitches earlier phases into the
final one. Deep qualifying rounds use more compact rows. More than four
sets in one retained round continue on numbered pages.

## Providers

**start.gg** is implemented (event or tournament URL; keyless via the public proxy,
or set `startggApiKey` for the official API — higher rate limits, private events).
Octet targets the **final phase** (the top cut) automatically; override with
`phaseName`. `roundone` / `tourneybot` are declared stubs; Challonge and Matcherino
are planned drop-ins — see [docs/THEMING.md](docs/THEMING.md#3-add-a-provider-a-new-data-source).

An unmatched phase falls back to the last returned phase. The dock receives
both names and a warning. A missing or inconsistent page leaves the previous
view intact. A grid uses overall standings only when the provider reports no
groups. Octet leaves missing and negative scores blank and counts wins from
completed matches with a matching winner.

Large phases can require multiple requests. Each connection has a 32-page
limit. The helper permits up to 72 requests in a rolling minute, including
retries, and observes provider backoff. Other tools using the same key share
the [provider’s limits](https://developer.start.gg/docs/rate-limits/). Use a
longer polling interval if the dock reports repeated limits.

## Auto start/stop

On by default (the checkbox next to the polling buttons; `autoSchedule` in
`config.json`): start polling any time — before the event begins the sidecar
just sleeps until the start.gg start time (re-checking every 5 minutes if there
isn't one), and once the event completes it pushes the final top cut and stops
polling by itself. The results stay on the overlay.
Manage scheduling from the control dock. **Poll now** requests one refresh
without changing continuous polling. After a final score correction you can
refresh once and stay stopped. Stop cancels the current refresh and queued work. A different URL immediately clears the scene and its replay. An error on the same URL retains the last results. Format and phase changes fetch once even while stopped. A pending indicator in the dock means the selected view has not yet loaded.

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
| 7479 / 8086 / 7499 | verify mock HTTP / WS / guard (off-default, safe beside live SB) |

## Dev / verification

Use `npm ci` in a development checkout. Close a manual mock before starting
a suite. The tests check ownership of ports 7479, 8086 and 7499. They run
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
to local JSON files in the repository. Keep this variable unset in production.
Fixture and command errors are reported in the dock.

The browser checks require an installed Edge, Chrome or Playwright Chromium.
Inspect the printed screenshot folder for visual issues. The C# harness compiles all three actions. It checks the launch parameters
with process creation intercepted. Real Streamer.bot compilation, queue and
permission checks require a separate off-air rehearsal.
For a separate, opt-in live provider check use `node tools/live-check.mjs "<event-url>"`.

## Author & support

Built by **Ashe "Flash" Galatine**.

- Email — [AsheJunius@gmail.com](mailto:AsheJunius@gmail.com)
- X — [@FlashGalatine](https://x.com/FlashGalatine) · BlueSky — [@projectgalatine.com](https://bsky.app/profile/projectgalatine.com)
- Twitch — [FlashGalatine](https://www.twitch.tv/FlashGalatine) · Discord — [Project Galatine](https://discord.gg/K6pRfSvu2Q)
- Support — Patreon [ProjectGalatine](https://www.patreon.com/ProjectGalatine) · CashApp [$ProjectGalatine](https://cash.app/$ProjectGalatine)

## Credits & license

MIT — see [LICENSE](LICENSE). The start.gg client is adapted from the sibling
[Zipper](https://github.com/FlashGalatine/zipper-ticker) ticker (same author, MIT); the
panel-core transport and country-flag table come from
[Tally](https://github.com/FlashGalatine/tally-scorebug) / StreamScoreboard. Sole runtime
dependency is [ws](https://github.com/websockets/ws) (MIT); `playwright-core` is dev-only.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Talks to tournament services over
their public endpoints — respect each service's terms and keep the poll interval
reasonable (floored at 15 s).
