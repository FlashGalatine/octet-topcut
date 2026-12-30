// The display and dock keep separate replay cursors. Validate the complete
// candidate before advancing either one, including an explicit selection clear.
window.octetValidUpdate = function (model) {
  const object = item => item !== null && typeof item === 'object' && !Array.isArray(item);
  const text = value => value == null || typeof value === 'string';
  const points = n => n == null || (Number.isSafeInteger(n) && n >= 0);
  const row = item => object(item) && Number.isSafeInteger(item.placement) && item.placement > 0 &&
    typeof item.name === 'string' && item.name.trim() && text(item.flag) && points(item.wins) && points(item.losses);
  const side = player => player == null ||
    (object(player) && text(player.name) && text(player.flag) && points(player.score));
  const set = match => object(match) && side(match.p1) && side(match.p2) && text(match.roundText) &&
    (match.round == null || Number.isSafeInteger(match.round)) &&
    (model.format !== 'bracket' || !!match.round || /grand final/i.test(match.roundText)) &&
    (match.winner == null || [0, 1, 2].includes(match.winner)) &&
    (match.state == null || ['upcoming', 'in_progress', 'completed'].includes(match.state));
  // A completed draw cannot consist solely of resets hidden by the renderer.
  const unusedReset = match => /grand final.*reset/i.test(match.roundText) && match.state === 'upcoming' &&
    !match.winner && match.p1?.score == null && match.p2?.score == null;
  const group = g => object(g) && text(g.label) && Array.isArray(g.standings) && g.standings.every(row);
  return object(model) && model.type === 'octet:update' && text(model.format) && text(model.phaseName) &&
    (model.tournament === null || (object(model.tournament) && text(model.tournament.name))) &&
    (model.showFlags === undefined || typeof model.showFlags === 'boolean') &&
    Array.isArray(model.standings) && model.standings.every(row) &&
    (model.sets === undefined || (Array.isArray(model.sets) && model.sets.every(set))) &&
    !(model.format === 'bracket' && model.tournament?.state === 'completed' &&
      model.sets?.length && model.sets.every(unusedReset)) &&
    (model.groups === undefined || (Array.isArray(model.groups) && model.groups.every(group)));
};

window.octetUpdateOrder = function () {
  let selected = null;
  let latest = null;
  return function accept(update, commit = true) {
    const epoch = Date.parse(update.selectedAt);
    const time = Date.parse(update.generatedAt);
    if (selected !== null && (!Number.isFinite(epoch) || epoch < selected)) return false;
    const changed = Number.isFinite(epoch) && (selected === null || epoch > selected);
    if (!Number.isFinite(time)) return !changed && latest === null;
    if (!changed && latest !== null && time < latest) return false;
    if (commit) {
      if (changed) selected = epoch;
      latest = time;
    }
    return true;
  };
};
