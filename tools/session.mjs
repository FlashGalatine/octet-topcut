import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, GUARD_PORT, startMock, startSidecar, stopChild, client } from './test-kit.mjs';

// A fresh, isolated copy of settings and one owned bot per scenario.
export async function session(fn, { config = {}, profile = {}, env = {}, mockEnv = {}, api, execArgv = [] } = {}) {
  const dir = await mkdtemp(join(ROOT, '.octet-test-'));
  const path = join(dir, 'config.json');
  let mock, wire, helper;
  try {
    await writeFile(join(dir, 'octet-profile.json'), JSON.stringify({ ...profile, instanceName: 'Octet test', guardPort: GUARD_PORT }));
    await writeFile(path, typeof config === 'string' ? config : JSON.stringify(config));
    mock = await startMock(mockEnv);
    wire = await client();
    const at = wire.mark();
    const args = [...execArgv];
    if (api) args.push('--require', './tools/local-fetch.cjs');
    helper = startSidecar(path, { ...env, ...(api ? { OCTET_TEST_PROVIDER: api.endpoint } : {}) }, args);
    const initial = await wire.status(at);
    await fn({
      dir, path, wire, initial, helper,
      send: (name, value, predicate, ms) => wire.status(wire.command(name, value), predicate, ms),
      settings: async () => JSON.parse(await readFile(path, 'utf8')),
    });
  } finally {
    wire?.close();
    await stopChild(helper);
    await stopChild(mock);
    await rm(dir, { recursive: true, force: true });
  }
}
