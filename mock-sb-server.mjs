// Throwaway mock of Streamer.bot — lets the whole scene run with NO Streamer.bot
// install, for local styling and the verify suites. It faithfully mimics the two
// SB surfaces Octet depends on:
//
//   • HTTP Server on :7474 — SB Path->Folder file serving. Maps:
//       /octet-overlay/*      -> overlay/       (octet.html + css + js + formats/)
//       /octet-shared/*       -> octet-shared/  (panel-core.js + control.html)
//       /mock/push  (POST)    -> body = a full octet:update payload; stored and
//                                broadcast (what the sidecar's DoAction becomes)
//       /mock/fixture         -> loads platforms/fixtures/sample-update.json,
//                                stores + broadcasts it (quick styling data)
//       /mock/stats           -> { pushCount, commandCount, clients } for verify
//       /                     -> a landing index for quick manual testing
//   • WebSocket Server on :8080 — speaks SB's envelope. On `Subscribe` it acks
//     (enforcing the lowercase `general` key exactly like real SB); on
//     `DoAction "Octet Push"` WITH an octetPayload arg it persists + broadcasts
//     (the C# action's sidecar path); WITHOUT one it replays the persisted
//     payload to every subscriber (the sync-on-connect path). `DoAction "Octet
//     Command"` re-broadcasts { type:'octet:command', command, value } to every
//     subscribed client (the C# relay the sidecar + control page ride).
//
// This is a REFERENCE/TEST harness. The real thing uses Streamer.bot itself (see
// README.md) with the same wire shapes.

import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OVERLAY_DIR = resolve(__dirname, 'overlay');
const SHARED_DIR = resolve(__dirname, 'octet-shared');
const SAMPLE_FIXTURE = resolve(__dirname, 'platforms', 'fixtures', 'sample-update.json');

const HTTP_PORT = Number(process.env.SB_HTTP_PORT) || 7474; // SB HTTP Server default
const WS_PORT = Number(process.env.SB_WS_PORT) || 8080; // SB WebSocket Server default

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

// The C# action's persisted global, mirrored: the last octetPayload string.
let storedPayload = null;
const stats = { pushCount: 0, commandCount: 0 };

const EMPTY_UPDATE = JSON.stringify({
  type: 'octet:update', tournament: null, format: 'list', phaseName: null,
  bracketType: null, showFlags: true, standings: [], sets: [], groups: [],
});

// SB's General.Custom envelope for a WebsocketBroadcastJson payload. Real SB
// delivers `data` as the parsed object; panel-core also handles strings.
function customEvent(jsonString) {
  let data;
  try { data = JSON.parse(jsonString); } catch { data = jsonString; }
  return JSON.stringify({
    timeStamp: '1970-01-01T00:00:00.0000000',
    event: { source: 'General', type: 'Custom' },
    data,
  });
}

function safeResolve(base, rel) {
  const file = resolve(base, '.' + rel);
  return file === base || file.startsWith(base + '\\') || file.startsWith(base + '/') ? file : null;
}

async function serveFile(res, file) {
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
}

function landingHtml() {
  return `<!doctype html><meta charset="utf-8"><title>Octet — mock Streamer.bot</title>
<style>
  body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#e6e6e6;background:#141414}
  h1{font-size:1.3rem} a{color:#9ad} .dim{color:#888;font-size:.85em} ul{margin:.2rem 0;padding-left:1.2rem}
  code{background:#222;padding:.1em .4em;border-radius:4px}
</style>
<h1>Octet &mdash; mock Streamer.bot</h1>
<p>Open a page below as an OBS Browser Source (or in a tab), then hit
<a href="/mock/fixture">/mock/fixture</a> to broadcast the sample Top-8 payload.
This scene-only demo uses sample data. The dock will report a missing helper.
Keep your installed bot and private settings separate from this demo.</p>
<ul>
  <li><a href="/octet-overlay/octet.html?sbport=${WS_PORT}" target="_blank">octet.html · scene (auto format)</a></li>
  <li><a href="/octet-overlay/octet.html?sbport=${WS_PORT}&amp;format=list" target="_blank">octet.html · forced list</a></li>
  <li><a href="/octet-overlay/octet.html?sbport=${WS_PORT}&amp;format=grid" target="_blank">octet.html · forced grid</a></li>
  <li><a href="/octet-shared/control.html?sbport=${WS_PORT}" target="_blank">control.html</a></li>
</ul>
<p class="dim">Stored payload: ${storedPayload ? storedPayload.length + ' bytes' : '(none — sync replays an empty update)'}</p>`;
}

// ── HTTP server (SB HTTP Server mimic) ───────────────────────────────────────
const http = createServer(async (req, res) => {
  const url = req.url || '/';
  const path = decodeURIComponent(url.split('?')[0]);

  if (path === '/mock/push' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try { JSON.parse(body); } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end('{"ok":false,"error":"body is not JSON"}');
        return;
      }
      storedPayload = body;
      stats.pushCount++;
      broadcast(customEvent(storedPayload));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
    return;
  }
  if (path === '/mock/fixture') {
    try {
      storedPayload = await readFile(SAMPLE_FIXTURE, 'utf-8');
      stats.pushCount++;
      broadcast(customEvent(storedPayload));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    } catch (err) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }
  if (path === '/mock/stats') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...stats, clients: clients.size, hasPayload: !!storedPayload }));
    return;
  }
  if (path === '/' || path === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(landingHtml());
    return;
  }
  // Two SB HTTP maps, identical to the real-SB config: `octet-overlay` →
  // overlay/ and `octet-shared` → octet-shared/. Pages load assets relatively.
  let file = null;
  if (path.startsWith('/octet-overlay/')) file = safeResolve(OVERLAY_DIR, path.slice('/octet-overlay'.length));
  else if (path.startsWith('/octet-shared/')) file = safeResolve(SHARED_DIR, path.slice('/octet-shared'.length));
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Map /octet-overlay/ (overlay/) or /octet-shared/ (octet-shared/).');
    return;
  }
  return serveFile(res, file);
});

http.on('error', (err) => { console.error('[mock] HTTP error:', err.message); process.exit(1); });
http.listen(HTTP_PORT, '127.0.0.1', () => {
  console.log(`[mock] HTTP  http://127.0.0.1:${HTTP_PORT}/  (landing page + overlay + control)`);
});

// ── WebSocket server (SB WebSocket Server mimic) ─────────────────────────────
const wss = new WebSocketServer({ host: '127.0.0.1', port: WS_PORT });
const clients = new Set();
const pending = new Map();
let serial = 0;
let firstResult = process.env.MOCK_FIRST_RESULT;
let refuseClears = Number(process.env.MOCK_REFUSE_CLEARS) || 0;

wss.on('error', (err) => { console.error('[mock] WS error:', err.message); process.exit(1); });
wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ request: 'Hello', info: {
    name: process.env.MOCK_PROFILE || 'Octet test', instanceId: process.env.MOCK_INSTANCE_ID || 'octet-mock',
  } }));
  ws.subscribedCustom = false; // only a correctly-subscribed client receives broadcasts
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.request === 'Subscribe') {
      // Real Streamer.bot uses a LOWERCASE source key ('general') in Subscribe,
      // while delivered events carry a capitalized source ('General'). Enforce
      // that here so a wrong-case subscribe gets nothing — exactly like real SB.
      const gen = m.events && m.events.general;
      ws.subscribedCustom = Array.isArray(gen) && gen.includes('Custom');
      console.log('[mock] Subscribe', ws.subscribedCustom ? 'OK (general.Custom)' : 'IGNORED (expected lowercase events.general:["Custom"])');
      ws.send(JSON.stringify({ id: m.id, status: 'ok', result: { events: m.events } }));
    } else if (m.request === 'DoAction') {
      queueAction(ws, m);
    }
  });
  ws.on('close', () => clients.delete(ws));
});
wss.on('listening', () => console.log(`[mock] WS    ws://127.0.0.1:${WS_PORT}  (Streamer.bot mock)`));

function queueAction(ws, { id, action, args = {} }) {
  const name = action?.name;
  if (!['Octet Command', 'Octet Push'].includes(name) || process.env.MOCK_MISSING_ACTION === name) {
    ws.send(JSON.stringify({ id, status: 'error', error: 'Action not found' }));
    return;
  }
  let fault;
  if ((firstResult || refuseClears > 0) && name === 'Octet Push' && args.octetPayload) {
    let result;
    try { result = JSON.parse(args.octetPayload); } catch {}
    if (refuseClears > 0 && result?.tournament === null) {
      refuseClears--;
      return ws.send(JSON.stringify({ id, status: 'error', error: 'Refused' }));
    }
    if (firstResult && result?.tournament?.name) {
      fault = firstResult;
      firstResult = null;
      if (fault === 'refuse') return ws.send(JSON.stringify({ id, status: 'error', error: 'Refused' }));
      if (fault === 'disconnect') return ws.close();
      if (fault === 'drop') return;
    }
  }
  const overlap = process.env.MOCK_ARG_BLEED === '1';
  const queueName = overlap ? 'Default' : 'Mock Blocking';
  ws.send(JSON.stringify({ id, status: 'ok', args: {
    ...args, actionName: name, actionId: 'mock-' + name,
    runningActionId: String(++serial), queueName, actionQueuedAt: new Date().toISOString(),
  } }));
  if (fault === 'queued') return;
  if (fault === 'fail') return broadcast(customEvent(JSON.stringify({ type: 'octet:error', message: 'Action failed' })));
  // With overlap enabled two same-action invocations share the latest arguments.
  pending.set(name, args);
  setTimeout(() => execute(name, overlap ? pending.get(name) : args), overlap ? 15 : 0);
}

function execute(name, args) {
  const fail = message => broadcast(customEvent(JSON.stringify({ type: 'octet:error', message })));
  if (process.env.MOCK_FAIL_ACTION === name) return fail('Mock execution failed');
  if (name === 'Octet Push') {
    const body = String(args.octetPayload ?? '').trim();
    if (body) {
      if (!body.startsWith('{') || !body.endsWith('}')) return fail('octetPayload is not a JSON object');
      storedPayload = body;
      stats.pushCount++;
    }
    broadcast(customEvent(storedPayload || EMPTY_UPDATE));
    return;
  }
  const allowed = ['start', 'stop', 'pollNow', 'status', 'setFormat', 'setFlags'];
  const dock = ['setUrl', 'setPhase', 'setInterval', 'setAutoSchedule', '__status'];
  const canonical = choices => choices.find(name => name.toLowerCase() === command.toLowerCase());
  let command = String(args.command ?? '').trim();
  let value = String(args.rawInput ?? '').trim();
  const firstWord = () => {
    const word = value.split(/\s+/, 1)[0];
    value = value.slice(word.length).trim();
    return word;
  };
  const chat = args.commandId != null || command.startsWith('!');
  if (chat || !command) {
    if (!command && !chat) command = firstWord();
    command = command.replace(/^!/, '');
    if (command.toLowerCase() === 'octet') command = firstWord();
    command = canonical(allowed);
    if (!command) return;
  } else {
    command = canonical(allowed) || canonical(dock) || 'unknown';
    value = typeof args.value === 'boolean' ? (args.value ? 'True' : 'False') : String(args.value ?? '');
  }
  stats.commandCount++;
  broadcast(customEvent(JSON.stringify({ type: 'octet:command', command, value })));
}

function broadcast(msg) {
  for (const ws of clients) { if (ws.subscribedCustom) { try { ws.send(msg); } catch {} } }
}

// A successful GET alone could be a stale process from a different checkout.
let listeners = 0;
function listening() {
  if (++listeners === 2) process.send?.({ ready: process.pid });
}
http.once('listening', listening);
wss.once('listening', listening);
