# Theming & extending Octet

Octet has three independent extension axes:

1. **Theme** — reskin the look in pure CSS (this is what most people want).
2. **Format** — add a new way to lay out the top cut (a fourth renderer).
3. **Provider** — add a new data source (Challonge, Matcherino, …).

The renderers create the layout, text and country attributes. Presentation comes from
[`overlay/octet.css`](../overlay/octet.css). So a theme can restyle anything
without touching logic.

---

## 1. Reskin (CSS)

Everything visual is a `:root` custom property at the top of `octet.css`. Change
those and you've reskinned Octet. Three ways, cheapest first:

### A. OBS per-source Custom CSS (no files touched)
In the Browser Source properties, paste overrides into **Custom CSS**:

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
Change the `:root` block once; every source picks it up on cache refresh.

### C. Swap the stylesheet / fit a StreamKit
Because the JS is skin-agnostic, you can replace `octet.css` wholesale with your
own — keep the class names (below) and any DOM-compatible stylesheet works. To
match a StreamKit, set `--octet-pos-x/y`, `--octet-stage-w`, the fonts, and the
palette to your kit's values.

### The knobs (`:root`)

| Group | Variables |
|---|---|
| Placement | `--octet-pos-x`, `--octet-pos-y`, `--octet-stage-w`, `--octet-align` |
| Type | `--octet-font`, `--octet-title-size`, `--octet-name-size`, `--octet-place-size`, `--octet-score-size`, `--octet-label-size` |
| Palette | `--octet-panel-bg`, `--octet-row-bg`, `--octet-fg`, `--octet-muted`, `--octet-edge`, `--octet-radius`, `--octet-shadow` |
| Accents | `--octet-accent`, `--octet-gold`, `--octet-silver`, `--octet-bronze`, `--octet-live`, `--octet-final` |
| Bracket | `--octet-set-w`, `--octet-set-bg`, `--octet-line`, `--octet-winner-bar`, `--octet-winning-score`, `--octet-gap` |

### Class hooks (stable — safe to target)

- Header: `#tourney`, `#phase`, `.state-tag.is-live`, `.state-tag.is-final`
- Player cell: `.oc-flag`, `.oc-name` (`.oc-sponsor` + `.oc-tag`), `.oc-score`
- Placement accents: `.oc-place-1` / `.oc-place-2` / `.oc-place-3`
- Bracket: `.oc-bracket`, `.oc-winners` / `.oc-losers` / `.oc-grandfinal`,
  `.oc-set`, `.oc-slot.oc-winner`, `.oc-slot.oc-tbd`,
  `.oc-set.oc-state-in_progress` (live), `.oc-set.oc-state-upcoming`
- List: `.fmt-list .oc-row`; Grid: `.fmt-grid .oc-pool`, `.oc-record`
- Disconnected: `body.offline` (SB dropped)
- Active format: `body[data-format="bracket|grid|list"]`

### Local assets and readability

The bracket accent and winning score can use different colors. A theme with
a dark accent can set `--octet-winning-score: var(--octet-gold)`. Declare
`@font-face` for local fonts and verify the fallback on a clean machine.

The stock flag cell contains an emoji. Windows may show country initials.
A valid pair also sets a lowercase `data-country` attribute on that same cell.
It disappears with the flags switch. A theme can use its own local assets.
For example, with an available Canadian flag beside the stylesheet, use

```css
.oc-flag[data-country="ca"] {
  background: url("./ca.svg") center / 24px 18px no-repeat;
  color: transparent;
}
```

At 1920 × 1080 the grid uses up to four columns and eight rows per card.
Keep `.oc-grid-page[hidden]` hidden. Check the page counter, row ranges and
long sponsor names over light and dark backgrounds after changing sizes.

---

## 2. Add a format (a new renderer)

A format is one file exporting `render(stageEl, model)`. The `model` is the
`octet:update` payload (see [PROTOCOL.md](PROTOCOL.md)). `octet.js` builds a detached
`#stage`, tags it `fmt-<name>`, calls your renderer and swaps the complete view on success.

1. Write `overlay/formats/<name>.js`:
   ```js
   import { el, nameEl, flagText } from './util.js';
   export function render(stage, model) {
     // build DOM from model.standings / model.sets / model.groups
     stage.appendChild(el('div', 'my-thing', model.tournamentName));
   }
   ```
2. Register it in [`overlay/formats/index.js`](../overlay/formats/index.js):
   ```js
   import { render as mine } from './mine.js';
   export const FORMATS = { bracket, grid, list, mine };
   ```
3. Style `.fmt-mine …` in `octet.css`.
4. Select it: `?format=mine`, the control page, or map a `bracketType` to it in
   `resolveFormat`/`mapBracketType` ([`platforms/startgg.js`](../platforms/startgg.js))
   so **auto** picks it.

The three shipped formats are the reference: `list.js` (simplest), `grid.js`
(round-robin pools — the canonical "add a format" example), `bracket.js` (the
tree). Extend `verify.mjs` section [2] with a check for your format.

---

## 3. Add a provider (a new data source)

A provider is one file exporting `{ name, displayName, matches, parseId,
fetchTopCut }`. `fetchTopCut` returns the normalized model (PROTOCOL.md).

1. Copy [`platforms/roundone.js`](../platforms/roundone.js) (the stub template) to
   `platforms/<service>.js`; implement `fetchTopCut` to return
   `{ tournamentName, state, format, bracketType, phaseName, standings, sets, groups }`.
   A standings-only service (Matcherino/Challonge) just fills `standings` and
   sets `format:"list"` (or `"grid"` with `groups`).
2. Register it in [`platforms/index.js`](../platforms/index.js) — import + append to
   `PLATFORMS` (URL-host providers first; first `matches()` wins).
3. Add a recorded fixture under `platforms/fixtures/` and a normalizer check in
   `verify.mjs` section [1].

No other code changes — the sidecar, overlay, and formats are provider-agnostic.
Validate live with `node tools/live-check.mjs "<url>"`.
