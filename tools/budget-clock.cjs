// Test-only preload for the owned helper. Elapse a full quota window without
// shortening the 10 s request, 45 s poll or normal scheduler deadlines.
const actualNow = Date.now;
const timer = globalThis.setTimeout;
let offset = 0;
Date.now = () => actualNow() + offset;
globalThis.setTimeout = (fn, ms, ...args) => ms > 48000 && ms <= 60000
  ? timer(() => { offset += 61000; fn(...args); }, 750)
  : timer(fn, ms, ...args);
