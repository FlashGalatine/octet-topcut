// Compile the real sources first. Execute temporary copies against an isolated
// stand-in. Intercept Process.Start so tests cannot launch the installed helper.
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';

if (process.platform !== 'win32') throw new Error('verify:cs requires Windows and .NET Framework 4.x');
const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const dir = await mkdtemp(join(tmpdir(), 'octet-compile-'));
const run = (file, args, extra = {}) => execFileSync(file, args, {
  encoding: 'utf8', windowsHide: true, timeout: 20000,
  env: { SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, PATH: dirname(process.execPath), ...extra },
});
function compile(source, output, harness = null) {
  run(csc, ['/nologo', '/r:System.dll', '/target:' + (harness ? 'exe' : 'library'),
    '/out:' + output, source, join('tools', 'cs', 'Fake.cs'), ...(harness ? [join('tools', 'cs', harness + '.cs')] : [])]);
}

async function verifyLauncher(source, path) {
  assert.match(source, /const string BUNDLE = @?"";/, 'bundle must be explicitly configured');
  assert.equal(source.match(/Process\.Start\(/g)?.length, 1);
  const probe = source.replace('Process.Start(psi);', 'CPH.Launch(psi);');
  assert.doesNotMatch(probe, /Process\.Start\(/);
  const bundle = join(dir, 'private bundle');
  const app = join(dir, 'launcher.exe');
  const check = (reason, env) => run(app, [reason, bundle, process.execPath], env);
  await writeFile(path, probe);
  compile(path, app, 'sidecar-start');
  check('BUNDLE');
  await writeFile(path, probe.replace(/const string BUNDLE = @?"";/, 'const string BUNDLE = @"' + bundle + '";'));
  compile(path, app, 'sidecar-start');
  check('folder');
  await mkdir(bundle);
  check('octet-sidecar.mjs');
  for (const module of ['octet-sidecar.mjs', 'octet-state.mjs', 'octet-delivery.mjs']) {
    await writeFile(join(bundle, module), '');
  }
  check('octet-profile.json');
  await writeFile(join(bundle, 'octet-profile.json'), '{}');
  check('npm ci');
  const ws = join(bundle, 'node_modules', 'ws');
  await mkdir(ws, { recursive: true });
  check('npm ci');
  for (const name of ['package.json', 'index.js', 'wrapper.mjs']) await writeFile(join(ws, name), '');
  check('node.exe', { PATH: dir });
  check('OCTET_CONFIG', { OCTET_CONFIG: join(dir, 'other', 'config.json') });
  check('ok');
  console.log('PASS launcher preflight, missing dependency, guard settings and hidden shell launch options');
}

try {
  for (const action of ['command', 'push', 'sidecar-start']) {
    if (process.argv[2] && process.argv[2] !== action) continue;
    const original = await readFile('actions/octet-' + action + '.cs', 'utf8');
    const source = original.replace(/public class CPHInline\s*\{/, '$& public Fake CPH = new Fake();');
    const path = join(dir, action + '.cs');
    await writeFile(path, source);
    compile(path, join(dir, action + '.dll'));
    console.log('Compiled ' + action);
    if (action === 'sidecar-start') {
      await verifyLauncher(source, path);
      continue;
    }
    const output = join(dir, action + '.exe');
    compile(path, output, action);
    const lines = run(output, []).trim().split(/\r?\n/);
    if (action === 'command') {
      assert.equal(lines.length, 43);
      for (const line of lines) assert.equal(JSON.parse(line).type, 'octet:command');
      console.log('PASS 36 allowed chat/raw cases, 34 refusals, 7 trusted commands, logs and errors');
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
