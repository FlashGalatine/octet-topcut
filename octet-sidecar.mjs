// Octet sidecar — the one Node process. Polls the configured tournament
// provider, normalizes the top cut into the octet:update payload, and pushes it
// through Streamer.bot's WebSocket:
//
//   outbound  on change (or first poll) → DoAction "Octet Push" with the
//             pre-serialized `octetPayload` (docs/PROTOCOL.md); the C# action
//             persists it to the `octet.payload` global and broadcasts it.
//             After every poll → an octet:status snapshot for the control page.
//             Status is ephemeral and must not clobber the persisted update
//             payload, so it rides the "Octet Command" relay as the reserved
//             command "__status" (value = status JSON); the control page unwraps
//             it and the sidecar ignores its own echo. No third SB action needed.
//   inbound   subscribes to General.Custom and consumes
//             { type:'octet:command', command, value } broadcasts emitted by the
//             control page via the "Octet Command" action.
//
// Commands: setUrl, start, stop, pollNow, setInterval, setFormat, setFlags,
//           setPhase, setAutoSchedule, status.
//
// Auto-scheduling (config.autoSchedule, default ON): API calls are only spent
// while the event is actually running. A poll that comes back `completed`
// pushes the final payload and then stops polling; one that comes back
// `upcoming` sleeps until the platform's advertised start time (slow re-check
// when it has none) and resumes normal polling once the event goes live.
//
// Config lives in ./config.json (gitignored; seeded from config.example.json on
// first run). The start.gg key may also come from env STARTGG_API_KEY.
//
// Test-only fixtures require OCTET_ALLOW_STUB=1 and local JSON inside the repo.
//
// Run:  start-octet.bat  ·  npm run sidecar
// Env:  SB_WS_URL (default ws://127.0.0.1:8080/) · OCTET_GUARD_PORT (must match profile)
//       OCTET_CONFIG (config file path override)

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { formats as VALID_FORMATS, localLog, readProfile, settingsStore } from './octet-state.mjs';
import { createDelivery } from './octet-delivery.mjs';
import { bounded } from './platforms/deadline.js';
import { detectPlatform } from './platforms/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.OCTET_CONFIG || resolve(__dirname, 'config.json');
const EXAMPLE_PATH = resolve(__dirname, 'config.example.json');
const log = localLog(CONFIG_PATH);
const storage = settingsStore(CONFIG_PATH, EXAMPLE_PATH, log, pushStatus);
let profile;

const MIN_INTERVAL_MS = 15000;
const MAX_BACKOFF_MS = 300000; // 5 min cap when the provider keeps erroring
const WAITING_POLL_MS = 300000; // 5 min re-check while upcoming with no usable start time
const MAX_WAIT_MS = 15 * 60000; // longest single sleep while waiting on a start time

let config;

let polling = false;
let pollTimer = null;
let consecutiveErrors = 0;
let lastError = '';
let lastPollAt = null;
let lastHash = null;
let lastPayload = null; // last payload built, so config-only changes (flags) can
                        // re-push without waiting for a poll
let platformName = null;
let eventState = null; // last fetched tournament state (upcoming/in_progress/completed)
let eventStartAt = null; // platform's advertised start time (ISO), when it has one
let waitMode = null; // 'start' or 'undated' while the recurring timer owns a wait
let autoStopped = null; // 'completed' after an automatic stop, for the status line

let sbWs = null;
let sbReconnectTimer = null;
let sbMsgId = 0;
let selectionTime = Date.now();
let lastStamp = 0;
let deliveryError = '';
let selectionPending = false;
let phaseWarning = '';
let statusTimer = null;
let lastStatusAt = 0;
let commandError = '';
const delivery = createDelivery(doAction, message => {
  deliveryError = message;
  pushStatus();
});

function stamp() {
  lastStamp = Math.max(lastStamp + 1, Date.now(), selectionTime);
  return { generatedAt: new Date(lastStamp).toISOString(), selectedAt: new Date(selectionTime).toISOString() };
}

// ── Config ────────────────────────────────────────────────────────────────────

function persist() {
  // Keep an environment-only key out of the on-disk snapshot.
  return storage.save({ ...config, autoStart: polling });
}

function strOrNull(v) {
  const s = v == null ? '' : String(v).trim();
  return s || null;
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// Booleans arrive as JSON true/false from the control page, but as words from
// chat and Stream Deck ("!octet setFlags off").
function truthy(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return s === 'true' || s === 'on' || s === '1' || s === 'yes';
}

// ── Poll loop ─────────────────────────────────────────────────────────────────

// The recurring timer owns the user's schedule. Single refreshes queue alongside
// it, so a manual correction never turns on polling or cancels a scheduled wait.
let generation = 0;
let active = null;
let pending = null;
let nextPollAt = null;
let retryAt = 0;
let lastRequest = 0;
let wake = null;
let startggProgress = {};
let continuingAt = null;

function invalidatePoll() {
  generation++;
  startggProgress = {};
  continuingAt = null;
  active?.abort();
  clearTimeout(pollTimer);
  clearTimeout(wake);
  pollTimer = wake = pending = nextPollAt = waitMode = null;
}

function startPolling() {
  if (!config.tournamentUrl) return rejectCommand('No tournament URL set');
  // An extra click must not turn a queued correction into recurring work.
  if (polling && (active || pending)) return pushStatus();
  polling = true;
  autoStopped = null;
  waitMode = null;
  persist();
  schedulePoll(0);
}

function stopPolling() {
  polling = false;
  invalidatePoll();
  autoStopped = null;
  persist();
  pushStatus();
}

function schedulePoll(delayMs) {
  clearTimeout(pollTimer);
  nextPollAt = null;
  if (!polling) return;
  nextPollAt = Math.max(Date.now() + delayMs, retryAt);
  const due = () => {
    const remaining = nextPollAt - Date.now();
    if (remaining > 0) {
      pollTimer = setTimeout(due, Math.min(remaining, 2147483647));
    } else {
      nextPollAt = pollTimer = waitMode = null;
      queueFetch(false);
    }
  };
  due();
}

function queueFetch(once) {
  if (!config.tournamentUrl) return rejectCommand('No tournament URL set');
  if (!once && !polling) return;
  if (!pending || !once) pending = once ? 'once' : 'recurring';
  flushFetch();
}

function flushFetch() {
  if (!polling && pending === 'recurring') pending = null;
  // While the bot is away, keep the intent but spend no further provider calls.
  if (!sbWs || !pending || active || wake) return;
  const network = !config.tournamentUrl.startsWith('stub:');
  const earliest = network ? Math.max(lastRequest + 2000, retryAt, continuingAt ?? 0) : 0;
  const wait = earliest - Date.now();
  if (wait > 0) {
    wake = setTimeout(() => { wake = null; flushFetch(); }, Math.min(wait, 2147483647));
    return;
  }
  const once = pending === 'once';
  pending = null;
  if (network) lastRequest = Date.now();
  void pollOnce(once);
}

function nextDelay() {
  const base = config.pollIntervalMs;
  const backoff = Math.min(base * 2 ** Math.min(consecutiveErrors, 5), MAX_BACKOFF_MS);
  return Math.max(base, backoff);
}

// Auto-scheduling: spend API calls only while the event is actually running.
// completed → stop polling outright (the final payload just pushed stays on
// screen); upcoming → sleep until the platform's start time (slow re-check when
// it has none), so polling resumes by itself once the event goes live. Errors
// keep the normal backoff — a failed fetch says nothing about the event state.
function nextDelayAuto() {
  waitMode = null;
  if (!config.autoSchedule || consecutiveErrors) return nextDelay();
  if (eventState === 'completed') {
    polling = false;
    autoStopped = 'completed';
    persist();
    log('event completed — polling auto-stopped');
    return 0; // unused: schedulePoll is a no-op once polling is false
  }
  if (eventState === 'upcoming') {
    const untilStart = eventStartAt ? Date.parse(eventStartAt) - Date.now() : NaN;
    const hasStart = Number.isFinite(untilStart) && untilStart > 0;
    // MAX_WAIT_MS chunks a far-off start into cheap quarter-hour re-checks (also
    // catches organisers moving the date). No/passed start time → slow re-check.
    const wait = hasStart ? Math.min(untilStart, MAX_WAIT_MS) : Math.max(WAITING_POLL_MS, config.pollIntervalMs);
    waitMode = hasStart ? 'start' : 'undated';
    log('event not started — waiting for ' + (hasStart ? 'the next start check' : 'a new start time'));
    return wait;
  }
  return nextDelay();
}

async function pollOnce(once) {
  const envKey = profile.allowEnvKey ? strOrNull(process.env.STARTGG_API_KEY) : null;
  const snapshot = { ...config, startggApiKey: config.startggApiKey || envKey };
  const token = generation;
  snapshot.startggProgress = startggProgress;
  const work = new AbortController();
  continuingAt = null;
  active = work;
  try {
    const result = await bounded(work.signal, 45000, 'Tournament poll timed out',
      signal => fetchCurrent(snapshot, signal));
    if (token !== generation) return;
    const payload = buildPayload(result, snapshot.tournamentUrl);
    const hash = hashPayload(payload);
    consecutiveErrors = 0;
    lastError = '';
    lastPollAt = new Date().toISOString();
    eventState = result.state || 'in_progress';
    eventStartAt = strOrNull(result.startAt);
    phaseWarning = result.phaseWarning || '';
    lastPayload = payload;
    selectionPending = false;
    if (hash !== lastHash || delivery.exhausted) {
      lastHash = hash;
      delivery.update(payload);
    }
  } catch (err) {
    if (token !== generation) return;
    if (err.retryAt) retryAt = Math.max(retryAt, err.retryAt);
    if (err.resumeAt) {
      // This is still the same fetch. Preserve one-shot intent, replay and
      // event state until every page is validated, or Stop cancels the work.
      continuingAt = Math.max(retryAt, err.resumeAt);
      queueFetch(once);
      return;
    }
    consecutiveErrors++;
    lastError = /^(?:start\.gg\b|Tournament poll timed out|Could not load a valid JSON fixture|Local fixtures are disabled|Choose a local JSON fixture|Unsupported tournament URL)/i.test(err?.message)
      ? err.message : 'Tournament request failed';
    lastPollAt = new Date().toISOString();
    log('Tournament poll failed. Check the dock.');
  } finally {
    active = null;
    if (token === generation) {
      if (!once && polling && !continuingAt) schedulePoll(nextDelayAuto());
      if (once && polling && nextPollAt && nextPollAt < retryAt) schedulePoll(retryAt - Date.now());
      pushStatus();
    }
    flushFetch();
  }
}

// Fixtures are explicitly enabled per test process. Check both the lexical
// and physical path before a read, including each junction on Windows.
function fixtureFile(url) {
  if (process.env.OCTET_ALLOW_STUB !== '1') throw new Error('Local fixtures are disabled');
  const file = url.slice(5);
  const invalid = new Error('Choose a local JSON fixture in the Octet folder');
  if (!file || /^[\\/]{2}/.test(file) || !/\.json$/i.test(file)) throw invalid;
  function inside(base, target) {
    const rel = relative(base, target);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw invalid;
    return rel;
  }
  try {
    const rel = inside(__dirname, resolve(__dirname, file));
    let path = __dirname;
    for (const part of rel.split(sep)) {
      path = resolve(path, part);
      if (lstatSync(path).isSymbolicLink()) throw invalid;
    }
    const real = realpathSync(path);
    inside(realpathSync(__dirname), real);
    if (!lstatSync(real).isFile()) throw invalid;
    return real;
  } catch { throw invalid; }
}

function validateUrl(url) {
  if (!url) return;
  if (url.startsWith('stub:')) {
    fixtureFile(url);
  } else {
    const source = detectPlatform(url);
    if (!source?.implemented || !source.parseId(url)) {
      throw new Error('Enter a start.gg tournament or event URL');
    }
  }
}

async function fetchCurrent(snapshot, signal) {
  const url = snapshot.tournamentUrl;
  if (!url) throw new Error('No tournament URL set');
  if (url.startsWith('stub:')) {
    platformName = 'stub';
    const path = fixtureFile(url);
    try {
      const fixture = JSON.parse(await readFile(path, 'utf-8'));
      if (snapshot.format !== 'auto') fixture.format = snapshot.format;
      return fixture;
    } catch { throw new Error('Could not load a valid JSON fixture'); }
  }
  const platform = detectPlatform(url);
  if (!platform?.implemented) throw new Error('Unsupported tournament URL. Choose a start.gg event.');
  platformName = platform.name;
  const id = platform.parseId(url);
  if (!id) throw new Error(`${platform.displayName}: could not parse a tournament id from that URL`);
  return platform.fetchTopCut(id, { ...snapshot, signal }, url);
}

// Wrap the normalized model into the octet:update wire payload (docs/PROTOCOL.md).
function buildPayload(result, url) {
  const standings = (Array.isArray(result.standings) ? result.standings : [])
    .slice()
    .sort((a, b) => (a.placement ?? 999) - (b.placement ?? 999) || String(a.name || '').localeCompare(String(b.name || '')))
    .slice(0, 8);
  return {
    type: 'octet:update',
    tournament: {
      name: result.tournamentName || '',
      platform: platformName,
      url,
      state: result.state || 'in_progress',
    },
    format: result.format || 'list',
    phaseName: result.phaseName || null,
    bracketType: result.bracketType || null,
    showFlags: config.showFlags,
    ...stamp(),
    standings,
    sets: Array.isArray(result.sets) ? result.sets : [],
    groups: Array.isArray(result.groups) ? result.groups : [],
  };
}

// A results-free payload, for pushing before any poll has run.
function blankPayload() {
  return {
    type: 'octet:update',
    tournament: config.tournamentUrl
      ? { name: '', platform: platformName, url: config.tournamentUrl, state: 'upcoming' }
      : null,
    format: 'list',
    phaseName: null,
    bracketType: null,
    showFlags: config.showFlags,
    ...stamp(),
    standings: [],
    sets: [],
    groups: [],
  };
}

// A format or phase change needs provider data for that selection. Keep the
// existing picture on screen until a real result replaces it.
function refreshSelection() {
  selectionPending = !!config.tournamentUrl;
  phaseWarning = '';
  lastPayload = null;
  lastHash = null;
  persist();
  if (!config.tournamentUrl) pushStatus();
  else if (polling) schedulePoll(0);
  else queueFetch(true);
}

function hashPayload({ generatedAt, selectedAt, ...visible }) {
  return JSON.stringify(visible);
}

// ── Streamer.bot WS client ────────────────────────────────────────────────────

let canResume = true;
let closing = false;
function connectSb() {
  if (closing || sbWs) return;
  const socket = new WebSocket(profile.endpoint, { handshakeTimeout: 5000 });
  let subscription;
  let rejected = false;
  const deadline = setTimeout(() => rejectPeer('Missing greeting or subscription reply'), 5000);

  function rejectPeer(reason) {
    if (rejected) return;
    rejected = true;
    log(reason);
    socket.terminate();
  }

  socket.on('close', () => {
    clearTimeout(deadline);
    if (socket === sbWs) {
      delivery.disconnected();
      sbWs = null;
    }
    if (!closing) scheduleSbReconnect();
  });
  socket.on('error', () => log('Streamer.bot connection failed. Check the local WebSocket server.'));
  socket.on('message', raw => {
    if (rejected || closing) return;
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m?.request === 'Hello') {
      const name = m.info?.name;
      if (subscription || name !== profile.instanceName) {
        // An enabled application-start action will launch this profile again.
        // Don't abandon a manual refresh or a result waiting for its owner.
        if (profile.exitOnMismatch && !subscription && typeof name === 'string' && name.trim() &&
            !active && pending !== 'once' && !delivery.awaitingResult) {
          rejectPeer('Different Streamer.bot instance. Releasing the profile guard.');
          return void shutdown();
        }
        return rejectPeer('Streamer.bot instance mismatch. Check octet-profile.json.');
      }
      // Subscribe only after the expected local instance has introduced itself.
      subscription = String(++sbMsgId);
      socket.send(JSON.stringify({ request: 'Subscribe', id: subscription, events: { general: ['Custom'] } }));
      return;
    }
    if (socket !== sbWs) {
      if (!subscription || m?.id !== subscription || m.event) return;
      if (m.status !== 'ok') return rejectPeer('Streamer.bot refused the subscription');
      clearTimeout(deadline);
      sbWs = socket;
      log('Connected to the configured Streamer.bot instance');
      delivery.connected();
      if (canResume && config.autoStart && config.tournamentUrl) startPolling();
      canResume = false;
      flushFetch();
      pushStatus();
      return;
    }
    if (m?.id && !m.event) return delivery.receipt(m);
    if (m?.event?.source !== 'General' || m.event.type !== 'Custom') return;
    let d = m.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
    if (!d || typeof d !== 'object') return;
    delivery.observe(d);
    if (d.type === 'octet:command') dispatch(String(d.command ?? ''), String(d.value ?? ''));
  });
}

function scheduleSbReconnect() {
  if (sbReconnectTimer) return;
  sbReconnectTimer = setTimeout(() => { sbReconnectTimer = null; connectSb(); }, 3000);
}

function doAction(name, args) {
  if (!sbWs || sbWs.readyState !== WebSocket.OPEN) return false;
  try {
    const id = String(++sbMsgId);
    sbWs.send(JSON.stringify({ request: 'DoAction', id, action: { name }, args }));
    return id;
  } catch { return false; }
}

// Coalesce a command and its immediate completion into one fresh snapshot.
function pushStatus() {
  if (!sbWs || statusTimer) return;
  statusTimer = setTimeout(publishStatus, 12);
}

function publishStatus() {
  statusTimer = null;
  if (!sbWs) return;
  lastStatusAt = Math.max(Date.now(), lastStatusAt + 1);
  const status = {
    type: 'octet:status',
    statusAt: new Date(lastStatusAt).toISOString(),
    commandError,
    polling,
    url: config.tournamentUrl,
    platform: platformName,
    format: config.format,
    resolvedFormat: lastPayload?.format ?? null,
    phaseName: lastPayload?.phaseName ?? config.phaseName ?? null,
    configuredPhase: config.phaseName,
    resolvedPhase: lastPayload?.phaseName ?? null,
    phaseWarning,
    showFlags: config.showFlags,
    lastPollAt,
    nextPollAt: nextPollAt ? new Date(nextPollAt).toISOString() : null,
    continuingAt: continuingAt ? new Date(continuingAt).toISOString() : null,
    lastError: commandError || deliveryError || lastError || storage.error,
    storageError: storage.error,
    deliveryError,
    selectionPending,
    intervalMs: config.pollIntervalMs,
    // Auto-scheduling snapshot: what the last poll said about the event and
    // what the scheduler is doing about it (docs/PROTOCOL.md).
    auto: {
      enabled: config.autoSchedule,
      eventState,
      startAt: eventStartAt,
      waitingUntil: waitMode && nextPollAt ? new Date(nextPollAt).toISOString() : null,
      stopped: autoStopped, // 'completed' | null
    },
  };
  delivery.status(status);
}

// ── Command dispatch (inbound half of the bus) ────────────────────────────────

const commands = new Map(['start', 'stop', 'status', 'pollNow', 'setUrl', 'setInterval',
  'setFormat', 'setPhase', 'setFlags', 'setAutoSchedule'].map(name => [name.toLowerCase(), name]));

function rejectCommand(message) {
  commandError = message;
  pushStatus();
}

function dispatch(name, value) {
  const key = name.trim().toLowerCase();
  if (key === '__status') return; // our own status relay
  const command = commands.get(key);
  if (command !== 'status') commandError = '';
  if (!command) return rejectCommand('Unknown Octet command');
  if ((command === 'setFlags' || command === 'setAutoSchedule') &&
      !/^(true|false|on|off|yes|no|1|0)$/i.test(value.trim())) {
    return rejectCommand('Choose on or off');
  }
  if (command === 'setInterval' && !/^\d+$/.test(value.trim())) {
    return rejectCommand('Enter an interval in milliseconds');
  }
  if (command === 'setFormat' && !VALID_FORMATS.includes(value.trim().toLowerCase())) {
    return rejectCommand('Choose auto, bracket, grid or list');
  }
  if (command !== 'status') log('command: ' + command);
  switch (command) {
    case 'setUrl': {
      const next = strOrNull(value);
      try { validateUrl(next); } catch (err) { return rejectCommand(err.message); }
      // A blank local selection cannot prove the bot received the last clear.
      // Reassert an explicit clear even after retries or a helper restart.
      if (next && next === config.tournamentUrl) {
        // Retry a failed atomic save without invalidating a good picture.
        // The settings store still protects unreadable or damaged files.
        if (storage.error) persist();
        return pushStatus();
      }
      invalidatePoll();
      delivery.discard();
      deliveryError = '';
      selectionPending = false;
      selectionTime = Math.max(Date.now(), lastStamp + 1, selectionTime + 1);
      phaseWarning = '';
      lastPayload = null;
      consecutiveErrors = 0;
      lastPollAt = null;
      config.tournamentUrl = next;
      lastHash = null;
      platformName = config.tournamentUrl ? (detectPlatform(config.tournamentUrl)?.name
        ?? (config.tournamentUrl.startsWith('stub:') ? 'stub' : null)) : null;
      lastError = '';
      eventState = null; // new tournament — forget the old one's state/schedule
      eventStartAt = null;
      autoStopped = null;
      delivery.update(blankPayload());
      if (!next) return stopPolling();
      persist();
      if (polling) schedulePoll(0);
      pushStatus();
      return;
    }
    case 'start': startPolling(); return;
    case 'stop': stopPolling(); return;
    case 'pollNow': queueFetch(true); return;
    case 'setInterval':
      config.pollIntervalMs = clampInt(value, MIN_INTERVAL_MS, 3600000, config.pollIntervalMs);
      persist();
      // Keep an advertised start (including the capped check) at its
      // original deadline. Only an undated wait depends on the interval.
      if (polling && nextPollAt && waitMode !== 'start') {
        schedulePoll(waitMode === 'undated' ? Math.max(WAITING_POLL_MS, config.pollIntervalMs) : nextDelay());
      }
      pushStatus();
      return;
    case 'setFormat': {
      const f = String(value ?? '').trim().toLowerCase();
      invalidatePoll();
      config.format = f;
      refreshSelection();
      return;
    }
    case 'setPhase':
      invalidatePoll();
      config.phaseName = strOrNull(value);
      refreshSelection();
      return;
    case 'setFlags':
      config.showFlags = truthy(value);
      persist();
      if (!lastPayload) {
        if (config.tournamentUrl) queueFetch(true);
        else pushStatus();
        return;
      }
      lastPayload = { ...lastPayload, showFlags: config.showFlags, ...stamp() };
      lastHash = hashPayload(lastPayload);
      delivery.update(lastPayload);
      pushStatus();
      return;
    case 'setAutoSchedule':
      config.autoSchedule = truthy(value);
      persist();
      // Turning it off cancels a pending wait-for-start sleep and resumes the
      // normal cadence; turning it on takes effect at the next poll.
      if (polling && !config.autoSchedule && nextPollAt) { waitMode = null; schedulePoll(nextDelay()); }
      pushStatus();
      return;
    case 'status': pushStatus(); return;
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

async function acquireGuard() {
  const guard = createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => {
    guard.once('error', reject);
    guard.listen({ port: profile.guardPort, host: '127.0.0.1', exclusive: true }, resolve);
  });
  guard.removeAllListeners('error');
  guard.on('error', () => fatal('Lost the profile guard. Exiting.'));
}

function fatal(reason) {
  log(reason);
  process.exit(1);
}

async function shutdown() {
  if (closing) return;
  closing = true;
  log('Shutting down');
  clearTimeout(sbReconnectTimer);
  invalidatePoll();
  delivery.disconnected();
  sbWs?.terminate();
  await storage.drain();
  process.exit(0);
}

async function main() {
  log('Octet sidecar starting');
  try { profile = await readProfile(CONFIG_PATH, process.env); }
  catch { return fatal('Missing or invalid octet-profile.json or conflicting local ports.'); }
  try { await acquireGuard(); }
  catch (err) {
    if (err.code === 'EADDRINUSE') {
      log('Profile guard already in use. Check for a running helper.');
      return;
    }
    return fatal('Could not acquire the profile guard. Exiting.');
  }
  config = await storage.load();
  connectSb();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

process.on('uncaughtException', () => fatal('Unexpected Octet error. Exiting.'));
process.on('unhandledRejection', () => fatal('Unexpected Octet task failure. Exiting.'));
main().catch(() => fatal('Octet failed to start. Exiting.'));
