// bracket — the primary format: a double/single-elim tree of the top cut.
//
// start.gg's `round` field encodes bracket side: positive = winners, negative =
// losers; Grand Final (+ Reset) is split out by its round text. We bucket sets
// into columns by round and lay out three bands — Winners (top), Grand Final
// (right), Losers (bottom). Column count is derived from the rounds present, so
// the same code renders cuts of up to eight players. Winner slot is accented. Live
// sets pulse; TBD slots render muted.

import { el, shortRound, flagEl, nameEl } from './util.js';

function slotEl(player, isWinner, showFlags) {
  const p = player || {};
  const isTbd = !p.name || p.name === 'TBD';
  const slot = el('div', 'oc-slot' + (isWinner ? ' oc-winner' : '') + (isTbd ? ' oc-tbd' : ''));
  slot.appendChild(flagEl('span', p.flag, showFlags));
  slot.appendChild(nameEl(p.name));
  slot.appendChild(el('span', 'oc-score', p.score != null ? String(p.score) : ''));
  return slot;
}

function setEl(set, showFlags) {
  const box = el('div', `oc-set oc-state-${set.state || 'upcoming'}`);
  box.appendChild(slotEl(set.p1, set.winner === 1, showFlags));
  box.appendChild(slotEl(set.p2, set.winner === 2, showFlags));
  return box;
}

// A column of sets that share a round, with an optional round label.
function colEl(label, sets, showFlags) {
  const col = el('div', 'oc-col');
  if (label) col.appendChild(el('div', 'oc-round-label', label));
  const wrap = el('div', 'oc-col-sets');
  for (const s of sets) {
    if (/grand final.*reset/i.test(s.roundText)) wrap.appendChild(el('div', 'oc-reset-label', 'Reset'));
    wrap.appendChild(setEl(s, showFlags));
  }
  col.appendChild(wrap);
  return col;
}

// Trim a side's sets to the top cut. When an event's final phase IS the whole
// bracket (no dedicated "Top 8" phase), start.gg hands us every round; keep only
// the last `n` rounds so the tree stays a Top 8 (last 2 winners rounds = Semi +
// Winners Final; last 4 losers rounds include both elimination openers). A phase that
// is already a top cut has ≤ n rounds and is returned untouched. Grand Final is
// filtered out before this and always kept by the caller.
export function keepLastRounds(sets, n, byMagnitude) {
  if (sets.length <= 1) return sets;
  const rounds = [...new Set(sets.map((s) => s.round))];
  if (rounds.length <= n) return sets;
  rounds.sort((a, b) => (byMagnitude ? Math.abs(a) - Math.abs(b) : a - b));
  const keep = new Set(rounds.slice(-n));
  return sets.filter((s) => keep.has(s.round));
}

function columnsByRound(sets, order) {
  const map = new Map();
  for (const s of sets) {
    const k = s.round;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  }
  const rounds = [...map.keys()].sort((a, b) => order === 'losers' ? Math.abs(a) - Math.abs(b) : a - b);
  return rounds.map((r) => ({ label: shortRound(map.get(r)[0].roundText), sets: map.get(r) }));
}

function band(cls, label, columns, showFlags) {
  const grp = el('div', `oc-side ${cls}`);
  grp.appendChild(el('div', 'oc-side-label', label));
  const cols = el('div', 'oc-cols');
  for (const c of columns) cols.appendChild(colEl(c.label, c.sets, showFlags));
  grp.appendChild(cols);
  return grp;
}

export function render(stage, model) {
  const showFlags = model.showFlags !== false;
  const sets = Array.isArray(model.sets) ? model.sets : [];
  if (!sets.length) {
    stage.appendChild(el('div', 'oc-empty', 'Waiting for the top-cut bracket…'));
    return;
  }

  const isGF = (s) => /grand final/i.test(s.roundText || '');
  let winners = sets.filter((s) => s.round > 0 && !isGF(s));
  let losers = sets.filter((s) => s.round < 0 && !isGF(s));
  const grandFinal = sets.filter(isGF).filter(s => {
    // An unused reset sometimes remains as a placeholder after completion.
    return !(model.tournament?.state === 'completed' && /reset/i.test(s.roundText)
      && s.state === 'upcoming' && !s.winner && s.p1?.score == null && s.p2?.score == null);
  }).sort((a, b) => Number(/reset/i.test(a.roundText)) - Number(/reset/i.test(b.roundText)) || a.round - b.round);

  if (!winners.length && !losers.length && !grandFinal.length) {
    throw new Error('No displayable bracket match');
  }

  // A full double-elimination cut has 2, 2, 1 and 1 matches on the losers side.
  const singleElim = losers.length === 0 && model.bracketType !== 'DOUBLE_ELIMINATION';
  const winnerRounds = singleElim && !grandFinal.length ? 3 : 2;
  winners = keepLastRounds(winners, winnerRounds, false);
  losers = keepLastRounds(losers, 4, true);

  // Qualifying phases can stop before the finals, leaving more than two
  // matches in BOTH bands. Keep the normal cut intact and page deep columns.
  const win = columnsByRound(winners, 'winners');
  const lose = columnsByRound(losers, 'losers');
  const depth = cols => Math.max(0, ...cols.map(c => c.sets.length));
  const pageCount = Math.max(1, Math.ceil(Math.max(depth(win), depth(lose)) / 4), Math.ceil(grandFinal.length / 2));
  const container = pageCount > 1 ? el('div', 'oc-bracket-pages') : stage;
  for (let index = 0; index < pageCount; index++) {
    const portion = cols => cols.map(c => ({ ...c, sets: c.sets.slice(index * 4, index * 4 + 4) }))
      .filter(c => c.sets.length);
    const top = portion(win);
    const lower = portion(lose);
    const finals = grandFinal.slice(index * 2, index * 2 + 2);
    const bracket = el('div', 'oc-bracket');
    bracket.hidden = index > 0;
    if (depth(top) + depth(lower) > 4) bracket.classList.add('oc-compact');
    if (top.length) bracket.appendChild(band('oc-winners', 'Winners', top, showFlags));
    if (finals.length) bracket.appendChild(band('oc-grandfinal', 'Grand Final', [{ label: '', sets: finals }], showFlags));
    if (lower.length) bracket.appendChild(band('oc-losers', 'Losers', lower, showFlags));
    container.appendChild(bracket);
  }
  if (pageCount > 1) {
    container.appendChild(el('div', 'oc-page-count', 'Page 1 / ' + pageCount));
    stage.appendChild(container);
  }
}
