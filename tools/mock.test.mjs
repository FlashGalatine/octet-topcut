import { strict as assert } from 'node:assert';
import { HTTP_PORT, client, startMock, stopChild, waitFor } from './test-kit.mjs';

const mock = await startMock();
const a = await client(), b = await client();
try {
  const landing = await (await fetch('http://127.0.0.1:' + HTTP_PORT + '/')).text();
  assert.match(landing, /scene-only/i);
  assert.match(landing, /href="\/mock\/fixture"/);
  assert.doesNotMatch(landing, /npm run sidecar/);
  const receipt = async key => waitFor(() => a.replies.get(key), 'action reply');
  assert.equal((await receipt(a.action('Unknown'))).status, 'error');
  const sent = { type: 'octet:update', format: 'list', standings: [] };
  const reply = await receipt(a.action('Octet Push', { octetPayload: JSON.stringify(sent) }));
  assert.equal(reply.status, 'ok');
  assert.equal(reply.args.queueName, 'Mock Blocking');
  assert.equal(reply.args.actionName, 'Octet Push');
  assert.deepEqual(await b.next(0, d => d.type === 'octet:update'), sent);
  const mark = b.mark();
  a.action('Octet Push');
  assert.deepEqual(await b.next(mark, d => d.type === 'octet:update'), sent);
  a.action('Octet Push', { octetPayload: 'invalid' });
  await b.next(mark, d => d.type === 'octet:error');
  const replay = b.mark();
  a.action('Octet Push');
  assert.deepEqual(await b.next(replay, d => d.type === 'octet:update'), sent);
  for (const [trigger, raw, command, value] of [['!octet', 'setFlags on', 'setFlags', 'on'], ['!stop', '', 'stop', '']]) {
    const from = b.mark();
    a.action('Octet Command', { commandId: 'demo', command: trigger, rawInput: raw });
    assert.deepEqual(await b.next(from, d => d.type === 'octet:command'), { type: 'octet:command', command, value });
  }
  for (const name of ['start', 'stop', 'pollNow', 'status', 'setFormat', 'setFlags']) {
    for (const alias of [name.toLowerCase(), name.toUpperCase()]) {
      for (const args of [{ command: '!octet', commandId: 'test', rawInput: alias + ' on' },
        { command: '!' + alias, commandId: 'test', rawInput: 'on' }, { rawInput: alias + '\ton' }]) {
        const from = b.mark();
        a.action('Octet Command', args);
        assert.deepEqual(await b.next(from, d => d.type === 'octet:command'),
          { type: 'octet:command', command: name, value: 'on' });
      }
    }
  }
  const before = b.mark();
  for (const name of ['setUrl', 'SETPHASE', 'setinterval', 'setAutoSchedule', '__status', '__fake', 'unknown']) {
    for (const args of [{ command: '!OCTET', commandId: 'test', rawInput: name + ' test' },
      { command: '!' + name, commandId: 'test', rawInput: 'test' }, { rawInput: name + ' test' },
      { command: '!' + name, rawInput: 'test' }]) {
      const response = await receipt(a.action('Octet Command', args));
      assert.equal(response.status, 'ok');
    }
  }
  a.command('setUrl', 'trusted');
  await b.next(before, d => d.command === 'setUrl' && d.value === 'trusted');
  assert.deepEqual(b.events.slice(before), [{ type: 'octet:command', command: 'setUrl', value: 'trusted' }]);
  console.log('PASS shared, dedicated and raw command allowlist and refused broadcasts');
  console.log('PASS queue receipts, unknown action, replay to all, invalid push, both chat paths');
} finally {
  a.close(); b.close(); await stopChild(mock);
}

const overlap = await startMock({ MOCK_ARG_BLEED: '1', MOCK_FAIL_ACTION: 'Octet Push' });
const c = await client();
try {
  c.command('setFlags', 'on');
  c.command('setFlags', 'off');
  await waitFor(() => c.events.length >= 2, 'overlapping runs');
  assert.deepEqual(c.events.slice(0, 2).map(d => d.value), ['off', 'off']);
  const id = c.action('Octet Push');
  await c.next(2, d => d.type === 'octet:error');
  assert.equal(c.replies.get(id)?.args.queueName, 'Default');
  console.log('PASS optional overlap and action failure');
} finally {
  c.close(); await stopChild(overlap);
}
