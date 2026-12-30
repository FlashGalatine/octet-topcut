import { createRequire } from 'node:module';
import { readPages, validId, incomplete, requestBudget } from './startgg-pages.js';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { bounded } from './deadline.js';

// start.gg provider — resolves an event, picks its final phase (the "top cut"),
// reads that phase's bracket type to choose a display format, and fetches the
// data that format needs:
//   • bracket  ← the phase's sets (winners/losers/grand-final tree)
//   • grid     ← the phase's phaseGroups (pool standings + W-L)
//   • list     ← the event's overall standings (always fetched)
//
// Two fetch paths (URL parsing + gql plumbing shared with Zipper's ticker and
// Tally's roster importer):
//   • Official Developer API (preferred when `startggApiKey` is set):
//       POST https://api.start.gg/gql/alpha   with Authorization: Bearer <token>
//   • Website's undocumented endpoint (keyless fallback):
//       POST https://www.start.gg/api/-/gql   (array-wrapped body; enforces a
//       `client-version` header, retries a version change once on HTTP 400).
//       Availability and accepted queries can change without notice.
//
// Set/phase `state` mapping (start.gg ActivityState): 3 = completed,
// 2 = in progress, else upcoming. Both URL shapes are accepted:
//   /tournament/<t>/event/<e>       (event landing)
//   /tournament/<t>/events/<e>/...  (any sub-page incl. brackets/standings)

import { flagEmojiForCountry } from './country-codes.js';

const USER_AGENT = 'Octet/' + createRequire(import.meta.url)('../package.json').version;
const WEBSITE_ENDPOINT = 'https://www.start.gg/api/-/gql';
const API_ENDPOINT = 'https://api.start.gg/gql/alpha';
const DEFAULT_CLIENT_VERSION = '20';
const SETS_PAGE_SIZE = 32;
const reserve = requestBudget();
const SF6_VIDEOGAME_ID = 43868; // disambiguates multi-event tournaments toward SF6

// entrant.participants[].player.user.location.country is a full country NAME
// string (e.g. "Japan"), and is frequently null (privacy). We reuse this
// sub-selection everywhere an entrant appears.
const ENTRANT_FRAGMENT = `
  id
  name
  participants { player { user { location { country } } } }`;

const TOURNAMENT_EVENTS_QUERY = `
query OctetTournamentEvents($slug: String!) {
  tournament(slug: $slug) {
    id
    name
    events { id name slug videogame { id } }
  }
}`;

// Event + its phases (final phase = top cut) + overall standings (Top 8).
const EVENT_PHASES_QUERY = `
query OctetEventPhases($slug: String!, $standingsPerPage: Int = 8) {
  event(slug: $slug) {
    id
    name
    state
    startAt
    tournament { name }
    phases { id name bracketType }
    standings(query: { perPage: $standingsPerPage, page: 1 }) {
      nodes {
        placement
        entrant {${ENTRANT_FRAGMENT}}
      }
    }
  }
}`;

// A single phase's sets — the bracket tree. `round` sign encodes bracket side
// (positive = winners, negative = losers); `fullRoundText` labels it.
const PHASE_SETS_QUERY = `
query OctetPhaseSets($slug: String!, $pid: ID!, $page: Int = 1, $perPage: Int = 32) {
  event(slug: $slug) {
    id
    sets(page: $page, perPage: $perPage, sortType: STANDARD, filters: { phaseIds: [$pid] }) {
      nodes {
        id
        fullRoundText
        round
        winnerId
        state
        slots {
          entrant {${ENTRANT_FRAGMENT}}
          standing { stats { score { value } } }
        }
      }
      pageInfo { page total perPage totalPages }
    }
  }
}`;

// Limit nested objects on the first pool page. Request only the unfinished
// connection for a large group, without downloading its siblings again.
const PAGE_FIELDS = 'pageInfo { page total perPage totalPages }';
const POOL_STANDINGS = `
  ${PAGE_FIELDS}
  nodes { placement entrant {${ENTRANT_FRAGMENT}} }`;
const POOL_SETS = `
  ${PAGE_FIELDS}
  nodes { id winnerId state slots { entrant { id } } }`;
const PHASE_GROUPS_QUERY = `
query OctetPhaseGroups($pid: ID!, $page: Int!) {
  phase(id: $pid) {
    id
    phaseGroups(query: { perPage: 3, page: $page }) {
      ${PAGE_FIELDS}
      nodes {
        id
        displayIdentifier
        standings(query: { perPage: 16, page: 1 }) { ${POOL_STANDINGS} }
        sets(perPage: 32, page: 1, sortType: STANDARD) { ${POOL_SETS} }
      }
    }
  }
}`;
const GROUP_STANDINGS_QUERY = `
query OctetGroupStandings($id: ID!, $page: Int!) {
  phaseGroup(id: $id) {
    id
    standings(query: { perPage: 16, page: $page }) { ${POOL_STANDINGS} }
  }
}`;
const GROUP_SETS_QUERY = `
query OctetGroupSets($id: ID!, $page: Int!) {
  phaseGroup(id: $id) {
    id
    sets(perPage: 32, page: $page, sortType: STANDARD) { ${POOL_SETS} }
  }
}`;

export const startgg = {
  name: 'startgg',
  implemented: true,
  displayName: 'start.gg',

  matches(input) {
    if (!input) return false;
    try {
      const u = new URL(input);
      return /(^|\.)start\.gg$/i.test(u.hostname);
    } catch {
      return false;
    }
  },

  parseId(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    try {
      const url = new URL(raw);
      if (!/(^|\.)start\.gg$/i.test(url.hostname)) return null;
      const ev = url.pathname.match(/^\/tournament\/([^\/]+)\/(?:event|events)\/([^\/]+)/);
      if (ev) return `${ev[1]}/${ev[2]}`;
      const t = url.pathname.match(/^\/tournament\/([^\/]+)/);
      if (t) return t[1];
      return null;
    } catch {
      return null;
    }
  },

  async fetchTopCut(displayId, config, originalUrl) {
    // Each helper generation owns one in-memory checkpoint. Standalone
    // callers can await the same operation without managing a poll timer.
    const progress = config?.startggProgress ?? {};
    for (;;) {
      try {
        const result = await fetchSlice(displayId, config, originalUrl, progress);
        delete progress.grid;
        return result;
      } catch (err) {
        if (!err.resumeAt) delete progress.grid;
        if (!err.resumeAt || config?.startggProgress) throw err;
        await delay(Math.max(1, err.resumeAt - Date.now()), undefined, { signal: config?.signal });
      }
    }
  },
};

async function fetchSlice(displayId, config, originalUrl, progress) {
  const yieldAt = Date.now() + 32000;
  const transport = { apiKey: config?.startggApiKey ?? null, signal: config?.signal };
  const phaseOverride = config?.phaseName ?? null;
  const formatPref = config?.format ?? 'auto';

  let eventSlug = deriveEventSlug(originalUrl, displayId);
  if (!eventSlug) {
    const tournamentSlug = deriveTournamentSlug(originalUrl, displayId);
    if (!tournamentSlug) {
      throw new Error('start.gg: paste a tournament or event URL (e.g. https://www.start.gg/tournament/<t> or .../tournament/<t>/event/<e>)');
    }
    eventSlug = await resolveEventSlug(tournamentSlug, transport);
  }

  // 1) Event, phases, overall standings.
  const data = await gql({ operationName: 'OctetEventPhases', query: EVENT_PHASES_QUERY, variables: { slug: eventSlug }, ...transport });
  const event = data?.event;
  if (!event) throw new Error('start.gg: event not found (private, deleted, or wrong URL path)');

  if (!validId(event.id) || event.state == null || !Array.isArray(event.phases) ||
      event.phases.some(p => !validId(p?.id) || typeof p.name !== 'string' || !p.name.trim()) ||
      !Array.isArray(event.standings?.nodes) || !event.standings.nodes.every(validStanding)) incomplete('event data');
  const phases = event.phases;
  const targetPhase = pickTargetPhase(phases, phaseOverride);
  const bracketType = targetPhase?.bracketType || null;
  const format = resolveFormat(formatPref, bracketType, !!targetPhase);

  // 2) Fetch only what the resolved format needs.
  let sets = [];
  let groups = [];
  if (targetPhase && format === 'bracket') {
    sets = await fetchPhaseSets(eventSlug, event.id, targetPhase.id, transport);
  } else if (targetPhase && format === 'grid') {
    // Never join pages across events, phase changes or a transition to final.
    const key = JSON.stringify([eventSlug, event.id, event.state, targetPhase.id, bracketType,
      phaseOverride, formatPref, !!transport.apiKey]);
    if (progress.grid?.key !== key) {
      progress.grid = { key, groups: [], pools: new Map(), recheck: [] };
    } else {
      progress.grid.resumed = true;
    }
    groups = await fetchPhaseGroups(targetPhase.id, { ...transport, yieldAt }, progress.grid);
  }

  const out = normalizeStartggTopCut({ event, targetPhase, bracketType, format, sets, groups });
  // The renderer hides unused resets after completion. An empty tree or
  // only that placeholder cannot confirm a final result.
  if (targetPhase && format === 'bracket' && out.state === 'completed' &&
      out.sets.every(s => /grand final.*reset/i.test(s.roundText) && s.state === 'upcoming' &&
        !s.winner && s.p1?.score == null && s.p2?.score == null)) incomplete('completed bracket');
  const requested = String(phaseOverride || '').trim().toLowerCase();
  if (requested && !out.phaseName?.toLowerCase().includes(requested)) {
    out.phaseWarning = targetPhase ? 'Requested phase not found. Showing the last phase.'
      : 'Requested phase not found. No phases are available.';
  }
  return out;
}

// ── Pure helpers (fixture-tested by verify.mjs) ────────────────────────────────

// start.gg bracketType → Octet display format.
export function mapBracketType(bt) {
  const s = String(bt || '').toUpperCase();
  if (s === 'DOUBLE_ELIMINATION' || s === 'SINGLE_ELIMINATION' || s === 'ELIMINATION_ROUNDS') return 'bracket';
  if (s === 'ROUND_ROBIN' || s === 'SWISS') return 'grid';
  return 'list';
}

// Config format preference + the phase's bracketType → the format to render.
// 'auto' derives from bracketType (or 'list' when there's no phase yet).
export function resolveFormat(pref, bracketType, hasPhase) {
  const f = String(pref || 'auto').toLowerCase();
  if (f === 'bracket' || f === 'grid' || f === 'list') return f;
  if (!hasPhase) return 'list';
  return mapBracketType(bracketType);
}

// The final phase is the top cut. An explicit phaseName override wins (exact
// match, then substring). Returns null when the event has no phases yet.
export function pickTargetPhase(phases, override) {
  if (!Array.isArray(phases) || !phases.length) return null;
  if (override) {
    const key = String(override).trim().toLowerCase();
    if (key) {
      const exact = phases.find((p) => String(p?.name || '').trim().toLowerCase() === key);
      if (exact) return exact;
      const partial = phases.find((p) => String(p?.name || '').trim().toLowerCase().includes(key));
      if (partial) return partial;
    }
  }
  return phases[phases.length - 1];
}

function entrantFlag(entrant) {
  const country = entrant?.participants?.[0]?.player?.user?.location?.country;
  return flagEmojiForCountry(country) || null;
}

function mapState(value) {
  const name = String(value ?? '').trim().toUpperCase();
  if (['COMPLETED', '3'].includes(name)) return 'completed';
  if (['ACTIVE', 'IN_PROGRESS', '2'].includes(name)) return 'in_progress';
  // Called, queued and unknown states cannot prove a match is on air.
  return 'upcoming';
}

function natural(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function validStanding(row) {
  return natural(row?.placement) > 0 && typeof row?.entrant?.name === 'string' && row.entrant.name.trim().length > 0;
}

function normalizeStandings(nodes, records) {
  return (Array.isArray(nodes) ? nodes : [])
    .filter(validStanding)
    .map(({ placement, entrant }) => {
      const row = { placement: Number(placement), name: entrant.name.trim(), flag: entrantFlag(entrant) };
      if (records) Object.assign(row, records.get(String(entrant.id)) || { wins: 0, losses: 0 });
      return row;
    })
    .sort((a, b) => a.placement - b.placement || a.name.localeCompare(b.name));
}

function setSide(slot, state) {
  const entrant = slot?.entrant;
  const name = String(entrant?.name || '').trim() || 'TBD';
  const raw = slot?.standing?.stats?.score?.value;
  // Negative provider sentinels are not points. Avoid guessing a DQ label.
  const score = state === 'upcoming' ? null : natural(raw);
  return { name, score, flag: entrantFlag(entrant) };
}

const sameId = (a, b) => validId(a) && validId(b) && String(a) === String(b);

function normalizeSets(sets) {
  return (Array.isArray(sets) ? sets : []).map((s, i) => {
    const state = mapState(s?.state);
    const slots = Array.isArray(s?.slots) ? s.slots : [];
    const winner = state === 'completed'
      ? slots.slice(0, 2).findIndex(sl => sameId(sl?.entrant?.id, s.winnerId)) + 1 : 0;
    return {
      id: String(s?.id ?? i),
      roundText: String(s?.fullRoundText || '').trim(),
      round: Number.isSafeInteger(s?.round) ? s.round : 0,
      state,
      winner,
      p1: setSide(slots[0], state),
      p2: setSide(slots[1], state),
    };
  });
}

function computeWinLoss(setNodes) {
  const records = new Map();
  for (const s of setNodes) {
    if (mapState(s?.state) !== 'completed' || !Array.isArray(s.slots)) continue;
    const ids = s.slots.map(slot => slot?.entrant?.id).filter(validId);
    if (!ids.some(id => sameId(id, s.winnerId))) continue;
    for (const id of ids) {
      const record = records.get(String(id)) || { wins: 0, losses: 0 };
      if (sameId(id, s.winnerId)) record.wins++;
      else record.losses++;
      records.set(String(id), record);
    }
  }
  return records;
}

function normalizeGroups(groups) {
  return (Array.isArray(groups) ? groups : []).map(g => {
    const sets = g?.sets?.nodes ?? g?.sets;
    const records = computeWinLoss(Array.isArray(sets) ? sets : []);
    return {
      label: String(g?.displayIdentifier || '').trim() || 'Pool',
      standings: normalizeStandings(g?.standings?.nodes ?? g?.standings, records),
    };
  });
}

// The normalized model shared by every provider (docs/PROTOCOL.md).
export function normalizeStartggTopCut(input) {
  const { event, targetPhase, bracketType, format, sets, groups } = input || {};
  const tourneyName = String(event?.tournament?.name || '').trim();
  const eventName = String(event?.name || '').trim();
  // event.startAt is epoch SECONDS (may be null on undated events) — feeds the
  // sidecar's wait-for-start auto-scheduling.
  const startEpoch = Number(event?.startAt);
  return {
    tournamentName: tourneyName && eventName ? `${tourneyName} — ${eventName}` : (tourneyName || eventName),
    state: mapState(event?.state),
    startAt: Number.isFinite(startEpoch) && startEpoch > 0 ? new Date(startEpoch * 1000).toISOString() : null,
    format: format || 'list',
    bracketType: bracketType || null,
    phaseName: targetPhase?.name ? String(targetPhase.name).trim() : null,
    standings: normalizeStandings(event?.standings?.nodes),
    sets: normalizeSets(sets),
    groups: normalizeGroups(groups),
  };
}

// ── Slug resolution + network ──────────────────────────────────────────────────

function deriveEventSlug(originalUrl, displayId) {
  if (originalUrl) {
    try {
      const url = new URL(originalUrl);
      if (/(^|\.)start\.gg$/i.test(url.hostname)) {
        const m = url.pathname.match(/^\/tournament\/([^\/]+)\/(?:event|events)\/([^\/]+)/);
        if (m) return `tournament/${m[1]}/event/${m[2]}`;
      }
    } catch { /* fall through */ }
  }
  if (typeof displayId === 'string') {
    const parts = displayId.split('/');
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return `tournament/${parts[0]}/event/${parts[1]}`;
    }
  }
  return null;
}

function deriveTournamentSlug(originalUrl, displayId) {
  if (originalUrl) {
    try {
      const url = new URL(originalUrl);
      if (/(^|\.)start\.gg$/i.test(url.hostname)) {
        const m = url.pathname.match(/^\/tournament\/([^\/]+)/);
        if (m) return `tournament/${m[1]}`;
      }
    } catch { /* fall through */ }
  }
  if (typeof displayId === 'string') {
    const parts = displayId.split('/').filter(Boolean);
    if (parts.length >= 1 && parts[0]) return `tournament/${parts[0]}`;
  }
  return null;
}

// Pick the event from a tournament-level URL. One event → use it; many → prefer
// the single SF6 event; otherwise throw, naming the events.
async function resolveEventSlug(tournamentSlug, transport) {
  const data = await gql({
    operationName: 'OctetTournamentEvents',
    query: TOURNAMENT_EVENTS_QUERY,
    variables: { slug: tournamentSlug },
    ...transport,
  });
  const tournament = data?.tournament;
  if (!tournament) {
    throw new Error('start.gg: tournament not found (private or draft events need an API token with admin access)');
  }
  const events = Array.isArray(tournament.events) ? tournament.events : [];
  if (events.length === 0) throw new Error('start.gg: this tournament has no events yet');

  let chosen = null;
  if (events.length === 1) {
    chosen = events[0];
  } else {
    const sf6 = events.filter((e) => Number(e?.videogame?.id) === SF6_VIDEOGAME_ID);
    if (sf6.length === 1) chosen = sf6[0];
  }
  if (!chosen || !chosen.slug) {
    throw new Error('start.gg: tournament has multiple events. Paste a specific event URL.');
  }
  return chosen.slug; // already "tournament/<t>/event/<e>"
}

async function fetchPhaseSets(slug, eventId, phaseId, transport) {
  const rows = await readPages('bracket sets', async page => {
    const data = await gql({
      operationName: 'OctetPhaseSets', query: PHASE_SETS_QUERY,
      variables: { slug, pid: phaseId, page, perPage: SETS_PAGE_SIZE },
      ...transport,
    });
    if (!sameId(data?.event?.id, eventId)) incomplete('bracket event identity');
    return data.event.sets;
  });
  checkSets(rows);
  for (const row of rows) {
    // Only the grand-final band can be placed by its label alone.
    const final = typeof row.fullRoundText === 'string' && /grand final/i.test(row.fullRoundText);
    if (!final && (!Number.isSafeInteger(row.round) || row.round === 0)) incomplete('bracket round');
  }
  return rows;
}

async function fetchPhaseGroups(phaseId, transport, grid) {
  const readGroups = async page => {
    const data = await gql({
      operationName: 'OctetPhaseGroups', query: PHASE_GROUPS_QUERY,
      variables: { pid: phaseId, page }, ...transport,
    });
    if (!sameId(data?.phase?.id, phaseId)) incomplete('phase');
    return data.phase.phaseGroups;
  };
  const groups = await readPages('phase groups', readGroups, undefined, grid.groups);
  const results = [];
  for (const group of groups) {
    const id = String(group.id);
    if (!grid.pools.has(id)) grid.pools.set(id, { standings: [], sets: [] });
    const saved = grid.pools.get(id);
    async function continuation(page, field, operationName, query) {
      if (page === 1) return group[field];
      const data = await gql({ operationName, query, variables: { id: group.id, page }, ...transport });
      if (!sameId(data?.phaseGroup?.id, group.id)) incomplete('pool identity');
      return data.phaseGroup[field];
    }
    const standings = await readPages('pool standings',
      page => continuation(page, 'standings', 'OctetGroupStandings', GROUP_STANDINGS_QUERY),
      row => row?.entrant?.id, saved.standings);
    const sets = await readPages('pool matches',
      page => continuation(page, 'sets', 'OctetGroupSets', GROUP_SETS_QUERY), undefined, saved.sets);
    if (!standings.every(validStanding)) incomplete('pool standings');
    checkSets(sets);
    results.push({ displayIdentifier: group.displayIdentifier, standings, sets });
  }
  if (grid.resumed) {
    // A long draw can be reseeded while waiting. Recheck the complete group
    // listing and its opening standings/matches before publishing any pool.
    const current = await readPages('phase groups', readGroups, undefined, grid.recheck);
    if (!isDeepStrictEqual(current, groups)) incomplete('changed pool data');
  }
  return results;
}

function checkSets(rows) {
  for (const row of rows) {
    if (!Array.isArray(row.slots) || row.state == null || row.slots.length > 2 ||
        row.slots.some(slot => !slot || (slot.entrant && !validId(slot.entrant.id)))) incomplete('match slots');
    for (const slot of row.slots) {
      const raw = slot.standing?.stats?.score?.value;
      if (raw == null || natural(raw) !== null) continue;
      if ((Number.isSafeInteger(raw) && raw < 0) || (typeof raw === 'string' && /^-\d+$/.test(raw))) continue;
      incomplete('match score');
    }
    if (mapState(row.state) === 'completed' &&
        (!row.slots.length || (row.winnerId != null && !row.slots.some(s => sameId(s.entrant?.id, row.winnerId))))) {
      incomplete('completed match');
    }
  }
}

// Apply a fresh request timeout to each page and each client-version retry.
async function request(url, options, parent, yieldAt) {
  // Leave room for one last 10 s request inside the helper's 45 s deadline.
  // Check retries too, including the public client's version negotiation.
  if (yieldAt != null && Date.now() >= yieldAt) {
    const err = new Error('start.gg: continuing pool data');
    err.resumeAt = Date.now() + 2000;
    throw err;
  }
  return bounded(parent, 10000, 'start.gg request timed out', async signal => {
    reserve();
    const response = await fetch(url, { ...options, signal });
    const { status, ok, statusText } = response;
    if (status === 429 || (status === 503 && response.headers.has('retry-after'))) {
      const raw = response.headers.get('retry-after')?.trim() || '';
      const retry = /^\d+$/.test(raw) ? Date.now() + Number(raw) * 1000 : Date.parse(raw);
      const err = new Error(status === 429 ? 'start.gg rate limit exceeded' : 'start.gg temporarily unavailable');
      if (Number.isFinite(retry) && retry > Date.now() && retry <= 8640000000000000) err.retryAt = retry;
      response.body?.cancel().catch(() => {});
      throw err;
    }
    const text = await response.text();
    return { status, ok, statusText, text };
  });
}

async function gql(input) {
  return input.apiKey ? gqlOfficialApi(input) : gqlWebsite(input);
}

async function gqlOfficialApi({ operationName, query, variables, apiKey, signal, yieldAt }) {
  const res = await request(API_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({ operationName, variables, query }),
  }, signal, yieldAt);
  if (res.status === 401 || res.status === 403) {
    throw new Error('start.gg API: token rejected (check "startggApiKey" in config.json — get one at start.gg → developer settings)');
  }
  if (!res.ok) throw new Error(`start.gg API ${res.status}`);
  const obj = JSON.parse(res.text);
  if (obj.errors) throw new Error('start.gg API GraphQL request failed');
  return obj.data ?? null;
}

let cachedClientVersion = DEFAULT_CLIENT_VERSION;

async function gqlWebsite({ operationName, query, variables, signal, yieldAt }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await request(WEBSITE_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': USER_AGENT,
        'client-version': cachedClientVersion,
        'x-web-source': 'gg-web-gql-client',
        'apollo-client-id': 'smashgg-legacy',
      },
      body: JSON.stringify([{ operationName, variables, query }]),
    }, signal, yieldAt);

    if (res.status === 400) {
      const text = res.text;
      // Self-heal when start.gg bumps the required client-version.
      try {
        const obj = JSON.parse(text);
        const required = obj?.meta?.requiredClientVersion;
        if (required && String(required) !== cachedClientVersion && attempt === 0) {
          cachedClientVersion = String(required);
          continue;
        }
      } catch { /* fall through to throw below */ }
      throw new Error('start.gg website endpoint refused the query (HTTP 400). Check the event URL or configure the developer API.');
    }
    if (!res.ok) throw new Error(`start.gg ${res.status}`);
    const arr = JSON.parse(res.text);
    const first = arr[0];
    if (first?.errors) throw new Error('start.gg GraphQL request failed');
    return first?.data ?? null;
  }
  throw new Error('start.gg: gql retries exhausted');
}
