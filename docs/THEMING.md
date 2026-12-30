# Theming & extending Octet

Use CSS to change appearance. Octet supports three layouts, `bracket`, `grid`
and `list`. Adding a layout or data provider also requires code changes and
verification across the helper and both pages.

## 1. Reskin (CSS)

Start with [the stock stylesheet](../overlay/octet.css). A 1920 × 1080
Browser Source gives the stock layout 1728 pixels of stage width with a
96-pixel margin on each side.

### A. OBS per-source Custom CSS (no files touched)
Paste the following overrides into **Custom CSS** in the Browser Source properties.

```css
:root {
  --octet-pos-x: 60px;          /* move the scene */
  --octet-pos-y: 70px;          /* allow room for two rows of eight */
  --octet-accent: #7cf;         /* winner / focus color */
  --octet-panel-bg: rgba(10,12,20,.9);
  --octet-font: 'Rajdhani', system-ui, sans-serif;
}
```

### B. Edit `octet.css`
Change the `:root` block in a working copy and refresh each source that uses it.

### C. Swap the stylesheet / fit a StreamKit
Keep the stock stylesheet for geometry. Serve the theme and its assets from
a local HTTP mapping. If you use `@import`, put it first in Custom CSS and
use an absolute local URL. Match the profile's HTTP port. Keep custom assets
outside the installed Octet folders so an upgrade preserves the theme.

### Custom properties (`:root`)

| Group | Variables |
|---|---|
| Placement | `--octet-pos-x`, `--octet-pos-y`, `--octet-stage-w`, `--octet-align` |
| Type | `--octet-font`, `--octet-title-size`, `--octet-phase-size`, `--octet-name-size`, `--octet-place-size`, `--octet-score-size`, `--octet-label-size` |
| Palette | `--octet-panel-bg`, `--octet-row-bg`, `--octet-fg`, `--octet-muted`, `--octet-edge`, `--octet-radius`, `--octet-shadow` |
| Accents | `--octet-accent`, `--octet-gold`, `--octet-silver`, `--octet-bronze`, `--octet-live`, `--octet-final` |
| Bracket | `--octet-set-w`, `--octet-set-bg`, `--octet-line`, `--octet-winner-bar`, `--octet-winning-score`, `--octet-gap`, `--octet-row-gap` |

### Class hooks

| Target | Selectors |
| --- | --- |
| Header | `#tourney`, `#phase`, `.state-tag.is-live`, `.state-tag.is-final` |
| Player | `.oc-flag`, `.oc-name`, `.oc-sponsor`, `.oc-tag`, `.oc-score` |
| Placement | `.oc-place-1`, `.oc-place-2`, `.oc-place-3` |
| Bracket | `.oc-bracket`, `.oc-winners`, `.oc-losers`, `.oc-grandfinal`, `.oc-reset-label` |
| Match | `.oc-slot.oc-winner`, `.oc-slot.oc-tbd`, `.oc-set.oc-state-in_progress`, `.oc-set.oc-state-upcoming` |
| Standings and pools | `.fmt-list .oc-row`, `.fmt-grid .oc-pool`, `.oc-record`, `.oc-range` |
| Paging | `.oc-page-count`, `.oc-grid-page[hidden]`, `.oc-bracket[hidden]` |
| Scene state | `body.offline` and `body[data-format="bracket"]`, `body[data-format="grid"]` or `body[data-format="list"]` |

### Local assets and readability

The bracket accent and winning score can use different colors. A theme with
a dark accent can set `--octet-winning-score: var(--octet-gold)`. Declare
`@font-face` for local fonts and verify the fallback on a clean machine.

The stock flag cell contains an emoji. Windows may show country initials.
A valid pair also sets a lowercase `data-country` attribute on that same cell.
Turning flags off removes the attribute and text. The example below expects
a Canadian flag beside the stylesheet. Verify the file decodes on the actual
HTTP mapping before hiding the text. A local data URL with the correct image
media type also works if the server cannot serve a usable SVG.

```css
.oc-flag[data-country="ca"] {
  background: url("./ca.svg") center / 24px 18px no-repeat;
  color: transparent;
}
```

The grid uses up to four columns and eight players per card. Brackets use
compact rows in deep columns and extra width for short double-elimination
phases. Setting `--octet-set-w` explicitly overrides the automatic width.
Keep hidden pages hidden and leave space for the page counter. Check both
long player tags and sponsor prefixes with flags on and off. Review the
winner and score contrast on light and dark scenes in OBS.

## 2. Add a format (a new renderer)

The [scene](../overlay/octet.js) prepares a detached `#stage`, applies the
format class, calls `render(stage, model)` and swaps the complete picture on
success. The renderer receives the [wire update](PROTOCOL.md), including
`model.tournament?.name`, `model.phaseName`, `model.showFlags`, `model.standings`,
`model.sets` and `model.groups`. A clear has `model.tournament === null`.
Render text with `textContent` or the [DOM helpers](../overlay/formats/util.js).

Start with [list](../overlay/formats/list.js), [grid](../overlay/formats/grid.js)
or [bracket](../overlay/formats/bracket.js). The page's `format` query can select
only an existing renderer. It cannot fetch missing sets or pool results.

A fourth renderer requires changes to all of the following.

1. Update [FORMATS and pickFormat](../overlay/formats/index.js), the
   [page override](../overlay/octet.js) and CSS. Preserve the waiting state,
   error recovery and page rotation.
2. Extend the [saved formats](../octet-state.mjs), command validation in the
   [helper](../octet-sidecar.mjs), [dock options](../octet-shared/control.html)
   and [live check](../tools/live-check.mjs).
3. Decide what data must be fetched and update [format selection and queries](../platforms/startgg.js).
   Test forced and automatic selection, incomplete data, replay and long fields
   in the model and browser suites.

## 3. Add a provider (a new data source)

Only [start.gg](../platforms/startgg.js) currently fetches events. [Round.one](../platforms/roundone.js)
and [TourneyBot](../platforms/tourneybot.js) are placeholders.

1. Implement `name`, `displayName`, `matches(input)`, `parseId(input)` and
   `fetchTopCut(id, config, originalUrl)`. Honor `config.signal` during requests
   and return the [normalized result](PROTOCOL.md#the-normalized-model-provider-contract).
   Provider results use `tournamentName`. The sidecar creates the wire field
   `tournament.name`. Supply `startAt` as an ISO timestamp or null.
2. Register in [platforms/index.js](../platforms/index.js). The first matching
   provider wins. Set `implemented: true` only when it can fetch results.
   The helper rejects unimplemented adapters before changing a selection.
   Check URL selection, phase overrides, rate limits, pagination, credentials
   and sanitized diagnostics.
3. Exercise the adapter with synthetic fixtures and a loopback provider.
   Check retained ties, missing scores and both pages. Keep credentials and
   real event responses private. A successful standalone fetch covers the
   provider only. Rehearse the actions and display separately off air.
