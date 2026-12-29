// A hand-scored Top 8. Each tuple is [round, label, first slot, second slot, winner].
const matches = [
  [1, 'Winners Semi-Final', 'Aster', 'Birch', 1],
  [1, 'Winners Semi-Final', 'Clover', 'Dahlia', 1],
  [2, 'Winners Final', 'Aster', 'Clover', 1],
  [-1, 'Losers Round 1', 'Elm', 'Fern', 1],
  [-1, 'Losers Round 1', 'Gale', 'Hazel', 1],
  [-2, 'Losers Quarter-Final', 'Elm', 'Dahlia', 2],
  [-2, 'Losers Quarter-Final', 'Gale', 'Birch', 2],
  [-3, 'Losers Semi-Final', 'Dahlia', 'Birch', 2],
  [-4, 'Losers Final', 'Birch', 'Clover', 2],
  [3, 'Grand Final', 'Clover', 'Aster', 2],
];
const flags = { Aster: '🇨🇦', Birch: '🇯🇵', Clover: '🇺🇸', Dahlia: '🇫🇷', Elm: '🇵🇭', Fern: '🇬🇧', Gale: '🇧🇷', Hazel: '🇰🇷' };

export function topEight({ reset = false, sponsor = '', showFlags = true } = {}) {
  const nameOf = name => sponsor ? sponsor + ' | ' + name : name;
  const rows = matches.map(m => [...m]);
  if (reset) {
    rows.at(-1)[4] = 1;
    rows.push([4, 'Grand Final Reset', 'Clover', 'Aster', 2]);
  }
  const sets = rows.map(([round, roundText, a, b, winner], i) => {
    const player = (name, slot) => ({ name: nameOf(name), flag: flags[name], score: slot === winner ? 3 : i % 3 });
    return { id: String(i + 1), round, roundText, winner, state: 'completed', p1: player(a, 1), p2: player(b, 2) };
  });
  const order = ['Aster', 'Clover', 'Birch', 'Dahlia', 'Elm', 'Gale', 'Fern', 'Hazel'];
  const standings = order.map((name, i) => ({
    name: nameOf(name), placement: [1, 2, 3, 4, 5, 5, 7, 7][i], flag: flags[name],
  }));
  return {
    type: 'octet:update', tournament: { name: 'Sunday Invitational — Street Fighter 6', state: 'completed' },
    format: 'bracket', bracketType: 'DOUBLE_ELIMINATION', phaseName: 'Top 8', showFlags, sets, standings, groups: [],
  };
}
