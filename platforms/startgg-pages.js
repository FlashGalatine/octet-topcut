// Keep provider order, including deciding matches. A partial collection must
// never be mistaken for the last page of a completed event.
const MAX_PAGES = 32;

export function validId(id) {
  return (Number.isSafeInteger(id) && id > 0) || (typeof id === 'string' && id.trim() !== '');
}

export function incomplete(label) {
  throw new Error('start.gg: incomplete ' + label + '. Retrying requires a complete response.');
}

export async function readPages(label, read, key = row => row?.id, saved) {
  const rows = new Map();
  let pages = 1;
  let count;
  for (let index = 1; index <= pages; index++) {
    // Re-run the same count, identity and deduplication checks on resume.
    const connection = saved?.[index - 1] ?? await read(index);
    const info = connection?.pageInfo;
    if (!Array.isArray(connection?.nodes) || !Number.isSafeInteger(info?.total) || info.total < 0 ||
        !Number.isSafeInteger(info.totalPages) || info.totalPages < 0 ||
        (info.page !== undefined && info.page !== index)) incomplete(label);
    if (index === 1) {
      count = info.total;
      pages = info.totalPages;
      if (pages > MAX_PAGES) throw new Error('start.gg: ' + label + ' exceeded the page limit');
    }
    if (count !== info.total || pages !== info.totalPages ||
        (count > 0 && (!pages || !connection.nodes.length)) ||
        (count === 0 && (pages > 1 || connection.nodes.length))) incomplete(label);
    for (const row of connection.nodes) {
      const id = key(row);
      if (!validId(id)) incomplete(label);
      // Map overwrites the value without reordering the original insertion.
      rows.set(String(id), row);
    }
    if (rows.size > count) incomplete(label);
    if (saved) saved[index - 1] = connection;
  }
  if (rows.size !== count) incomplete(label);
  return [...rows.values()];
}

// Count retries as well as pages. Helpers sharing a provider key still share
// its upstream allowance, so honor Retry-After regardless of this local budget.
export function requestBudget(max = 72) {
  const starts = [];
  return function reserve(now = Date.now()) {
    while (starts.length && starts[0] <= now - 60000) starts.shift();
    if (starts.length >= max) {
      const error = new Error('start.gg local request limit reached');
      error.retryAt = starts[0] + 60000;
      // A continuation refetches the event. Wait for a full window so
      // that single request cannot consume the only available slot.
      error.resumeAt = starts.at(-1) + 60000;
      throw error;
    }
    starts.push(now);
  };
}
