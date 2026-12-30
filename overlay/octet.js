// Build the header and stage together. Keep the current picture on an invalid
// update, including its page position. Diagnostics belong in the control dock.
import { FORMATS, pickFormat } from './formats/index.js';

const override = new URLSearchParams(location.search).get('format')?.toLowerCase();
const selected = ['bracket', 'list', 'grid'].includes(override) ? override : null;
let timer = null;
let current = 0;
let pageKey = null;

function showPage(root, index) {
  const pages = root.querySelectorAll('.oc-grid-page, .oc-bracket-pages > .oc-bracket');
  current = pages.length ? index % pages.length : 0;
  pages.forEach((page, i) => { page.hidden = i !== current; });
  const count = root.querySelector('.oc-page-count');
  if (count) count.textContent = 'Page ' + (current + 1) + ' / ' + pages.length;
}

function render(model) {
  if (!window.octetValidUpdate(model)) return false;
  try {
    const previous = document.getElementById('octet');
    const next = previous.cloneNode(false);
    const header = previous.querySelector('.octet-head').cloneNode(true);
    header.querySelector('#tourney').textContent = model.tournament?.name || '';
    header.querySelector('#phase').textContent = model.phaseName || '';
    const state = header.querySelector('#state');
    const live = model.tournament?.state === 'in_progress';
    const final = model.tournament?.state === 'completed';
    state.textContent = live ? 'LIVE' : final ? 'FINAL' : '';
    state.className = 'state-tag' + (live ? ' is-live' : final ? ' is-final' : '');
    state.hidden = !live && !final;

    let format = pickFormat(model, selected);
    if (format === 'bracket' && !model.sets?.length) format = 'list';
    const stage = previous.querySelector('#stage').cloneNode(false);
    stage.className = 'stage fmt-' + format;
    FORMATS[format](stage, model);
    next.append(header, stage);

    const key = JSON.stringify([model.selectedAt, model.tournament?.url || model.tournament?.name, model.phaseName, format]);
    const paged = !!next.querySelector('.oc-page-count');
    if (paged) showPage(next, key === pageKey ? current : 0);
    previous.replaceWith(next);
    document.body.dataset.format = format;

    // A fresh score on the same page must not restart the rotation.
    if (!paged || key !== pageKey) {
      clearInterval(timer);
      timer = null;
    }
    if (paged && !timer) {
      timer = setInterval(() => showPage(document.getElementById('octet'), current + 1), 10000);
    }
    if (!paged) current = 0;
    pageKey = key;
    return true;
  } catch { return false; }
}

window.addEventListener('octet:update', event => {
  if (!render(event.detail)) event.preventDefault();
});
if (window.__octetLast) render(window.__octetLast);
