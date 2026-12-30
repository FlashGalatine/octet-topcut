import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStartggTopCut as normalize, startgg } from '../platforms/startgg.js';
import { requestBudget } from '../platforms/startgg-pages.js';
import { entry, match, model, pool, page, slug } from './provider-data.mjs';
import { provider } from './provider.mjs';
import { session } from './session.mjs';

test('only known active sets can appear live and a valid zero differs from no score', () => {
  const cases = [
    [1, 'upcoming'], ['CREATED', 'upcoming'], ['READY', 'upcoming'], ['CALLED', 'upcoming'],
    [4, 'upcoming'], [6, 'upcoming'], [7, 'upcoming'], [2, 'in_progress'], ['ACTIVE', 'in_progress'],
    ['IN_PROGRESS', 'in_progress'], ['COMPLETED', 'completed'], ['3', 'completed'], ['other', 'upcoming'],
  ];
  for (const [raw, expected] of cases) {
    const item = match('a', { state: raw });
    const [out] = normalize({ event: model(), sets: [item] }).sets;
    assert.equal(out.state, expected, raw);
    assert.equal(out.p1.score, expected === 'upcoming' ? null : 0);
    assert.equal(out.winner, expected === 'completed' ? 2 : 0);
  }
});

test('negative and malformed scores never become points, winner follows the matching ID only', () => {
  for (const raw of [-1, '-1', -2, ' ', null, false, [], 'bad', 0.5]) {
    const item = match(1, { winnerId: '1' });
    item.slots[1].standing.stats.score.value = raw;
    const [out] = normalize({ event: model(), sets: [item] }).sets;
    assert.equal(out.p2.score, null, JSON.stringify(raw));
    assert.equal(out.p1.score, 0);
    assert.equal(out.winner, 1);
  }
  const item = match(2, { winnerId: 'seed-x' });
  item.slots[1].entrant.id = 'seed-x';
  assert.equal(normalize({ sets: [item] }).sets[0].winner, 2);
  assert.equal(normalize({ sets: [match(3, { winnerId: 'unknown' })] }).sets[0].winner, 0);
});

test('invalid ranks never enter either table, ties survive and only completed matches count', () => {
  const nodes = [null, '', '  ', 0, -2, true, 1.5, 'NaN', 3, '3'].map((value, i) => entry(i + 1, value));
  const a = normalize({ event: model({ standings: { nodes } }), groups: [pool(1, { standings: page(nodes) })] });
  for (const rows of [a.standings, a.groups[0].standings]) assert.deepEqual(rows.map(r => r.placement), [3, 3]);
  const sets = [match(1), match(2, { state: 'completed' }), match(3, { state: 'CALLED' }), match(4, { winnerId: 77 })];
  const b = normalize({ groups: [pool(2, { sets: page(sets) })] });
  assert.deepEqual(b.groups[0].standings.map(r => [r.wins, r.losses]), [[2, 0], [0, 2]]);
});

test('the request budget blocks a burst and expires only the oldest start', () => {
  const next = requestBudget(2);
  next(50);
  next(100);
  assert.throws(() => next(60049), err => err.retryAt === 60050);
  next(60050);
  assert.throws(() => next(60051), err => err.retryAt === 60100);
});

let respond;
const api = await provider(request => respond(request));
process.env.OCTET_TEST_PROVIDER = api.endpoint;
await import('./local-fetch.cjs');
test.after(() => api.close());
const event = changes => ({ data: { event: model(changes) } });
const sets = data => ({ data: { event: { id: 11, sets: data } } });
const groups = data => ({ data: { phase: { id: 1, phaseGroups: data } } });
const phase = (reply, changes) => request => request.operationName === 'OctetEventPhases'
  ? event(changes) : reply(request);

// Use a process per transport. Each process exercises the same real request budget.
{
  const keyed = process.argv.includes('--official');
  const label = keyed ? 'official' : 'anonymous';
  const key = keyed ? 'synthetic' : null;
  const fetch = (extra = {}) => startgg.fetchTopCut('test/cup', { startggApiKey: key, ...extra }, slug);

  test(label + ' reads all pages in provider order, deduplicates IDs and retains the deciding set', async () => {
    respond = phase(({ variables: { page: p } }) => sets(page([match(p), match(p + 1)], p, 2, 3)));
    assert.deepEqual((await fetch()).sets.map(s => s.id), ['1', '2', '3']);
    respond = phase(({ variables: { page: p, perPage } }) => {
      const n = 300;
      const count = Math.min(perPage, n - (p - 1) * perPage);
      const rows = Array.from({ length: count }, (_, i) => match((p - 1) * perPage + i + 1));
      if (p === Math.ceil(n / perPage)) rows.at(-1).fullRoundText = 'Grand Final Reset';
      return sets(page(rows, p, Math.ceil(n / perPage), n));
    });
    const result = await fetch();
    assert.equal(result.sets.length, 300);
    assert.equal(result.sets.at(-1).roundText, 'Grand Final Reset');
  });

  test(label + ' rejects missing, inconsistent, excessive or malformed pages', async () => {
    for (const reply of [
      () => sets(null),
      () => sets({ nodes: [match(1)] }),
      () => sets(page([null])),
      () => sets(page([match(null)])),
      () => sets(page([match(1)], 1, 1, 2)),
      () => sets(page([match(1)], 2, 1, 1)),
      () => sets(page([match(1)], 1, 99999, 99999)),
      ({ variables: v }) => sets(v.page === 1 ? page([match(1)], 1, 2, 2) : null),
      ({ variables: v }) => sets(page([match(v.page)], v.page, 2, v.page + 1)),
    ]) {
      respond = phase(reply);
      await assert.rejects(fetch(), /incomplete|invalid|limit/i);
    }
  });

  test(label + ' distinguishes an empty pool list from a refusal or a missing connection', async () => {
    const grid = () => fetch({ phaseName: 'Pools' });
    for (const reply of [() => ({ status: 429 }), () => ({ errors: [{ message: 'synthetic' }] }),
      () => groups(null), () => groups(page([pool(1, { sets: null })])),
      () => groups(page([pool(1, { standings: null })]))]) {
      respond = phase(reply);
      await assert.rejects(grid(), /rate limit|GraphQL|incomplete|invalid/i);
    }
    respond = phase(() => groups(page([])));
    const empty = await grid();
    assert.equal(empty.groups.length, 0);
    assert.equal(empty.standings.length, 2);
  });

  test(label + ' traverses pool, standing and match continuations exactly once', async () => {
    const at = api.calls.length;
    respond = phase(({ operationName: name, variables: v }) => {
      if (name === 'OctetPhaseGroups') {
        const data = v.page === 1 ? pool(1, {
          standings: page([entry(2, 1)], 1, 2, 2), sets: page([match(1)], 1, 2, 2),
        }) : pool(2);
        return groups(page([data], v.page, 2, 2));
      }
      if (v.id !== 1 || v.page !== 2) throw new Error('Wrong continuation');
      const more = name === 'OctetGroupSets' ? { sets: page([match(2)], 2, 2, 2) }
        : { standings: page([entry(1, 2)], 2, 2, 2) };
      return { data: { phaseGroup: { id: 1, ...more } } };
    });
    const out = await fetch({ phaseName: 'pools' });
    assert.deepEqual(out.groups.map(g => g.label), ['Pool 1', 'Pool 2']);
    assert.deepEqual(out.groups[0].standings.map(r => [r.wins, r.losses]), [[2, 0], [0, 2]]);
    assert.equal(api.calls.length - at, 5);
  });

  test(label + ' exposes the fallback selection and handles an event with no phases', async () => {
    respond = phase(() => sets(page([match(1)])));
    const missing = await fetch({ phaseName: 'Other' });
    assert.equal(missing.phaseName, 'Cut');
    assert.match(missing.phaseWarning, /not found/i);
    respond = () => event({ phases: [] });
    const noPhase = await fetch({ phaseName: 'Other' });
    assert.equal(noPhase.phaseName, null);
    assert.equal(noPhase.format, 'list');
    assert.ok(noPhase.phaseWarning);
  });

  test(label + ' refuses incomplete event data and invalid final rankings', async () => {
    for (const changes of [{ phases: null }, { standings: null }, { standings: { nodes: [entry(1, ' ')] } },
      { phases: [null] }, { standings: { nodes: [null] } }]) {
      respond = phase(() => sets(page([match(1)])), { state: 3, ...changes });
      await assert.rejects(fetch(), /incomplete|invalid/i);
    }
  });

  test(label + ' rejects corrupt scores or an empty completed bracket before publishing', async () => {
    const bad = match(1);
    bad.slots[0].standing.stats.score.value = ' ';
    for (const rows of [[bad], []]) {
      respond = phase(() => sets(page(rows)), { state: 'COMPLETED' });
      await assert.rejects(fetch(), /incomplete|invalid/i);
    }
  });

  test(label + ' refuses an incomplete pool continuation and a mismatched parent', async () => {
    for (const phaseGroup of [null, { id: 2, standings: page([entry(2)], 2, 2, 2) }]) {
      respond = phase(({ operationName }) => operationName === 'OctetPhaseGroups'
        ? groups(page([pool(1, { standings: page([entry(1)], 1, 2, 2) })]))
        : { data: { phaseGroup } });
      await assert.rejects(fetch({ phaseName: 'Pools' }), /incomplete/i);
    }
  });

  test(label + ' sidecar keeps good data and polling through a broken final page, then completes', async () => {
    let broken = false;
    let completed = false;
    const server = await provider(request => phase(({ variables: v }) => {
      if (v.page === 2 && broken) return sets(null);
      return sets(page([match(v.page)], v.page, 2, 2));
    }, { state: completed ? 3 : 2 })(request));
    try {
      await session(async ({ send, wire }) => {
        const live = await send('start', undefined, s => s.lastPollAt);
        assert.equal(live.resolvedPhase, 'Cut');
        assert.equal(live.configuredPhase, 'Other');
        assert.ok(live.phaseWarning);
        const at = wire.mark();
        broken = completed = true;
        const failed = await send('pollNow', undefined, s => s.lastPollAt > live.lastPollAt);
        assert.match(failed.lastError, /incomplete/i);
        assert.equal(failed.polling, true);
        assert.equal(failed.auto.eventState, 'in_progress');
        assert.equal(wire.events.slice(at).filter(d => d.type === 'octet:update').length, 0);
        broken = false;
        await send('stop');
        const final = await send('start', undefined, s => !!s.auto.stopped);
        assert.equal(final.polling, false);
        assert.equal(final.lastError, '');
        assert.equal(wire.events.slice(at).filter(d => d.type === 'octet:update').length, 1);
      }, { api: server, config: { tournamentUrl: slug, startggApiKey: key, phaseName: 'Other' } });
    } finally { await server.close(); }
  });
}
