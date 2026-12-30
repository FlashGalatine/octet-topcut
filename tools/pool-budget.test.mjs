import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startgg } from '../platforms/startgg.js';
import { entry, model, page, phases, pool, slug } from './provider-data.mjs';
import { provider } from './provider.mjs';
import { session } from './session.mjs';

// All pairs play once. Each pool needs three match pages besides the first.
const pools = Array.from({ length: 24 }, (_, i) => {
  const rows = Array.from({ length: 16 }, (_, j) => entry(i * 16 + j + 1, j + 1));
  const matches = [];
  for (let x = 0; x < rows.length; x++) for (let y = x + 1; y < rows.length; y++) {
    matches.push({ id: matches.length + 1, state: 3, winnerId: rows[x].entrant.id,
      slots: [x, y].map(k => ({ entrant: { id: rows[k].entrant.id } })) });
  }
  const sets = n => page(matches.slice(32 * (n - 1), 32 * n), n, 4, 120);
  return { first: pool(i + 1, { standings: page(rows), sets: sets(1) }), sets };
});

function reply({ operationName, variables: { page: p, id } }, changes = {}, count = 24) {
  if (operationName === 'OctetEventPhases') return { data: {
    event: model({ state: 3, phases: [phases[0]], ...changes }),
  } };
  if (operationName === 'OctetPhaseGroups') return { data: { phase: {
    id: 1, phaseGroups: page(pools.slice(3 * (p - 1), Math.min(3 * p, count)).map(v => v.first),
      p, Math.ceil(count / 3), count),
  } } };
  assert.equal(operationName, 'OctetGroupSets');
  return { data: { phaseGroup: { id, sets: pools[id - 1].sets(p) } } };
}

function complete({ groups }, count = 24) {
  assert.equal(groups.length, count);
  for (const group of groups) {
    assert.equal(group.standings.length, 16);
    group.standings.forEach((r, i) => assert.deepEqual([r.wins, r.losses], [15 - i, i]));
  }
}

const accelerated = ['--require', './tools/budget-clock.cjs'];
const updates = wire => wire.events.filter(m => m.type === 'octet:update' && m.groups?.length);
for (const [label, startggApiKey, command] of [
  ['anonymous', null, 'start'], ['official', 'synthetic', 'pollNow'],
]) {
  test(label + ' finishes across request windows without publishing or stopping early', async () => {
    const api = await provider(req => reply(req));
    try {
      await session(async ({ wire, send }) => {
        const waiting = await send(command, undefined, s => s.continuingAt || s.lastPollAt);
        assert.equal(api.calls.length, 72);
        assert.ok(Date.parse(waiting.continuingAt) > Date.now() + 45000);
        assert.equal(waiting.polling, command === 'start');
        assert.equal(waiting.auto.stopped, null);
        assert.equal(waiting.lastPollAt, null);
        assert.equal(updates(wire).length, 0);
        const end = await wire.status(0, s => s.lastPollAt && !s.continuingAt, 75000);
        assert.equal(end.lastError, '');
        assert.equal(end.polling, false);
        assert.equal(end.auto.stopped, command === 'start' ? 'completed' : null);
        await wire.next(0, m => m.type === 'octet:update' && m.groups?.length);
        assert.equal(updates(wire).length, 1);
        complete(updates(wire)[0]);
        assert.equal(api.calls.filter(r => r.operationName === 'OctetGroupSets').length, 72);
        assert.equal(api.calls[72].operationName, 'OctetEventPhases');
      }, { api, execArgv: accelerated, config: { tournamentUrl: slug, startggApiKey } });
    } finally { await api.close(); }
  });
}

test('Stop discards partial pages and cancels the scheduled continuation', async () => {
  const api = await provider(req => reply(req));
  try {
    await session(async ({ wire, send }) => {
      await send('start', undefined, s => s.continuingAt || s.lastPollAt);
      const stop = await send('stop', undefined, s => !s.polling);
      assert.equal(stop.continuingAt, null);
      await delay(950);
      assert.equal(api.calls.length, 72);
      assert.equal(updates(wire).length, 0);
    }, { api, execArgv: accelerated, config: { tournamentUrl: slug } });
  } finally { await api.close(); }
});

test('a selection change during the wait starts over even for the same resolved phase', async () => {
  const api = await provider(req => reply(req));
  try {
    await session(async ({ wire, send }) => {
      await send('start', undefined, s => s.continuingAt || s.lastPollAt);
      const at = wire.command('setPhase', 'Pools');
      const end = await wire.status(at, s => s.auto.stopped === 'completed', 8000);
      assert.equal(end.lastError, '');
      assert.equal(api.calls.filter(r => r.operationName === 'OctetGroupSets' &&
        r.variables.id === 1 && r.variables.page === 2).length, 2);
      await wire.next(at, m => m.type === 'octet:update' && m.groups?.length);
      assert.equal(updates(wire).length, 1);
      complete(updates(wire)[0]);
    }, { api, execArgv: accelerated, config: { tournamentUrl: slug } });
  } finally { await api.close(); }
});

test('a provider cooldown on resumption still delays the next poll', async () => {
  const api = await provider((req, n) => n === 73
    ? { status: 429, headers: { 'retry-after': '600' } } : reply(req));
  try {
    await session(async ({ wire, send }) => {
      const start = await send('start', undefined, s => s.continuingAt || s.lastPollAt);
      const failed = await wire.status(0, s => s.lastPollAt && !s.continuingAt);
      assert.match(failed.lastError, /rate limit/i);
      assert.equal(failed.polling, true);
      assert.ok(Date.parse(failed.nextPollAt) >= Date.parse(start.continuingAt) + 600000);
      assert.equal(api.calls.length, 73);
      assert.equal(updates(wire).length, 0);
    }, { api, execArgv: accelerated, config: { tournamentUrl: slug } });
  } finally { await api.close(); }
});

// Exercise the adapter directly with a controlled clock and no external requests.
test('a short draw fits one window, changed identities restart and slow pages make progress', async t => {
  const now = Date.now;
  const original = globalThis.fetch;
  t.after(() => { Date.now = now; globalThis.fetch = original; });
  let time = now(), calls = 0, count = 21, event = {}, latency = 0, reseeded = false;
  Date.now = () => time;
  globalThis.fetch = async (_, { body }) => {
    calls++;
    time += latency;
    const result = reply(JSON.parse(body)[0], event, count);
    const groups = result.data.phase?.phaseGroups;
    if (reseeded && groups?.pageInfo.page === 1) {
      groups.nodes[0] = { ...groups.nodes[0], id: 500 };
    }
    return new Response(JSON.stringify([result]));
  };
  const cursor = {};
  const load = () => startgg.fetchTopCut('test/cup', { startggProgress: cursor }, slug);
  complete(await load(), 21);
  assert.equal(calls, 71);
  count = 24;
  for (event of [{}, { id: 101 }, { id: 101, state: 2 }]) {
    time += 61000;
    calls = 0;
    await assert.rejects(load(), e => e.resumeAt === time + 60000);
    assert.equal(calls, 72);
  }
  time += 61000;
  complete(await load());
  time += 61000;
  await assert.rejects(load(), e => e.resumeAt === time + 60000);
  time += 61000;
  reseeded = true;
  await assert.rejects(load(), /incomplete changed pool data/);
  reseeded = false;
  time += 61000;
  latency = 4000;
  count = 3;
  let attempts = 0;
  for (;;) {
    assert.ok(++attempts <= 6, 'no progress across deadlines');
    try { complete(await load(), 3); break; }
    catch (err) {
      assert.ok(err.resumeAt > time);
      time = err.resumeAt;
    }
  }
  assert.ok(attempts > 1);
});
