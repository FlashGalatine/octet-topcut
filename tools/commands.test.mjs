import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { listSupportedPlatforms } from '../platforms/index.js';
import { provider } from './provider.mjs';
import { session } from './session.mjs';

const fixture = 'stub:platforms/fixtures/stub-result.json';
const allow = { env: { OCTET_ALLOW_STUB: '1' } };

test('fixture mode is opt-in and a rejected choice preserves the current selection', async () => {
  const url = 'https://www.start.gg/tournament/test/event/cup';
  await session(async ({ send }) => {
    const state = await send('setUrl', fixture);
    assert.equal(state.url, url);
    assert.match(state.lastError, /fixture|stub/i);
  }, { config: { tournamentUrl: url } });
});

test('fixture mode refuses nonlocal and out-of-tree choices before scheduling work', async () => {
  await session(async ({ send }) => {
    for (const invalid of ['stub:../unavailable-test-file.json', 'stub://invalid.example/file.json', 'stub:']) {
      const s = await send('setUrl', invalid);
      assert.equal(s.url, null);
      assert.ok(s.lastError);
      assert.ok(!s.lastError.includes(invalid));
    }
  }, allow);
});

test('malformed local fixture never includes its contents or path in the diagnostic', async () => {
  await session(async ({ dir, send }) => {
    const path = join(dir, 'bad.json');
    await writeFile(path, 'fake041');
    await send('setUrl', 'stub:' + path);
    const s = await send('start', undefined, status => status.lastError);
    assert.ok(s.lastError);
    assert.doesNotMatch(s.lastError, /fake041|bad\.json/);
  }, allow);
});

test('mixed-case dedicated and shared chat commands reach the same handler', async () => {
  await session(async ({ wire, send }) => {
    await send('setUrl', fixture);
    for (const [command, rawInput, want] of [['!octet', 'SeTFlAgS off', false], ['!SeTFlAgS', 'on', true]]) {
      const at = wire.mark();
      wire.action('Octet Command', { commandId: 'test', command, rawInput });
      const status = await wire.status(at, () => true, 2000);
      assert.equal(status.showFlags, want);
    }
    const state = await send('sEtInTeRvAl', '61000');
    assert.equal(state.intervalMs, 61000);
  }, allow);
});

test('bad commands and invalid arguments are visible without changing settings', async () => {
  await session(async ({ send }) => {
    for (const [key, val] of [['unknown', ''], ['setFormat', 'bad'], ['setFlags', 'maybe'],
      ['setInterval', ''], ['setAutoSchedule', 'sometimes'], ['setUrl', 'not a tournament']]) {
      const state = await send(key, val, () => true, 1500);
      assert.ok(state.lastError, key);
      assert.deepEqual([state.url, state.format, state.showFlags, state.intervalMs, state.auto.enabled],
        [null, 'auto', true, 30000, true]);
    }
  });
});

test('clearing an active URL disarms polling and a manual refresh reports no selection', async () => {
  await session(async ({ send }) => {
    await send('setUrl', fixture);
    await send('start', undefined, s => s.polling && s.lastPollAt);
    const cleared = await send('setUrl', ' ');
    assert.deepEqual([cleared.url, cleared.polling, cleared.auto.waitingUntil], [null, false, null]);
    assert.match((await send('pollNow')).lastError, /no tournament URL/i);
    assert.equal((await send('status')).polling, false);
  }, allow);
});

test('placeholder URLs leave a stopped or polling event, its timer and replay intact', async () => {
  const url = 'https://www.start.gg/tournament/test/event/cup';
  const api = await provider(() => ({ data: { event: {
    id: 11, name: 'Current', state: 2, phases: [], standings: { nodes: [] },
  } } }));
  try {
    await session(async ({ wire, send, settings }) => {
      const active = await send('start', undefined, s => s.lastPollAt && s.polling);
      const result = await wire.next(0, d => d.type === 'octet:update' && d.tournament?.name === 'Current');
      for (const running of [true, false]) {
        if (!running) await send('stop', undefined, s => !s.polling);
        for (const invalid of ['https://round.one/tournament/cup', 'https://tourneybot.gg/tourneys/123']) {
          const at = wire.mark();
          const state = await send('setUrl', invalid);
          assert.equal(state.url, url);
          assert.match(state.lastError, /start\.gg/i);
          assert.equal(state.polling, running);
          if (running) assert.equal(state.nextPollAt, active.nextPollAt);
          assert.equal((await settings()).tournamentUrl, url);
          assert.ok(!wire.events.slice(at).some(d => d.type === 'octet:update'));
          const replay = wire.mark();
          wire.action('Octet Push');
          assert.deepEqual(await wire.next(replay, d => d.type === 'octet:update'), result);
        }
      }
      assert.equal(api.calls.length, 1);
    }, { api, config: { tournamentUrl: url, format: 'list' } });
    assert.deepEqual(listSupportedPlatforms().map(p => p.name), ['startgg']);
  } finally { await api.close(); }
});
