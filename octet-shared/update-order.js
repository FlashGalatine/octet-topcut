// Independent cursors for the dock and the scene. New helpers timestamp every
// selection (including a clear). Older helpers supply only generatedAt.
window.octetUpdateOrder = function () {
  let selected = null;
  let latest = null;
  return function accept(update) {
    const epoch = Date.parse(update.selectedAt);
    const time = Date.parse(update.generatedAt);
    if (selected !== null && (!Number.isFinite(epoch) || epoch < selected)) return false;
    if (Number.isFinite(epoch) && (selected === null || epoch > selected)) {
      if (!Number.isFinite(time)) return false;
      selected = epoch;
      latest = null;
    }
    if (!Number.isFinite(time)) return latest === null;
    if (latest !== null && time < latest) return false;
    latest = time;
    return true;
  };
};
