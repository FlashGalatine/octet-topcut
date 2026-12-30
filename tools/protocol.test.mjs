// Keep the published wire examples usable with the helper and the mock bus.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { session } from './session.mjs';
import { isStatus, statusOf } from './test-kit.mjs';

const guide = await readFile(new URL('../docs/PROTOCOL.md', import.meta.url), 'utf8');
const examples = [...guide.matchAll(/^```jsonc?\r?\n([\s\S]*?)^```/gm)].map(m => JSON.parse(m[1]));
const update = examples.find(x => x.type === 'octet:update');
const command = examples.find(x => x.type === 'octet:command' && x.command !== '__status');
const status = examples.find(x => x.type === 'octet:status');
const envelope = examples.find(isStatus);
assert.equal(statusOf(envelope)?.type, status.type);
assert.equal(statusOf(envelope)?.polling, status.polling);
assert.ok(examples.some(x => x.type === 'octet:error' && x.message));
const model = examples.find(x => x.tournamentName);
assert.ok(model.groups[0].standings.length && model.startAt);
assert.equal(command.command, 'setFlags');

await session(async ({ wire, initial }) => {
  assert.deepEqual(Object.keys(status).sort(), Object.keys(initial).sort());
  assert.deepEqual(Object.keys(status.auto).sort(), Object.keys(initial.auto).sort());
  const before = wire.mark();
  wire.action('Octet Push', { octetPayload: JSON.stringify(update) });
  assert.deepEqual(await wire.next(before, x => x.type === update.type), update);
  const at = wire.command(command.command, command.value);
  assert.deepEqual(await wire.next(at, x => x.command === command.command), command);
  await wire.status(at, s => s.showFlags === false);
  const replay = wire.mark();
  wire.action('Octet Push');
  assert.deepEqual(await wire.next(replay, x => x.type === update.type), update);
});
console.log('PASS protocol examples, command relay, status fields and saved replay');
