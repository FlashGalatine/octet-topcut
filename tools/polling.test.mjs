import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { session } from './session.mjs';
import { provider } from './provider.mjs';
import { waitFor } from './test-kit.mjs';

const url = event => 'https://www.start.gg/tournament/test/event/' + event;
const reply = (name, state = 2) => ({ data: { event: {
  name, state, phases: [], standings: { nodes: [] },
} } });
const results = events => events.filter(d => d.type === 'octet:update' && d.tournament?.name);
const polls = async (respond, exercise, options = {}) => {
  const api = await provider(respond);
  try {
    await session(ctx => exercise({ ...ctx, calls: api.calls }), {
      api, config: { tournamentUrl: url('a'), ...options.config }, execArgv: options.execArgv,
    });
  } finally { await api.close(); }
};

for (const failed of [false, true]) {
  test('replacement event survives a late ' + (failed ? 'failure' : 'completion'), async () => {
    await polls(req => req.variables.slug.endsWith('/a')
      ? { wait: 450, ...(failed ? { status: 503 } : reply('Earlier', 3)) }
      : reply('Current'), async ({ wire, calls }) => {
      wire.command('start');
      await waitFor(() => calls.length === 1, 'first event');
      const at = wire.command('setUrl', url('b'));
      const state = await wire.status(at, s => s.lastPollAt && s.url === url('b'), 4500);
      assert.equal(state.polling, true);
      assert.equal(state.lastError, '');
      assert.equal(state.auto.stopped, null);
      assert.deepEqual(results(wire.events.slice(at)).map(m => [m.tournament.name, m.tournament.url]), [['Current', url('b')]]);
      assert.deepEqual(calls.map(c => c.variables.slug), ['tournament/test/event/a', 'tournament/test/event/b']);
    });
  });
}

test('Stop discards an in-flight result, then a new Start works', async () => {
  await polls(() => ({ ...reply('Live'), wait: 350 }), async ({ wire, calls, send }) => {
    wire.command('start');
    await waitFor(() => calls.length === 1, 'in-flight request');
    await send('stop');
    const at = wire.mark();
    await delay(550);
    assert.equal(results(wire.events.slice(at)).length, 0);
    await send('start', undefined, s => !!s.lastPollAt && s.polling);
    assert.equal(calls.length, 2);
  });
});

test('Poll now from stopped fetches once and never sets autoStart', async () => {
  await polls(() => reply('Refresh'), async ({ send, settings, calls }) => {
    const s = await send('pollNow', undefined, s => s.lastPollAt);
    assert.equal(s.polling, false);
    assert.equal((await settings()).autoStart, false);
    assert.equal(calls.length, 1);
  }, { config: { autoStart: false } });
});

test('a burst during a slow poll coalesces and the last phase and format win', async () => {
  await polls((req, n) => ({ ...reply('Cut ' + n), wait: n === 1 ? 300 : 10 }),
    async ({ wire, calls }) => {
      wire.command('start');
      await waitFor(() => calls.length === 1, 'initial request');
      const at = wire.mark();
      for (let i = 0; i < 10; i++) wire.command('setFormat', i % 2 ? 'list' : 'auto');
      wire.command('setPhase', 'Second');
      const end = await wire.status(at, s => s.lastPollAt && s.phaseName === 'Second', 4200);
      assert.equal(end.format, 'list');
      await delay(200);
      assert.deepEqual(results(wire.events.slice(at)).map(d => d.tournament.name), ['Cut 2']);
      assert.equal(calls.length, 2);
    });
});

test('Poll now arriving mid-fetch is replayed once without disturbing a scheduled wait', async () => {
  const startAt = Math.floor(Date.now() / 1000) + 60;
  await polls(() => {
    const model = reply('Upcoming', 1);
    model.data.event.startAt = startAt;
    return { ...model, wait: 200 };
  }, async ({ wire, calls }) => {
    wire.command('start');
    await waitFor(() => calls.length === 1, 'slow event');
    const at = wire.command('pollNow');
    wire.command('pollNow');
    const first = await wire.status(at, s => s.auto.waitingUntil);
    const fresh = await wire.status(at, s => s.lastPollAt > first.lastPollAt, 4000);
    assert.equal(fresh.polling, true);
    assert.equal(fresh.auto.waitingUntil, first.auto.waitingUntil);
    assert.equal(calls.length, 2);
  });
});

for (const [interval, retry, minimum] of [[3600000, '4', 3600000], [15000, '90', 90000]]) {
  test('rate limits respect at least ' + minimum + ' ms', async () => {
    await polls(() => ({ status: 429, headers: { 'retry-after': retry } }), async ({ send }) => {
      const at = Date.now();
      const s = await send('start', undefined, s => s.lastError);
      assert.ok(Date.parse(s.nextPollAt) >= at + minimum);
      assert.equal(s.polling, true);
    }, { config: { pollIntervalMs: interval } });
  });
}

const fast = ['--require', './tools/short-deadlines.cjs'];
for (const keyed of [true, false]) {
  test('bounded body read on ' + (keyed ? 'official' : 'anonymous') + ' transport, queued work survives', async () => {
    await polls((request, i) => ({ ...reply('Body'), bodyWait: i === 1 ? 1300 : 0 }), async ({ calls, wire }) => {
      const at = wire.command('start');
      await waitFor(() => calls.length === 1, 'slow body');
      wire.command('pollNow');
      const failure = await wire.status(at, s => !!s.lastPollAt);
      assert.match(failure.lastError, /timed out/i);
      const success = await wire.status(at, s => s.lastPollAt > failure.lastPollAt && !s.lastError, 4200);
      assert.equal(success.polling, true);
      assert.equal(calls.length, 2);
    }, { config: { startggApiKey: keyed ? 'fake' : null }, execArgv: fast });
  });
}

test('whole-poll deadline covers sequential pages even if each response is timely', async () => {
  await polls(({ operationName, variables }) => {
    if (operationName === 'OctetEventPhases') {
      const r = reply('Long');
      r.data.event.phases = [{ id: 1, name: 'Top 8', bracketType: 'DOUBLE_ELIMINATION' }];
      return { ...r, wait: 370 };
    }
    return { wait: 370, data: { event: { sets: {
      nodes: [{ id: variables.page, round: 1, state: 1, slots: [] }], pageInfo: { total: 4, totalPages: 4 },
    } } } };
  }, async ({ send, wire }) => {
    const s = await send('start', undefined, s => s.lastPollAt);
    assert.match(s.lastError, /poll timed out/i);
    assert.equal(results(wire.events).length, 0);
  }, { execArgv: fast });
});
