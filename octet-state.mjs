// Private to one Octet installation. Neither file belongs in an HTTP map.
import { readFile, open, rename, unlink } from 'node:fs/promises';
import { appendFileSync, statSync, renameSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';

export const formats = ['auto', 'bracket', 'grid', 'list'];
const defaults = {
  startggApiKey: null,
  tournamentUrl: null,
  pollIntervalMs: 30000,
  format: 'auto',
  phaseName: null,
  showFlags: true,
  autoSchedule: true,
  autoStart: false,
};
const port = n => Number.isInteger(n) && n >= 1 && n <= 65535;

export function localLog(configPath) {
  const path = join(dirname(configPath), 'octet-sidecar.log');
  return message => {
    // Callers use fixed diagnostics. Never write command arguments, raw exceptions or URLs.
    const line = '[' + new Date().toISOString() + '] [octet] ' + message + '\n';
    console.log(line.trimEnd());
    try {
      let size = 0;
      try { size = statSync(path).size; } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (size + Buffer.byteLength(line) > 1024 * 1024) renameSync(path, path + '.1');
      appendFileSync(path, line, { mode: 0o600 });
    } catch { console.error('Octet could not write the local log.'); }
  };
}

export async function readProfile(configPath, env) {
  const path = join(dirname(configPath), 'octet-profile.json');
  const { instanceName, guardPort, sbPort, exitOnMismatch = false, allowEnvKey = true } = JSON.parse(await readFile(path, 'utf8'));
  if (typeof instanceName !== 'string' || !instanceName.trim() || !port(guardPort) || guardPort < 1024 ||
      typeof exitOnMismatch !== 'boolean' || typeof allowEnvKey !== 'boolean' ||
      (sbPort !== undefined && !port(sbPort)) ||
      (env.OCTET_GUARD_PORT !== undefined && env.OCTET_GUARD_PORT !== String(guardPort))) {
    throw new Error('Invalid Octet profile');
  }
  const configured = env.SB_WS_PORT ?? String(sbPort ?? 8080);
  if (!/^\d+$/.test(configured) || !port(Number(configured))) throw new Error('Invalid socket port');
  const target = new URL(env.SB_WS_URL ?? 'ws://127.0.0.1:' + configured + '/');
  const actual = Number(target.port || 80);
  if (target.protocol !== 'ws:' || !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) ||
      target.username || target.password || target.search || target.hash || target.pathname !== '/' ||
      !port(actual) || guardPort === actual || (sbPort !== undefined && actual !== sbPort) ||
      (env.SB_WS_PORT !== undefined && actual !== Number(configured))) throw new Error('Conflicting endpoint');
  return { instanceName, guardPort, endpoint: target.href, exitOnMismatch, allowEnvKey };
}

function parse(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected settings');
  const out = { ...defaults };
  for (const key of ['autoStart', 'autoSchedule', 'showFlags']) {
    if (!(key in data)) continue;
    if (typeof data[key] !== 'boolean') throw new Error('Expected switch');
    out[key] = data[key];
  }
  for (const key of ['startggApiKey', 'tournamentUrl', 'phaseName']) {
    if (data[key] == null) continue;
    if (typeof data[key] !== 'string') throw new Error('Expected string');
    out[key] = data[key].trim() || null;
  }
  if ('pollIntervalMs' in data) {
    if (!Number.isSafeInteger(data.pollIntervalMs)) throw new Error('Expected interval');
    out.pollIntervalMs = Math.min(3600000, Math.max(15000, data.pollIntervalMs));
  }
  if ('format' in data) {
    if (typeof data.format !== 'string' || !formats.includes(data.format.toLowerCase())) throw new Error('Expected format');
    out.format = data.format.toLowerCase();
  }
  return out;
}

export function settingsStore(path, example, log, changed) {
  let locked = false;
  let warning = '';
  let writes = Promise.resolve();

  function problem(message) {
    if (warning === message) return;
    warning = message;
    if (message) log(message);
    changed();
  }

  function recovery(reason) {
    locked = true;
    problem('Config ' + reason + '. Changes are in memory only. Repair the file and restart Octet.');
    return { ...defaults };
  }

  async function load() {
    let raw;
    try {
      raw = await readFile(path, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') return recovery('could not be read');
      try {
        raw = await readFile(example, 'utf8');
        const initial = parse(raw);
        // Never replace a file created by another process during startup.
        const fh = await open(path, 'wx', 0o600);
        try { await fh.writeFile(raw); } finally { await fh.close(); }
        log('Created initial settings');
        return initial;
      } catch { return recovery('could not be created'); }
    }
    try { return parse(raw); } catch { return recovery('is invalid'); }
  }

  function save(value) {
    if (locked) return writes;
    const text = JSON.stringify(value, null, 2) + '\n';
    writes = writes.then(async () => {
      const tmp = path + '.' + randomUUID() + '.tmp';
      let created = false;
      try {
        const fh = await open(tmp, 'wx', 0o600);
        created = true;
        try {
          await fh.writeFile(text);
          await fh.sync();
        } finally { await fh.close(); }
        await rename(tmp, path);
        problem('');
      } catch {
        if (created) await unlink(tmp).catch(() => {});
        problem('Config could not be saved. Check folder permissions and retry the change.');
      }
    });
    return writes;
  }

  return { load, save, drain: () => writes, get error() { return warning; } };
}
