import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { startgg } from '../platforms/startgg.js';
import { page } from './provider-data.mjs';
import { provider } from './provider.mjs';

const fixture = async name => JSON.parse(await readFile('platforms/fixtures/startgg-' + name + '.json'));
const event = await fixture('phases');
const sets = await fixture('bracket-sets');
const roundRobin = await fixture('roundrobin');
let mode = 'bracket';
const api = await provider(({ operationName, variables }) => {
  if (mode === 'refused') return { status: 400, errors: [{ message: 'do not echo this' }] };
  if (mode === 'error') return { status: 429, headers: { 'retry-after': '2' } };
  if (operationName === 'OctetEventPhases') {
    return { wait: 15, data: { event: mode === 'grid' ? roundRobin.event : event } };
  }
  if (operationName === 'OctetPhaseGroups') return { data: { phase: { id: roundRobin.event.phases[0].id, phaseGroups: page(roundRobin.groups.map((g, i) => ({
    ...g, id: i + 1, standings: page(g.standings.nodes),
    sets: page(g.sets.nodes.map((set, j) => ({ ...set, id: j + 1 }))),
  }))) } } };
  if (operationName !== 'OctetPhaseSets') throw new Error(operationName);
  const nodes = variables.page === 1 ? sets.slice(0, 5) : sets.slice(5);
  return { data: { event: { id: event.id, sets: { nodes, pageInfo: { total: 9, totalPages: 2 } } } } };
});
try {
  process.env.OCTET_TEST_PROVIDER = api.endpoint;
  await import('./local-fetch.cjs');
  for (const startggApiKey of [null, 'synthetic']) {
    const load = () => startgg.fetchTopCut('test/cup', { startggApiKey }, 'https://www.start.gg/tournament/test/event/cup');
    api.agents.clear();
    mode = 'bracket';
    const at = api.calls.length;
    const result = await load();
    assert.equal(api.calls[at].variables.slug, 'tournament/test/event/cup');
    assert.deepEqual(api.calls.slice(at + 1).map(r => r.variables.page), [1, 2]);
    assert.equal(result.sets.length, 9);
    mode = 'grid';
    const grid = await load();
    assert.equal(grid.groups.length, 2);
    assert.equal(grid.groups[0].standings[0].wins, 3);
    mode = 'error';
    await assert.rejects(load, /rate limit|429/i);
    mode = 'refused';
    await assert.rejects(load, startggApiKey
      ? /^Error: start\.gg API 400$/
      : /^Error: start\.gg website endpoint refused the query \(HTTP 400\)\./);
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
    assert.deepEqual([...api.agents], ['Octet/' + pkg.version]);
  }
  console.log('PASS loopback provider, both transports, slug, pages, groups, rate limit and route-specific errors');
} finally {
  await api.close();
}
