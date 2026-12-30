// grid — round-robin / pools display: one table per pool (rank · flag · player ·
// W-L). When the model has no groups (a provider that only gives overall
// standings), it degrades to a single pool built from model.standings. This is
// the canonical "add a format" example (see docs/THEMING.md).

import { el, flagEl, nameEl } from './util.js';

function poolTable(label, standings, showFlags, withRecord) {
  const pool = el('div', 'oc-pool');
  pool.appendChild(el('div', 'oc-pool-label', label));
  const table = el('table', 'oc-pool-table');

  const tbody = el('tbody');
  for (const s of standings) {
    const tr = el('tr', `oc-row oc-place-${s.placement}`);
    tr.appendChild(el('td', 'oc-place', String(s.placement)));
    tr.appendChild(flagEl('td', s.flag, showFlags));
    const nameTd = el('td', 'oc-name-cell');
    nameTd.appendChild(nameEl(s.name));
    tr.appendChild(nameTd);
    if (withRecord) {
      tr.appendChild(el('td', 'oc-record', `${s.wins || 0}-${s.losses || 0}`));
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  pool.appendChild(table);
  return pool;
}

// Eight rows fit a card at broadcast scale. Long pools continue in reading
// order with the row range kept separate from the actual (possibly tied) rank.
export function render(stage, model) {
  const showFlags = model.showFlags !== false;
  const overall = !model.groups?.length;
  const groups = overall ? [{ label: model.phaseName || 'Standings', standings: model.standings.slice(0, 8) }]
    : model.groups;
  if (overall && !groups[0].standings.length) {
    stage.appendChild(el('div', 'oc-empty', 'Waiting for pool results…'));
    return;
  }

  const cards = [];
  let short = true;
  for (const group of groups) {
    const rows = group.standings;
    const label = group.label || 'Pool';
    for (let i = 0; i < Math.max(1, rows.length); i += 8) {
      const chunk = rows.slice(i, i + 8);
      if (chunk.length > 4) short = false;
      const card = poolTable(label, chunk, showFlags, !overall);
      if (rows.length > 8) {
        card.firstChild.appendChild(el('span', 'oc-range', (i + 1) + '–' + (i + chunk.length) + ' / ' + rows.length));
      }
      if (!rows.length) card.appendChild(el('div', 'oc-wait', 'Awaiting results'));
      cards.push(card);
    }
  }

  const wrap = el('div', 'oc-grid');
  const capacity = short ? 12 : 8;
  for (let i = 0; i < cards.length; i += capacity) {
    const page = el('div', 'oc-grid-page');
    const batch = cards.slice(i, i + capacity);
    page.style.setProperty('--columns', Math.min(4, batch.length));
    page.hidden = i > 0;
    page.append(...batch);
    wrap.appendChild(page);
  }
  if (cards.length > capacity) {
    wrap.appendChild(el('div', 'oc-page-count', 'Page 1 / ' + Math.ceil(cards.length / capacity)));
  }
  stage.appendChild(wrap);
}
