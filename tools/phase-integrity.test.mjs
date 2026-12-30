import test from 'node:test';
import assert from 'node:assert/strict';
import { startgg } from '../platforms/startgg.js';
import { match, model, pool, page, slug } from './provider-data.mjs';
import { provider } from './provider.mjs';
import { session } from './session.mjs';

let respond;
const api = await provider(request => respond(request));
test.after(() => api.close());
process.env.OCTET_TEST_PROVIDER = api.endpoint;
await import('./local-fetch.cjs');

const event = (changes = {}) => ({ data: { event: model({ state: 3, ...changes }) } });
const sets = (id, rows, p = 1, pages = 1, total = rows.length) =>
  ({ data: { event: { id, sets: page(rows, p, pages, total) } } });

for (const startggApiKey of [null, 'synthetic']) {
  const label = startggApiKey ? 'official' : 'anonymous';
  const load = (format = 'bracket') => startgg.fetchTopCut('test/cup', { startggApiKey, format }, slug);

  test(label + ' rejects unplaceable matches while retaining labeled finals and pool records', async () => {
    for (const round of [null, undefined, 0, 1.5, 'bad']) {
      respond = r => r.operationName === 'OctetEventPhases' ? event()
        : sets(11, [match(1), match(2, { round })]);
      await assert.rejects(load(), /incomplete.*round/i);
    }
    respond = r => r.operationName === 'OctetEventPhases' ? event()
      : sets('11', [match(1, { round: -1 }), match(2, { round: null, fullRoundText: 'Grand Final Reset' })]);
    assert.equal((await load()).sets.length, 2);
    respond = r => r.operationName === 'OctetEventPhases' ? event()
      : sets(11, [match(1, { state: 1, fullRoundText: 'Grand Final Reset', winnerId: null, slots: [] })]);
    await assert.rejects(load(), /incomplete.*bracket/i);
    respond = r => r.operationName === 'OctetEventPhases' ? event()
      : { data: { phase: { id: '2', phaseGroups: page([pool(1, {
        sets: page([match(1, { round: undefined, fullRoundText: undefined })]),
      })]) } } };
    assert.equal((await load('grid')).groups[0].standings[0].wins, 1);
  });

  test(label + ' validates the selected event and all requested parent IDs', async () => {
    for (const parent of [null, 999]) {
      for (const badPage of [1, 2]) {
        respond = ({ operationName, variables: v }) => operationName === 'OctetEventPhases' ? event()
          : sets(v.page === badPage ? parent : 11, [match(v.page)], v.page, 2, 2);
        await assert.rejects(load(), /incomplete.*event/i);
      }
      respond = r => r.operationName === 'OctetEventPhases' ? event()
        : { data: { phase: { id: parent, phaseGroups: page([]) } } };
      await assert.rejects(load('grid'), /incomplete.*phase/i);
    }
    respond = r => r.operationName === 'OctetEventPhases' ? event({ id: null }) : sets(null, [match(1)]);
    await assert.rejects(load(), /incomplete.*event/i);
  });

  test(label + ' malformed finals keep the last good replay until a complete automatic stop', async () => {
    let mode = 'live';
    respond = ({ operationName, variables: v }) => {
      if (operationName === 'OctetEventPhases') return event({ state: mode === 'live' ? 2 : 3 });
      if (mode === 'wrong event') return sets(v.page === 1 ? 11 : 999, [match(v.page)], v.page, 2, 2);
      return sets(11, [match(1, { round: mode === 'no round' ? null : 1 })]);
    };
    await session(async ({ wire, send }) => {
      let last = await send('start', undefined, s => s.lastPollAt);
      const original = await wire.next(0, d => d.type === 'octet:update');
      for (mode of ['no round', 'wrong event']) {
        const at = wire.mark();
        last = await send('start', undefined, s => s.lastPollAt > last.lastPollAt);
        assert.equal(last.polling, true);
        assert.equal(last.auto.eventState, 'in_progress');
        assert.match(last.lastError, /incomplete/i);
        assert.ok(!wire.events.slice(at).some(m => m.type === 'octet:update'));
        wire.action('Octet Push');
        assert.deepEqual(await wire.next(at, d => d.type === 'octet:update'), original);
      }
      mode = 'complete';
      const final = await send('start', undefined, s => !!s.auto.stopped);
      assert.equal(final.polling, false);
      assert.equal(final.lastError, '');
    }, { api, config: { tournamentUrl: slug, startggApiKey } });
  });
}
