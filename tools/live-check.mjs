// Optional live provider check. This sends real requests and prints event data.
// It bypasses the helper, Streamer.bot and OBS. Keep the output private.
//   node tools/live-check.mjs "https://www.start.gg/tournament/<t>/event/<e>" [format]
// Set STARTGG_API_KEY for the documented API or OCTET_PHASE for a phase override.
// This standalone tool does not read the installed instance profile or config.

import { detectPlatform } from '../platforms/index.js';

const url = process.argv[2] || process.env.OCTET_URL;
const format = (process.argv[3] || 'auto').toLowerCase();
if (!url || !['auto', 'bracket', 'grid', 'list'].includes(format)) { console.error('usage: node tools/live-check.mjs <tournament-or-event-url> [format]'); process.exit(1); }

const apiKey = process.env.STARTGG_API_KEY || null;
const platform = detectPlatform(url);
const id = platform?.implemented && platform.parseId(url);
if (!id) { console.error('Enter a start.gg tournament or event URL'); process.exit(1); }

try {
  const model = await platform.fetchTopCut(id, { startggApiKey: apiKey, format, phaseName: process.env.OCTET_PHASE || null, showFlags: true }, url);
  console.log('provider    :', platform.name, apiKey ? '(developer API)' : '(undocumented website endpoint)');
  console.log('tournament  :', model.tournamentName);
  console.log('state       :', model.state, '| phase:', model.phaseName, '| format:', model.format, '| bracketType:', model.bracketType);
  console.log('standings   :', model.standings.length);
  for (const s of model.standings) console.log('   ' + String(s.placement).padStart(2), (s.flag ? s.flag + ' ' : '   ') + s.name);
  console.log('sets        :', model.sets.length);
  for (const s of model.sets) {
    const sc = (v) => (v == null ? '-' : String(v));
    console.log('   r' + String(s.round).padStart(3) + ' ' + (s.state).padEnd(12) + ' ' + s.roundText.padEnd(22) +
      ' ' + s.p1.name + ' ' + sc(s.p1.score) + '-' + sc(s.p2.score) + ' ' + s.p2.name + (s.winner ? '  (W' + s.winner + ')' : ''));
  }
  console.log('groups      :', model.groups.length);
  for (const g of model.groups) {
    console.log('   pool ' + g.label + ': ' + g.standings.map((x) => x.placement + ':' + x.name + ' ' + x.wins + '-' + x.losses).join(' | '));
  }
} catch (err) {
  console.error('FETCH FAILED:', err && err.message ? err.message : err);
  process.exit(1);
}
