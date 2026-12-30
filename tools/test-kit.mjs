// Loopback-only integration helpers. No credential or connection settings inherited.
import { fork } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const HTTP_PORT = 7479, WS_PORT = 8086, GUARD_PORT = 7499;
const children = new Set();
const host = '127.0.0.1';
const live = child => child.exitCode === null && child.signalCode === null;
function terminate() {
  for (const child of children) if (live(child)) child.kill();
}
process.once('exit', terminate);
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => process.exit(code));
}

export async function preflight() {
  for (const port of [HTTP_PORT, WS_PORT, GUARD_PORT]) {
    const server = createServer();
    try {
      server.listen({ port, host, exclusive: true });
      await once(server, 'listening');
    } catch (error) {
      throw new Error('Test port ' + port + ' unavailable (' + error.code + '). Close the older test process.');
    } finally {
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
  }
}

export function childProcess(file, env, execArgv = []) {
  const clean = {};
  for (const key of ['SystemRoot', 'PATH', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    if (process.env[key]) clean[key] = process.env[key];
  }
  const child = fork(file, [], { cwd: ROOT, env: { ...clean, ...env }, execArgv,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  children.add(child);
  child.label = file;
  return child;
}

export async function stopChild(child) {
  if (!child) return;
  children.delete(child);
  if (!live(child)) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}

export function assertAlive() {
  for (const child of children) {
    if (!live(child)) throw new Error(child.label + ' exited unexpectedly (' + (child.exitCode ?? child.signalCode) + ')');
  }
}

export async function waitFor(read, message, timeout = 6000) {
  const end = Date.now() + timeout;
  do {
    assertAlive();
    const value = await read();
    if (value) return value;
    await delay(20);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + message);
}

export async function startMock(env = {}) {
  await preflight();
  const child = childProcess('mock-sb-server.mjs', {
    SB_HTTP_PORT: String(HTTP_PORT), SB_WS_PORT: String(WS_PORT), ...env,
  });
  let ready = false;
  child.on('message', m => { if (m.ready === child.pid) ready = true; });
  try {
    await waitFor(() => ready, 'owned mock listeners');
    return child;
  } catch (err) {
    await stopChild(child);
    throw err;
  }
}

export function startSidecar(config, env = {}, execArgv = []) {
  return childProcess('octet-sidecar.mjs', {
    SB_WS_URL: 'ws://' + host + ':' + WS_PORT + '/', OCTET_GUARD_PORT: String(GUARD_PORT),
    OCTET_CONFIG: config, ...env,
  }, execArgv);
}

export const isStatus = d => d?.type === 'octet:command' && d.command === '__status';
export function statusOf(d) {
  if (!isStatus(d)) return null;
  try { return JSON.parse(d.value); } catch { return null; }
}

export async function client(port = WS_PORT) {
  const ws = new WebSocket('ws://' + host + ':' + port + '/');
  const events = [], replies = new Map();
  let id = 0;
  ws.on('message', raw => {
    const m = JSON.parse(raw.toString());
    if (m.event?.source === 'General' && m.event.type === 'Custom') {
      events.push(typeof m.data === 'string' ? JSON.parse(m.data) : m.data);
    } else if (m.id) replies.set(m.id, m);
  });
  await once(ws, 'open');
  ws.send(JSON.stringify({ request: 'Subscribe', id: 'sub', events: { general: ['Custom'] } }));
  await waitFor(() => replies.get('sub')?.status === 'ok', 'subscription');
  return {
    events, replies,
    mark() { return events.length; },
    action(name, args = {}) {
      const key = String(++id);
      ws.send(JSON.stringify({ request: 'DoAction', id: key, action: { name }, args }));
      return key;
    },
    command(command, value) {
      const at = this.mark();
      this.action('Octet Command', { command, value });
      return at;
    },
    next(at, predicate, ms) {
      return waitFor(() => events.slice(at).find(predicate), 'new event after #' + at, ms);
    },
    async status(at, predicate = () => true, ms) {
      return statusOf(await this.next(at, d => isStatus(d) && predicate(statusOf(d)), ms));
    },
    close() { ws.terminate(); },
  };
}
