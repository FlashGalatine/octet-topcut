// One deadline includes every async operation inside work, including body reads.
// Propagate parent cancellation to active IO, and release a stalled provider even
// if it ignores its signal. A late outcome cannot settle this race a second time.
export async function bounded(parent, ms, message, work) {
  const controller = new AbortController();
  const abort = () => controller.abort(parent.reason);
  if (parent?.aborted) throw parent.reason;
  parent?.addEventListener('abort', abort, { once: true });
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(new Error(message)), ms);
  const cancelled = new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  try {
    return await Promise.race([cancelled, work(signal)]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', abort);
  }
}
