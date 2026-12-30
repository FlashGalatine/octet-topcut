// Synthetic GraphQL-shaped data for testing page boundaries and malformed replies.
export const entry = (id, placement = id) => ({ placement, entrant: { id, name: 'Tag ' + id } });
export const match = (id, details = {}) => ({
  id, fullRoundText: 'Winners Final', round: 1, state: 3, winnerId: 2,
  slots: [0, 2].map((value, i) => ({ entrant: entry(i + 1).entrant, standing: { stats: { score: { value } } } })),
  ...details,
});
export const page = (nodes, page = 1, totalPages = 1, total = nodes.length) =>
  ({ nodes, pageInfo: { page, totalPages, total } });
export const pool = (id, changes = {}) => ({
  id, displayIdentifier: 'Pool ' + id, sets: page([match(id)]), standings: page([entry(2, 1), entry(1, 2)]), ...changes,
});
export const phases = [{ id: 1, name: 'Pools', bracketType: 'ROUND_ROBIN' },
  { id: 2, name: 'Cut', bracketType: 'DOUBLE_ELIMINATION' }];
export const model = (changes = {}) => ({
  id: 11, name: 'Local event', state: 2, phases, standings: { nodes: [entry(2, 1), entry(1, 2)] }, ...changes,
});
export const slug = 'https://www.start.gg/tournament/test/event/cup';
