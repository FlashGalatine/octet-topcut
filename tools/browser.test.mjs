import { topEight } from './top-eight.mjs';

// A page-local WebSocket stand-in allows even invalid/default port tests without
// risking a connection to another app. The rest of verify-render uses real sockets.
function installFake({ override, name }) {
  if (override !== undefined) window.__SB_WS_URL = override;
  window.peerName = name;
  window.sockets = [];
  window.sent = [];
  window.WebSocket = class {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      window.sockets.push(this);
      queueMicrotask(() => {
        this.onopen?.();
        this.emit({ request: 'Hello', info: { name: window.peerName } });
      });
    }
    emit(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
    send(raw) {
      const m = JSON.parse(raw);
      window.sent.push(m);
      const mode = window.nextReply;
      if (m.request === 'DoAction') window.nextReply = '';
      queueMicrotask(() => {
        const id = m.id;
        if (mode === 'missing') this.emit({ id, status: 'error', error: 'Action not found' });
        else if (mode === 'refused') this.emit({ id, status: 'error', error: 'Disabled' });
        else if (mode !== 'timeout') this.emit({ id, status: 'ok', args: {
          queueName: mode === 'default' ? 'Default' : 'Local', runningActionId: id,
        } });
      });
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.onclose?.();
    }
  };
  window.inject = data => window.sockets.at(-1).emit({ event: { source: 'General', type: 'Custom' }, data });
  window.statusReply = status => window.inject({ type: 'octet:command', command: '__status',
    value: JSON.stringify({ type: 'octet:status', ...status }) });
}

export async function verifyControls({ browser, overlay, control, check }) {
  for (const [kind, url] of [['scene', overlay], ['dock', control]]) {
    const root = url.split('?')[0];
    const results = [];
    for (const [query, override, port] of [
      ['', undefined, '8080'], ['?sbport=1', undefined, '1'], ['?sbport=65535', undefined, '65535'],
      ['?sbport=4567', undefined, '4567'], ['?sbport=0'], ['?sbport='], ['?sbport=-1'],
      ['?sbport=8e3'], ['?sbport=65536'], ['?sbport=12.5'], ['?sbport=123&sbport=234'],
      ['', 'ws://example.invalid:4500/'], ['', 'ws://127.0.0.1:4500/path'], ['?sbport=4200', 'ws://127.0.0.1:4500/'],
      ['', 'ws://127.0.0.1:4500/', '4500'],
    ]) {
      const p = await browser.newPage();
      await p.addInitScript(installFake, { name: 'Alpha', override });
      await p.goto(root + query);
      const urls = await p.evaluate(() => window.sockets.map(socket => socket.url));
      if (port ? urls.length !== 1 || urls[0] !== 'ws://127.0.0.1:' + port + '/' : urls.length) {
        results.push(query || override || 'missing');
      }
      await p.close();
    }
    check(kind + ' uses only a single valid local endpoint across all port cases', results.length === 0, results.join(', '));
    const profile = await browser.newPage();
    await profile.addInitScript(installFake, { name: 'Bravo' });
    await profile.goto(url + '&instance=Alpha');
    check(kind + ' sends nothing to a different profile', await profile.evaluate(() => window.sent.length === 0));
    await profile.close();
  }

  // Fast-forward the browser's own timers. Republishing a score cannot
  // reset the carousel before the last page becomes visible.
  const rotate = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await rotate.addInitScript(installFake, { name: 'Alpha' });
  await rotate.clock.install();
  await rotate.goto(overlay);
  const long = poolUpdate(17, 9);
  await rotate.evaluate(model => window.inject(model), long);
  await rotate.clock.fastForward(10100);
  await rotate.evaluate(model => window.inject(model), long);
  const number = () => rotate.evaluate(() => document.querySelector('.oc-page-count')?.textContent);
  check('changing scores retain the current page', await number() === 'Page 2 / 5');
  await rotate.clock.fastForward(10100);
  check('page rotation continues after a refresh', await number() === 'Page 3 / 5');
  await rotate.evaluate(model => window.inject(model), topEight());
  await rotate.clock.fastForward(10100);
  check('leaving the grid stops the carousel', !await number() && await rotate.locator('.oc-set').count() === 10);
  await rotate.close();

  const delay = await browser.newPage();
  await delay.addInitScript(installFake, { name: 'Alpha' });
  await delay.clock.install();
  await delay.goto(control);
  await delay.clock.fastForward(4050);
  const silent = () => delay.evaluate(() => document.body.classList.contains('no-sidecar'));
  check('queued probe without an echo points to the action', !await silent() && /queued/i.test(await delay.textContent('#err')));
  const echo = () => delay.evaluate(() => window.inject({ type: 'octet:command', command: 'status' }));
  await echo();
  await delay.clock.fastForward(4050);
  check('one missed response does not signal a silent helper', !await silent());
  await echo();
  await delay.clock.fastForward(4050);
  check('two relayed probes without status identify a silent helper', await silent());
  await delay.evaluate(() => window.statusReply({ polling: false }));
  check('a fresh status clears stale probe warnings', !await silent() && !/queued/i.test(await delay.textContent('#err')));
  await delay.evaluate(() => { window.nextReply = 'timeout'; document.querySelector('#start').click(); });
  await delay.clock.fastForward(2400);
  check('missing action receipt times out visibly', /no receipt/i.test(await delay.textContent('#err')));
  await delay.close();
  const dock = await browser.newPage({ viewport: { width: 400, height: 920 } });
  await dock.addInitScript(installFake, { name: 'Alpha' });
  await dock.goto(control + '&instance=Alpha');
  const result = await dock.evaluate(async valid => {
    const $ = id => document.getElementById(id);
    const text = id => $(id)?.textContent || '';
    const flush = () => new Promise(r => setTimeout(r, 20));
    const answers = {};
    let seq = 0;
    const base = { url: 'first', showFlags: true, auto: { enabled: false }, configuredPhase: 'Chosen',
      resolvedPhase: 'Round 2', phaseWarning: 'Phase mismatch', format: 'grid', intervalMs: 45000 };
    const receive = (changes, n = ++seq) => window.statusReply({ ...base, ...changes,
      statusAt: new Date(1800000000000 + n * 1000).toISOString() });
    const edit = value => {
      $('url').value = value;
      $('url').dispatchEvent(new Event('input', { bubbles: true }));
      $('url').blur();
    };
    receive({});
    answers['phase selection, resolved name and fallback are distinct'] =
      $('phase').value === 'Chosen' && text('status').includes('Round 2') && text('err').includes('Phase mismatch');
    edit('draft');
    receive({});
    answers['blur and heartbeat preserve the visible draft'] = $('url').value === 'draft' && /unsaved/i.test(text('urlState'));
    $('setUrl').click();
    await flush();
    edit('next choice');
    receive({ url: 'draft' });
    answers['late confirmation never consumes a newer edit'] = $('url').value === 'next choice' && /unsaved/i.test(text('urlState'));
    $('setUrl').click();
    await flush();
    receive({ url: 'next choice' });
    receive({ url: 'draft' }, 2);
    answers['acknowledged value survives older status'] = $('url').value === 'next choice' && !/unsaved|pending/i.test(text('urlState'));
    edit('abandoned');
    $('url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    answers['Escape returns to the confirmed value'] = $('url').value === 'next choice';
    $('flags').focus();
    receive({ url: null, showFlags: false, configuredPhase: null });
    $('setUrl').click();
    await flush();
    answers['clears, focused flags and blank phase reconcile'] = !$('url').value && !$('flags').checked &&
      !$('phase').value && window.sent.at(-1)?.args?.value === '';
    answers['reapplying an unchanged URL creates no unsaved edit'] = !text('urlState');
    edit('second');
    $('setUrl').click();
    $('phase').value = 'Pools';
    $('phase').dispatchEvent(new Event('input'));
    $('setPhase').click();
    await flush();
    window.inject({ type: 'octet:error', message: 'Octet Push failed' });
    answers['a Push failure does not reject either submitted setting'] =
      /Push failed/i.test(text('err')) && /pending/i.test(text('urlState')) && /pending/i.test(text('phaseState'));
    receive({ url: 'second', configuredPhase: 'Pools' });
    window.inject(valid);
    answers['fresh settings and a valid replay recover the Push failure'] =
      !text('urlState') && !text('phaseState') && !/Push failed/i.test(text('err'));
    receive({ url: null, configuredPhase: null, showFlags: false });
    $('setUrl').click();
    answers['a clear after recovery cannot resend the earlier tournament'] =
      !$('url').value && !$('phase').value && window.sent.at(-1)?.args?.value === '';
    edit('pending');
    $('setUrl').click();
    edit('new draft');
    window.inject({ type: 'octet:error', message: 'Octet Push failed' });
    receive({ url: 'pending' });
    receive({ url: null, configuredPhase: null, showFlags: false, continuingAt: '2030-01-05T01:00:00Z' });
    answers['later edits survive recovery and a clear'] = $('url').value === 'new draft' && /unsaved/i.test(text('urlState'));
    answers['the dock explains a pending continuation even for a one-shot'] = /continu/i.test(text('status'));
    $('url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    answers['Escape restores the latest clear after interruption'] = !$('url').value && !text('urlState');
    window.inject(valid);
    window.nextReply = 'missing';
    $('flags').click();
    await flush();
    answers['missing action rolls the flags switch back'] = !$('flags').checked && /not found|missing/i.test(text('err'));
    window.nextReply = 'refused';
    $('start').click();
    await flush();
    answers['refused command appears in the dock'] = /refus|reject/i.test(text('err'));
    window.nextReply = 'default';
    $('stop').click();
    await flush();
    answers['Default queue receipt is flagged'] = /Default/.test(text('queue'));
    window.inject({ type: 'octet:error', message: 'Execution failed' });
    answers['queued action error is visible'] = /execution failed/i.test(text('err'));
    answers['dock fits a narrow view'] = document.documentElement.scrollWidth <= innerWidth;
    edit('fresh');
    $('setUrl').click();
    $('phase').value = 'Finals';
    $('phase').dispatchEvent(new Event('input'));
    $('setPhase').click();
    await flush();
    window.sockets.at(-1).close();
    const before = window.sent.length;
    $('start').click();
    answers['offline click is explained without sending'] = /offline|disconnect/i.test(text('err') + text('connection')) &&
      window.sent.length === before && !document.body.classList.contains('no-sidecar');
    return answers;
  }, topEight());
  for (const [label, ok] of Object.entries(result)) check(label, ok);
  await dock.waitForFunction(() => window.sockets.length > 1, null, { timeout: 6500 });
  await dock.evaluate(() => window.statusReply({ url: 'fresh', configuredPhase: 'Finals', showFlags: false }));
  check('reconnecting dock resubscribes and requests replay', await dock.evaluate(() =>
    window.sent.filter(m => m.request === 'Subscribe').length === 2 &&
    window.sent.filter(m => m.action?.name === 'Octet Push').length === 2 && document.querySelector('#url').value === 'fresh'));
  check('a reconnect can confirm pending URL and phase changes before a later clear', await dock.evaluate(() => {
    const $ = id => document.getElementById(id);
    if ($('urlState').textContent || $('phaseState').textContent || $('phase').value !== 'Finals') return false;
    window.statusReply({ url: null, configuredPhase: null });
    $('setUrl').click();
    return !$('url').value && !$('phase').value && window.sent.at(-1)?.args?.value === '';
  }));
  await dock.close();
}

export function poolUpdate(count, size, showFlags = true) {
  const cut = topEight();
  let index = 0;
  return {
    ...cut, sets: [], format: 'grid', showFlags, phaseName: 'Round Robin',
    groups: Array.from({ length: count }, (_, i) => ({
      label: 'Group ' + (i + 1),
      standings: Array.from({ length: size }, (_, j) => ({
        placement: j + 1, name: 'Long Sponsor Name | Tag' + (++index),
        flag: cut.standings[j % 8].flag, wins: size - 1 - j, losses: j,
      })),
    })),
  };
}

export async function verifyLayouts({ page, dock, push, check }) {
  const selectedAt = '2030-01-03T01:00:00Z';
  const data = { ...topEight(), selectedAt, generatedAt: selectedAt };
  await push(data);
  await page.waitForFunction(t => window.__octetLast?.selectedAt === t, selectedAt);
  const original = await page.locator('#octet').innerHTML();
  await push({ type: 'octet:error', message: 'Execution failed' });
  await page.waitForTimeout(120);
  check('action failure keeps the entire scene', await page.locator('#octet').innerHTML() === original);
  check('dock sees the action failure', (await dock.locator('#err').textContent()).includes('Execution failed'));
  await push({ ...data, tournament: { name: 'Broken' }, sets: [null], generatedAt: '2030-01-03T04:00:00Z' });
  await page.waitForTimeout(120);
  check('null set leaves the title, stage and replay unchanged', await page.locator('#octet').innerHTML() === original &&
    (await page.evaluate(() => window.__octetLast.tournament.name)) === data.tournament.name);
  check('dock warns about an invalid result', /invalid/i.test(await dock.locator('#err').textContent()));
  const broken = { ...data.sets[0], round: 0 };
  const unusedReset = { roundText: 'Grand Final Reset', round: 0, state: 'upcoming' };
  for (const [label, sets] of [['missing round', [broken]], ['mixed rounds', [data.sets[0], broken]],
    ['unused reset only', [unusedReset]]]) {
    await push({ ...data, tournament: { name: 'Broken', state: 'completed' }, sets, generatedAt: '2030-01-03T05:00:00Z' });
    await page.waitForTimeout(100);
    check(label + ' cannot replace the picture or preview', await page.locator('#octet').innerHTML() === original &&
      !(await dock.locator('#preview').textContent()).includes('Broken'));
  }
  await push({ ...data, tournament: { name: 'Recovered' }, generatedAt: '2030-01-03T02:00:00Z' });
  await page.waitForTimeout(120);
  check('bad future timestamp cannot suppress recovery', await page.locator('#tourney').textContent() === 'Recovered' &&
    (await dock.locator('#preview').textContent()).includes('Recovered'));

  for (const showFlags of [true, false]) {
    for (const [count, size] of [[2, 4], [4, 8], [8, 8], [12, 4], [1, 32], [17, 9]]) {
      const model = poolUpdate(count, size, showFlags);
      const result = await page.evaluate(async detail => {
        window.dispatchEvent(new CustomEvent('octet:update', { detail }));
        await document.fonts.ready;
        const parts = [...document.querySelectorAll('.oc-grid-page')];
        const pages = parts.length ? parts : [document.querySelector('#stage')];
        const seen = new Set();
        let fits = true;
        const box = el => el.getBoundingClientRect();
        const visible = el => {
          const b = box(el);
          return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight &&
            b.width > 0 && b.height > 0 && el.scrollWidth <= el.clientWidth + 1;
        };
        const hint = document.querySelector('.oc-page-count');
        const numbered = pages.length === 1 || (hint?.textContent.includes(String(pages.length)) && visible(hint));
        for (const p of pages) {
          for (const other of pages) other.hidden = other !== p;
          const rows = [...p.querySelectorAll('.oc-row')];
          for (const row of rows) {
            const tag = row.querySelector('.oc-tag');
            if (!tag || !visible(tag) || !visible(row) || !visible(row.querySelector('.oc-record'))) fits = false;
            if (!!row.querySelector('.oc-flag').textContent !== detail.showFlags) fits = false;
            seen.add(tag?.textContent);
          }
          const cards = [...p.querySelectorAll('.oc-pool')].map(box);
          if (cards.some((b, i) => b.bottom > innerHeight || b.right > innerWidth ||
            cards.slice(i + 1).some(r => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom))) {
            fits = false;
          }
        }
        for (const p of pages) p.hidden = p !== pages[0];
        return { fits, count: seen.size, numbered, pages: pages.length };
      }, model);
      check(count + ' × ' + size + ' rows accounted for, flags ' + showFlags,
        result.fits && result.count === count * size && result.numbered && (count < 17 || result.pages > 1),
        JSON.stringify(result));
    }
  }
  // A qualifying phase can finish before the winners/losers finals, leaving
  // four matches in both bands. Every retained match must fit on a page.
  for (const depth of [4, 9]) {
    const model = topEight();
    const sample = model.sets[0];
    model.sets = [2, 3, -4, -5, -6].flatMap(round =>
      Array.from({ length: Math.abs(round) === 2 || round === -4 ? depth : 2 }, (_, i) => ({
        ...sample, id: round + ':' + i, round, roundText: (round > 0 ? 'Winners' : 'Losers') + ' Round ' + Math.abs(round),
        p1: { ...sample.p1, name: 'Seed ' + round + '-' + i },
      })));
    const result = await page.evaluate(async detail => {
      window.dispatchEvent(new CustomEvent('octet:update', { detail }));
      await document.fonts.ready;
      const pages = [...document.querySelectorAll('.oc-bracket')];
      const seen = new Set();
      let fits = true;
      const single = pages.filter(p => !p.hidden).length === 1;
      for (const part of pages) {
        for (const page of pages) page.hidden = part !== page;
        for (const el of [part, ...part.querySelectorAll('.oc-set,.oc-score,.oc-tag'), document.querySelector('.oc-page-count')].filter(Boolean)) {
          const b = el.getBoundingClientRect();
          if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight || b.top < 0 || !b.width || !b.height) fits = false;
        }
        for (const el of part.querySelectorAll('.oc-set')) seen.add(el.querySelector('.oc-tag').textContent);
      }
      return { count: seen.size, fits, single, pages: pages.length };
    }, model);
    check('qualifier bands with ' + depth + ' matches per column fit and rotate without losing a match',
      result.fits && result.single && result.count === model.sets.length && result.pages === Math.ceil(depth / 4),
      JSON.stringify(result));
  }
  const tied = topEight({ reset: true });
  const reset = tied.sets.pop();
  reset.round = tied.sets.at(-1).round;
  tied.sets.unshift(reset);
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('octet:update', { detail })), tied);
  check('final precedes a reset returned first with the same round number',
    (await page.locator('.oc-grandfinal .oc-col-sets').evaluate(el =>
      [...el.children].map(item => item.classList.contains('oc-set') ? 'set' : item.textContent).join('/'))) === 'set/Reset/set');

  const small = topEight({ reset: true });
  small.sets = small.sets.filter(s => s.round >= 2 || s.round <= -3);
  small.sets[0].p1.name = 'Team | MorningGlory';
  small.sets[0].p2.name = 'MidnightAstronauts';
  const legible = await page.evaluate(detail => {
    const draw = () => window.dispatchEvent(new CustomEvent('octet:update', { detail }));
    draw();
    const fits = [...document.querySelectorAll('.oc-tag,.oc-set')].every(el =>
      el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth);
    document.documentElement.style.setProperty('--octet-set-w', '315px');
    const custom = document.querySelector('.oc-set').getBoundingClientRect().width === 315;
    document.documentElement.style.removeProperty('--octet-set-w');
    return custom && fits;
  }, small);
  check('shorter brackets have room for long player tags and respect explicit widths', legible);

  for (const format of ['bracket', 'grid', 'list']) {
    for (const showFlags of [true, false]) {
      const model = format === 'grid' ? poolUpdate(2, 4, showFlags) : { ...topEight({ showFlags }), format };
      const result = await page.evaluate(detail => {
        window.dispatchEvent(new CustomEvent('octet:update', { detail }));
        const flags = [...document.querySelectorAll('.oc-flag')];
        return flags.length && flags.every(f => detail.showFlags
          ? /^[a-z]{2}$/.test(f.dataset.country) : !f.hasAttribute('data-country') && !f.textContent);
      }, model);
      check(format + ' local flag hooks, enabled ' + showFlags, result);
    }
  }
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('octet:update', { detail })), poolUpdate(17, 9));
  const next = await page.evaluate(async () => {
    const pages = document.querySelectorAll('.oc-grid-page');
    if (!pages.length) return false;
    return pages[0].hidden === false && pages[1]?.hidden === true;
  });
  check('paged grids expose a single visible page', next);
}

export async function verifySession({ browser, overlay, control, check }) {
  const { session } = await import('./session.mjs');
  const fixture = 'stub:platforms/fixtures/stub-result.json';
  await session(async ({ settings }) => {
    const dock = await browser.newPage({ viewport: { width: 360, height: 900 } });
    const viewer = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const profile = '&instance=Octet%20test';
    try {
      await viewer.goto(overlay + profile);
      await dock.goto(control + profile);
      const wait = condition => dock.waitForFunction(condition, null, { timeout: 5000 });
      await wait(() => document.querySelector('.pill'));
      await dock.fill('#url', fixture);
      await dock.click('#setUrl');
      await wait(() => !document.querySelector('#urlState').textContent);
      await dock.click('#pollNow');
      await viewer.locator('.oc-set').first().waitFor({ timeout: 4500 });
      check('real helper and mock bot deliver a stopped manual poll', (await dock.locator('.pill').textContent()) === 'STOPPED');
      await dock.fill('#phase', 'Early cut');
      await dock.press('#phase', 'Enter');
      await wait(() => !document.querySelector('#phaseState').textContent);
      await dock.click('#flags');
      await viewer.waitForFunction(() => document.querySelector('.oc-flag')?.textContent === '', null, { timeout: 5000 });
      await dock.click('#autosched');
      await dock.selectOption('#format', 'list');
      await viewer.locator('.fmt-list .oc-row').first().waitFor({ timeout: 5000 });
      await dock.reload();
      await wait(() => document.querySelector('.pill'));
      const saved = await settings();
      check('dock reload restores the URL, configured phase, format and switches', await dock.inputValue('#url') === fixture &&
        await dock.inputValue('#phase') === 'Early cut' && await dock.inputValue('#format') === 'list' &&
        !await dock.isChecked('#flags') && !await dock.isChecked('#autosched') && !saved.autoSchedule && !saved.showFlags);
      await dock.fill('#url', 'invalid');
      await dock.click('#setUrl');
      await wait(() => document.querySelector('#err').textContent.includes('Enter a start.gg tournament or event URL'));
      check('rejected URL stays editable', await dock.inputValue('#url') === 'invalid' &&
        (await dock.locator('#urlState').textContent()).includes('Unsaved'));
      await dock.press('#url', 'Escape');
      check('Escape restores the last server selection', await dock.inputValue('#url') === fixture);
      await dock.fill('#url', '');
      await dock.press('#url', 'Enter');
      await viewer.locator('.oc-empty').waitFor({ timeout: 5000 });
      await wait(() => !document.querySelector('#urlState').textContent);
      check('confirmed clear empties both pages', !(await viewer.textContent('#tourney')) && !(await dock.inputValue('#url')));
    } finally {
      await dock.close();
      await viewer.close();
    }
  }, { env: { OCTET_ALLOW_STUB: '1' } });
}
