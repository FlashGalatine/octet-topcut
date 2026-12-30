// Capture synthetic examples with the same isolated processes as the
// verification suites. No streaming accounts or external provider requests.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, HTTP_PORT, WS_PORT, assertAlive } from './test-kit.mjs';
import { session } from './session.mjs';
import { provider } from './provider.mjs';
import { model, page as connection } from './provider-data.mjs';
import { topEight } from './top-eight.mjs';

const DOCS = process.argv.includes('--write-docs') ? join(ROOT, 'docs') : await mkdtemp(join(tmpdir(), 'octet-shots-'));
const local = 'http://127.0.0.1:' + HTTP_PORT;
const query = '?sbport=' + WS_PORT + '&instance=Octet%20test';
const BACKDROP = 'html{background:radial-gradient(120% 120% at 20% 0%,#182033,#0a0d14)!important}';
const sample = topEight({ reset: true });
const eventUrl = 'https://www.start.gg/tournament/sample/event/sf6';

function gridPayload() {
  const groups = ['A', 'B'].map((label, i) => ({
    label,
    standings: [0, 1, 2, 3].map(j => ({
      ...sample.standings[j * 2 + i], placement: j + 1, wins: 3 - j, losses: j,
    })),
  }));
  return {
    type: 'octet:update', tournament: { ...sample.tournament, state: 'in_progress' },
    format: 'grid', phaseName: 'Round Robin', bracketType: 'ROUND_ROBIN', showFlags: true,
    standings: [], sets: [], groups,
  };
}

// Feed the actual poller the same entrants before the finals. The test
// preload routes every fetch to an ephemeral loopback provider.
function reply({ operationName }) {
  const entrants = sample.standings.map(({ name, placement }, i) => ({ placement, entrant: { id: i + 1, name } }));
  if (operationName === 'OctetEventPhases') {
    const event = model({
      name: sample.tournament.name, standings: connection(entrants),
      phases: [{ id: 2, name: sample.phaseName, bracketType: sample.bracketType }],
    });
    return { data: { event } };
  }
  if (operationName !== 'OctetPhaseSets') throw new Error('Unexpected operation');
  const sets = sample.sets.slice(0, 8).map(set => {
    const slots = [set.p1, set.p2].map(p => ({
      entrant: entrants.find(row => row.entrant.name === p.name).entrant,
      standing: { stats: { score: { value: p.score } } },
    }));
    return { id: set.id, round: set.round, fullRoundText: set.roundText, state: 3, slots,
      winnerId: slots[set.winner - 1].entrant.id };
  });
  return { data: { event: { id: model().id, sets: connection(sets) } } };
}

async function capture(browser, { wire, send }) {
  const scene = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await scene.goto(local + '/octet-overlay/octet.html' + query);
  await scene.addStyleTag({ content: BACKDROP });
  const views = [sample, { ...sample, format: 'list', sets: [] }, gridPayload()];
  for (const view of views) {
    const payload = { ...view, generatedAt: new Date().toISOString() };
    const at = wire.mark();
    wire.action('Octet Push', { octetPayload: JSON.stringify(payload) });
    await wire.next(at, event => event.generatedAt === payload.generatedAt);
    await scene.waitForFunction(stamp => window.__octetLast?.generatedAt === stamp, payload.generatedAt);
    const root = scene.locator('#octet');
    const [selector, count] = { bracket: ['.oc-set', 11], list: ['.oc-row', 8], grid: ['.oc-pool', 2] }[view.format];
    await root.locator('.fmt-' + view.format + ' ' + selector).nth(count - 1).waitFor();
    await scene.evaluate(() => document.fonts.ready);
    const box = await root.boundingBox();
    if (!box || box.x + box.width > 1920 || box.y + box.height > 1080) throw new Error('Scene exceeds the canvas');
    await root.screenshot({ path: join(DOCS, 'octet-' + view.format + '.png'), scale: 'css' });
  }
  await scene.close();

  await send('setUrl', eventUrl, s => s.url === eventUrl);
  await send('start', undefined, s => s.polling && s.resolvedPhase === sample.phaseName && !s.lastError);
  const cpage = await browser.newPage({ viewport: { width: 660, height: 920 } });
  await cpage.goto(local + '/octet-shared/control.html' + query);
  await cpage.waitForFunction(() =>
    document.querySelector('#connection.online')?.textContent.includes('Octet test') &&
    document.querySelector('#status .pill')?.textContent === 'POLLING' &&
    document.getElementById('autosched').checked &&
    document.getElementById('preview').textContent.includes('Sunday Invitational') &&
    !document.getElementById('err').textContent, null, { timeout: 8000 });
  await cpage.locator('#autosched').waitFor();
  await cpage.locator('body').screenshot({ path: join(DOCS, 'octet-control.png') });
  await cpage.close();
  assertAlive();
}

async function launch() {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try { return await chromium.launch({ channel, headless: true }); } catch {}
  }
  throw new Error('Install Edge, Chrome or Playwright Chromium to make screenshots.');
}

const api = await provider(reply);
try {
  const browser = await launch();
  try {
    await session(context => capture(browser, context), { api });
  } finally { await browser.close(); }
} finally { await api.close(); }
console.log('Output folder', DOCS);
