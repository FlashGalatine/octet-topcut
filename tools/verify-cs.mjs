// Execute the pasted sources against a deliberately small in-memory CPH stand-in.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';

if (process.platform !== 'win32') throw new Error('verify:cs requires Windows and .NET Framework 4.x');
const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const dir = await mkdtemp(join(tmpdir(), 'octet-compile-'));
const run = (file, args) => execFileSync(file, args, { encoding: 'utf8', windowsHide: true });
try {
  for (const action of ['command', 'push', 'sidecar-start']) {
    const source = await readFile('actions/octet-' + action + '.cs', 'utf8');
    const path = join(dir, action + '.cs');
    const launch = action === 'sidecar-start';
    const output = join(dir, action + (launch ? '.dll' : '.exe'));
    await writeFile(path, source.replace(/public class CPHInline\s*\{/, '$& public Fake CPH = new Fake();'));
    run(csc, ['/nologo', '/r:System.dll', '/target:' + (launch ? 'library' : 'exe'),
      '/out:' + output, path, join('tools', 'cs', 'Fake.cs'), ...(launch ? [] : [join('tools', 'cs', action + '.cs')])]);
    console.log('Compiled ' + action);
    if (launch) continue; // Never launch a real helper here.
    const lines = run(output, []).trim().split(/\r?\n/);
    if (action === 'command') {
      const pairs = lines.map(line => {
        const message = JSON.parse(line);
        assert.equal(message.type, 'octet:command');
        return [message.command, message.value];
      });
      assert.deepEqual(pairs, [
        ['pollNow', ''], ['pollnow', ''], ['pollnow', ''], ['setFormat', 'list'],
        ['setFlags', 'True'], ['setFlags', 'False'], ['setPhase', 'Top 8'], ['status', ''],
      ]);
      console.log('PASS dock, chat and raw input');
    } else {
      const empty = JSON.parse(lines[0]);
      assert.equal(empty.type, 'octet:update');
      assert.deepEqual(empty.standings, []);
      assert.equal(lines.at(-1), 'PASS');
      console.log('PASS empty, stored, replay, invalid and failed broadcast');
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
