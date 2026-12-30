// One action at a time. A queue receipt cannot prove that Octet Push ran.
// Keep only the most recent undelivered snapshot and the latest dock status.
export function createDelivery(send, diagnostic) {
  let online = false;
  let active = null;
  let pending = null;
  let status = null;
  let retry = null;
  let attempts = 0;
  let error = '';

  function report(next) {
    if (error === next) return;
    error = next;
    diagnostic(next);
  }

  function release() {
    clearTimeout(active?.timer);
    active = null;
  }

  function fail(reason) {
    const failed = active;
    release();
    if (failed?.payload && !failed.obsolete && !pending) {
      pending = failed.payload;
      attempts++;
      if (attempts <= 3) {
        retry = setTimeout(() => { retry = null; drain(); }, 400 * 2 ** (attempts - 1));
      }
      report(reason + (attempts > 3 ? ' — refresh or reconnect to retry' : ' — retrying'));
    }
    drain();
  }

  function drain() {
    if (!online || active) return;
    let name, args, payload;
    if (pending && !retry && attempts <= 3) {
      payload = pending;
      pending = null;
      name = 'Octet Push';
      args = { octetPayload: JSON.stringify(payload) };
    } else if (status) {
      name = 'Octet Command';
      args = { command: '__status', value: JSON.stringify(status) };
      status = null;
    } else return;
    const id = send(name, args);
    active = { id, payload, queued: false };
    if (!id) return fail('Could not send result');
    active.timer = setTimeout(() => {
      fail(active.queued ? 'Result queued without a broadcast' : 'No action receipt');
    }, 1200);
  }

  return {
    connected() {
      online = true;
      attempts = 0;
      drain();
    },
    disconnected() {
      online = false;
      if (active?.payload && !active.obsolete && !pending) pending = active.payload;
      release();
      clearTimeout(retry);
      retry = status = null;
    },
    discard() {
      // Let any already queued invocation finish before sending its replacement.
      if (active) active.obsolete = true;
      pending = status = null;
      attempts = 0;
      clearTimeout(retry);
      retry = null;
      error = '';
    },
    update(payload) {
      if (active?.payload) active.obsolete = true;
      pending = payload;
      attempts = 0;
      clearTimeout(retry);
      retry = null;
      drain();
    },
    status(snapshot) {
      status = snapshot;
      drain();
    },
    receipt(message) {
      if (!active || message.id !== active.id) return;
      if (message.status !== 'ok') return fail('Streamer.bot refused the action');
      if (active.payload) {
        active.queued = true;
      } else {
        release();
        drain();
      }
    },
    observe(event) {
      if (!active?.payload) return;
      if (event.type === 'octet:error') return fail('Action execution failed');
      if (event.type !== 'octet:update' || Date.parse(event.generatedAt) !== Date.parse(active.payload.generatedAt) ||
          Date.parse(event.selectedAt) !== Date.parse(active.payload.selectedAt)) return;
      const obsolete = active.obsolete;
      release();
      if (!obsolete) {
        attempts = 0;
        report('');
      }
      drain();
    },
    get awaitingResult() { return !!pending || !!(active?.payload && !active.obsolete); },
    get exhausted() { return attempts > 3; },
  };
}
