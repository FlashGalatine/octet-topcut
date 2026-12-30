import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { session } from './session.mjs';
import { provider } from './provider.mjs';
import { client, statusOf, startSidecar, stopChild, waitFor } from './test-kit.mjs';

const stub = 'stub:platforms/fixtures/stub-result.json';
const load = () => readFile(stub.slice(5), 'utf8').then(JSON.parse);
const withFixture = (run, extra = {}) => session(run, {
  config: { tournamentUrl: stub }, env: { OCTET_ALLOW_STUB: '1' }, ...extra,
});
const updates = list => list.filter(m => m.type === 'octet:update');

test('cold flags retain the fetched standings, and flags with no selection publish nothing', async () => {
  await withFixture(async ({ wire, send }) => {
    const at = wire.mark();
    await send('setFlags', 'off');
    const update = await wire.next(at, m => m.type === 'octet:update');
    assert.equal(update.standings.length, 8);
    assert.equal(update.showFlags, false);
    await send('setUrl', '');
    const cleared = wire.mark();
    await send('setFlags', 'on');
    assert.equal(updates(wire.events.slice(cleared)).length, 0);
  });
});

test('a new URL clears stored results, identical URL retains them and failures never resurrect them', async () => {
  await withFixture(async ({ dir, wire, send }) => {
    await send('pollNow', undefined, s => !!s.lastPollAt);
    const failed = join(dir, 'unreadable.json');
    await writeFile(failed, 'bad');
    const start = wire.mark();
    await send('setUrl', stub);
    assert.equal(updates(wire.events.slice(start)).length, 0);
    const selected = 'stub:' + failed;
    await send('setUrl', selected);
    const blanks = updates(wire.events.slice(start));
    assert.equal(blanks.length, 1);
    assert.equal(blanks[0].tournament.url, selected);
    assert.deepEqual(blanks[0].standings, []);
    const state = await send('setFlags', 'off', s => !!s.lastError);
    assert.equal(state.polling, false);
    const at = wire.mark();
    wire.action('Octet Push');
    const replay = await wire.next(at, d => d.type === 'octet:update');
    assert.equal(replay.tournament.url, selected);
    assert.deepEqual(replay.sets, []);
  });
});

test('phase and format each fetch once while stopped without changing intent', async () => {
  const api = await provider(() => ({ data: { event: {
    id: 11, name: 'Test', state: 2, standings: { nodes: [] },
    phases: [{ id: 1, name: 'Pools' }, { id: 2, name: 'Finals' }],
  } } }));
  try {
    await session(async ({ send, wire }) => {
      const format = await send('setFormat', 'list', s => !!s.lastPollAt, 3500);
      const phase = await send('setPhase', 'Pools', s => s.lastPollAt > format.lastPollAt, 3500);
      assert.equal(phase.polling, false);
      assert.equal(api.calls.length, 2);
      assert.deepEqual(updates(wire.events).map(m => m.phaseName), ['Finals', 'Pools']);
    }, { config: { tournamentUrl: 'https://www.start.gg/tournament/test/event/cup' }, api });
  } finally { await api.close(); }
});

test('flag-only and round-only changes publish, a duplicate does not', async () => {
  await withFixture(async ({ dir, wire, send }) => {
    const data = await load();
    const file = join(dir, 'meta.json');
    await writeFile(file, JSON.stringify(data));
    await send('setUrl', 'stub:' + file);
    const at = wire.mark();
    let previous;
    for (const apply of [
      () => {}, s => { s.p1.flag = '🇯🇵'; }, s => { s.round += 4; },
      s => { s.roundText = 'New label'; }, () => {},
    ]) {
      apply(data.sets[0]);
      await writeFile(file, JSON.stringify(data));
      const next = await send('pollNow', undefined, s => s.lastPollAt && s.lastPollAt !== previous);
      previous = next.lastPollAt;
    }
    const sent = updates(wire.events.slice(at));
    assert.equal(sent.length, 4);
    assert.equal(sent[1].sets[0].p1.flag, '🇯🇵');
    assert.equal(sent.at(-1).sets[0].roundText, 'New label');
  });
});

test('upcoming wait is capped and one fast command produces one final status', async () => {
  await withFixture(async ({ dir, wire, send }) => {
    const file = join(dir, 'future.json');
    await writeFile(file, JSON.stringify({ ...await load(), state: 'upcoming',
      startAt: new Date(Date.now() + 86400000).toISOString() }));
    await send('setUrl', 'stub:' + file);
    const at = wire.mark();
    const waiting = await send('start', undefined, s => s.auto.waitingUntil);
    await delay(100);
    assert.equal(wire.events.slice(at).filter(statusOf).length, 1);
    const until = Date.parse(waiting.auto.waitingUntil) - Date.now();
    assert.ok(until > 890000 && until <= 900000);
  });
});

for (const mode of ['refuse', 'queued', 'fail', 'drop', 'disconnect']) {
  test('final stopped result recovers after ' + mode + ' and replays to another viewer', async () => {
    await withFixture(async ({ dir, wire, send }) => {
      const file = join(dir, 'final.json');
      await writeFile(file, JSON.stringify({ ...await load(), state: 'completed' }));
      await send('setUrl', 'stub:' + file);
      const at = wire.command('start');
      const final = await wire.next(at, m => m.type === 'octet:update' && m.tournament?.state === 'completed', 6500);
      const state = await wire.status(at, s => s.auto.stopped === 'completed' && !s.lastError);
      assert.equal(state.polling, false);
      if (mode !== 'disconnect') {
        assert.ok(wire.events.slice(at).some(m => statusOf(m)?.deliveryError), mode);
      }
      const peer = await client();
      try {
        peer.action('Octet Push');
        const replay = await peer.next(0, m => m.type === 'octet:update');
        assert.equal(replay.generatedAt, final.generatedAt);
        assert.equal(replay.standings.length, 8);
      } finally { peer.close(); }
    }, { mockEnv: { MOCK_FIRST_RESULT: mode } });
  });
}

// Exercise the retry ceiling and offline replacement without a real bot.
test('a permanent refusal pauses after three retries and reconnect sends only the current selection', async () => {
  const { createDelivery } = await import('../octet-delivery.mjs');
  const attempts = [];
  const outbox = createDelivery((name, args) => {
    attempts.push(JSON.parse(args.octetPayload));
    const id = String(attempts.length);
    queueMicrotask(() => outbox.receipt({ id, status: 'error' }));
    return id;
  }, () => {});
  try {
    outbox.connected();
    outbox.update({ generatedAt: 'one' });
    await delay(3200);
    assert.equal(attempts.length, 4);
    assert.equal(outbox.exhausted, true);
    outbox.disconnected();
    outbox.discard();
    outbox.update({ generatedAt: 'two' });
    outbox.update({ generatedAt: 'three' });
    outbox.connected();
    assert.deepEqual(attempts.map(a => a.generatedAt), ['one', 'one', 'one', 'one', 'three']);
  } finally { outbox.disconnected(); }
});

test('a failed phase refresh reports that the new choice is pending', async () => {
  const api = await provider(() => ({ status: 503 }));
  try {
    await session(async ({ send, settings }) => {
      const s = await send('setPhase', 'Pools', state => !!state.lastError);
      assert.equal(s.selectionPending, true);
      assert.equal((await settings()).phaseName, 'Pools');
      assert.equal(s.polling, false);
    }, { config: { tournamentUrl: 'https://www.start.gg/tournament/test/event/cup' }, api });
  } finally { await api.close(); }
});

test('delivery recognizes an echoed UTC timestamp when the host trims trailing zeroes', async () => {
  const { createDelivery } = await import('../octet-delivery.mjs');
  const sent = [];
  const outbox = createDelivery(name => String(sent.push(name)), () => {});
  try {
    outbox.connected();
    outbox.update({ generatedAt: '2026-06-01T12:00:00.100Z', selectedAt: '2026-06-01T12:00:00.000Z' });
    outbox.receipt({ id: '1', status: 'ok' });
    outbox.status({ polling: false });
    outbox.observe({ type: 'octet:update', generatedAt: '2026-06-01T12:00:00.1Z', selectedAt: '2026-06-01T12:00:00Z' });
    assert.deepEqual(sent, ['Octet Push', 'Octet Command']);
  } finally { outbox.disconnected(); }
});

for (const restart of [false, true]) {
  test('an explicit empty selection retries a refused clear' + (restart ? ' after restart' : ''), async () => {
    await withFixture(async ({ wire, helper, path, send, settings }) => {
      const original = await send('pollNow', undefined, s => !!s.lastPollAt);
      assert.equal(original.url, stub);
      const before = await wire.next(0, d => d.type === 'octet:update' && d.standings.length > 0);
      const failed = await send('setUrl', '', s => !!s.deliveryError?.includes('reconnect'));
      assert.equal(failed.url, null);
      await waitFor(async () => (await settings()).tournamentUrl === null, 'saved clear');
      let replacement;
      const replay = async () => {
        const peer = await client();
        try {
          peer.action('Octet Push');
          return await peer.next(0, d => d.type === 'octet:update');
        } finally { peer.close(); }
      };
      try {
        if (restart) {
          await stopChild(helper);
          const at = wire.mark();
          replacement = startSidecar(path);
          const cold = await wire.status(at);
          assert.equal(cold.url, null);
        }
        assert.deepEqual(await replay(), before);
        const at = wire.mark();
        await send('setUrl', '  ');
        const blank = await wire.next(at, d => d.type === 'octet:update' && d.tournament === null, 1500);
        assert.deepEqual(blank.standings, []);
        assert.deepEqual(await replay(), blank);
        const fresh = await send('status');
        assert.equal(fresh.polling, false);
        assert.equal(fresh.deliveryError, '');
      } finally { await stopChild(replacement); }
    }, { mockEnv: { MOCK_REFUSE_CLEARS: '4' } });
  });
}
