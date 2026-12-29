// In the isolated deadline tests only, compress the two long timeouts.
const schedule = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) =>
  schedule(fn, ms === 10000 ? 850 : ms === 45000 ? 1200 : ms, ...args);
