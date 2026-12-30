import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm, readdir, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { provider } from './provider.mjs';
import { session } from './session.mjs';
import { ROOT, GUARD_PORT, preflight, startSidecar, stopChild, waitFor } from './test-kit.mjs';

for (const config of ['{invalid', 'null', '{"autoStart":"false"}', '{"showFlags":1}', '{"autoSchedule":"on"}']) {
  test('bad configuration stays unchanged ' + config, async () => {
    await session(async ({ path, send }) => {
      const s = await send('setInterval', '62000');
      assert.equal(s.intervalMs, 62000);
      await delay(120);
      assert.equal(await readFile(path, 'utf8'), config);
      assert.match(s.lastError, /config/i);
      assert.ok(s.storageError);
    }, { config });
  });
}

test('environment key and command values stay out of all saved state and logs', async () => {
  await session(async ({ dir, wire, path, send }) => {
    for (let i = 0; i < 18; i++) wire.command('setInterval', String(31000 + i));
    await wire.status(wire.mark(), s => s.intervalMs === 31017);
    await send('setPhase', 'private-argument');
    await waitFor(async () => {
      try { return JSON.parse(await readFile(path, 'utf8')).phaseName === 'private-argument'; }
      catch { return false; }
    }, 'final serialized update');
    const disk = await readFile(path, 'utf8');
    assert.equal(JSON.parse(disk).pollIntervalMs, 31017);
    assert.ok(!disk.includes('fixture-key-only'));
    const log = await readFile(join(dir, 'octet-sidecar.log'), 'utf8');
    assert.doesNotMatch(log, /fixture-key-only|private-argument/);
    assert.ok(!(await readdir(dir)).some(file => file.endsWith('.tmp')));
  }, { env: { STARTGG_API_KEY: 'fixture-key-only' } });
});

test('a stored key survives local changes when a different environment key is present', async () => {
  await session(async ({ settings, send }) => {
    await send('setInterval', '62000');
    await waitFor(async () => (await settings()).pollIntervalMs === 62000, 'interval');
    assert.equal((await settings()).startggApiKey, 'stored-test-key');
  }, { config: { startggApiKey: 'stored-test-key' }, env: { STARTGG_API_KEY: 'env-test-key' } });
});

async function verdict(proc) {
  for (let i = 0; i < 80 && proc.exitCode === null; i++) await delay(25);
  assert.notEqual(proc.exitCode, null, 'expected the child to exit on its own');
}

const profile = { instanceName: 'Alpha', guardPort: GUARD_PORT };
async function isolated(fn) {
  await preflight();
  const dir = await mkdtemp(join(ROOT, '.octet-test-'));
  const path = join(dir, 'config.json');
  const profileFile = join(dir, 'octet-profile.json');
  await writeFile(profileFile, JSON.stringify(profile));
  await writeFile(path, JSON.stringify({ tournamentUrl: 'stub:platforms/fixtures/stub-result.json', showFlags: true }));
  const peer = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(peer, 'listening');
  const jobs = [];
  function run(options = {}) {
    const proc = startSidecar(path, { OCTET_ALLOW_STUB: '1',
      SB_WS_URL: 'ws://127.0.0.1:' + peer.address().port + '/', ...options });
    jobs.push(proc);
    return proc;
  }
  try {
    await fn({ dir, path, profileFile, peer, run });
  } finally {
    for (const job of jobs) await stopChild(job);
    for (const socket of peer.clients) socket.terminate();
    await new Promise(resolve => peer.close(resolve));
    await rm(dir, { force: true, recursive: true });
  }
}

test('wrong profile on connection and reconnect receives nothing and cannot mutate the owner', async () => {
  await isolated(async ({ peer, path, run }) => {
    const sessions = [];
    let pendingResult;
    const names = ['Bravo', 'Alpha', 'Bravo', 'Alpha'];
    peer.on('connection', socket => {
      const messages = [];
      const name = names[sessions.length];
      const command = { event: { source: 'General', type: 'Custom' },
        data: { type: 'octet:command', command: 'setFlags', value: 'false' } };
      sessions.push({ socket, messages });
      socket.on('message', raw => {
        const m = JSON.parse(raw);
        messages.push(m);
        socket.send(JSON.stringify({ status: 'ok', id: m.id }));
      });
      socket.send(JSON.stringify(command));
      socket.send(JSON.stringify({ request: 'Hello', info: { name } }));
      if (name === 'Bravo') socket.send(JSON.stringify(command));
    });
    run();
    for (let i = 0; i < names.length; i++) {
      await waitFor(() => sessions[i], 'profile connection ' + i);
      const { socket, messages } = sessions[i];
      if (names[i] === 'Bravo') {
        await delay(180);
        assert.equal(messages.length, 0);
        assert.equal(JSON.parse(await readFile(path, 'utf8')).showFlags, true);
      } else {
        await waitFor(() => messages.some(m => m.action), 'owner action');
        assert.equal(messages[0].request, 'Subscribe');
        if (!pendingResult) {
          const first = messages.find(m => m.action?.name === 'Octet Command');
          assert.equal(JSON.parse(first.args.value).showFlags, true);
          socket.send(JSON.stringify({ event: { source: 'General', type: 'Custom' },
            data: { type: 'octet:command', command: 'pollNow' } }));
        }
        const pushed = await waitFor(() => messages.find(m => m.action?.name === 'Octet Push'), 'pending result');
        if (pendingResult) assert.equal(pushed.args.octetPayload, pendingResult);
        pendingResult = pushed.args.octetPayload;
        assert.ok(JSON.parse(pendingResult).standings.length);
      }
      socket.terminate();
    }
  });
});

test('automatic handoff preserves an unacknowledged result until its owner returns', async () => {
  await isolated(async ({ peer, profileFile, run }) => {
    await writeFile(profileFile, JSON.stringify({ ...profile, exitOnMismatch: true }));
    const copies = [], wrong = [];
    let count = 0;
    peer.on('connection', socket => {
      const n = count++;
      socket.on('message', raw => {
        if (n === 1) return wrong.push(raw);
        const m = JSON.parse(raw);
        socket.send(JSON.stringify({ status: 'ok', id: m.id }));
        if (!n && m.request === 'Subscribe') {
          socket.send(JSON.stringify({ event: { source: 'General', type: 'Custom' },
            data: { type: 'octet:command', command: 'pollNow' } }));
        }
        if (m.action?.name === 'Octet Push') {
          copies.push(m.args.octetPayload);
          if (!n) socket.close();
        }
      });
      socket.send(JSON.stringify({ request: 'Hello', info: { name: n === 1 ? 'Bravo' : 'Alpha' } }));
    });
    run();
    await waitFor(() => copies.length === 2, 'redelivery to owner', 11000);
    assert.equal(copies[0], copies[1]);
    assert.deepEqual(wrong, []);
  });
});

test('silent peer cannot trigger subscriptions and a duplicate launcher cannot take ownership', async () => {
  await isolated(async ({ run, peer, dir }) => {
    const path = join(dir, 'octet-sidecar.log');
    await writeFile(path, 'x'.repeat(1100000));
    const received = [];
    peer.on('connection', socket => socket.on('message', m => received.push(m)));
    run();
    await waitFor(() => peer.clients.size === 1, 'silent peer');
    const duplicate = run();
    await verdict(duplicate);
    assert.equal(peer.clients.size, 1);
    assert.equal(received.length, 0);
    assert.ok((await stat(path)).size < 1048576);
    assert.match(await readFile(path, 'utf8'), /already|guard/i);
  });
});

test('unreadable config stays untouched and is reported to the owner', async () => {
  await isolated(async ({ path, peer, run }) => {
    await rm(path);
    await mkdir(path);
    let status;
    peer.on('connection', socket => {
      socket.on('message', data => {
        const m = JSON.parse(data);
        socket.send(JSON.stringify({ status: 'ok', id: m.id }));
        if (m.args?.command === '__status') status = JSON.parse(m.args.value);
      });
      socket.send(JSON.stringify({ request: 'Hello', info: { name: 'Alpha' } }));
    });
    run();
    await waitFor(() => status, 'recovery status');
    assert.ok(status.storageError);
    assert.ok((await stat(path)).isDirectory());
  });
});

test('invalid, conflicting or missing profile prevents startup before any connection', async () => {
  await isolated(async ({ profileFile, run, peer }) => {
    for (const input of [null, {}, { ...profile, guardPort: 1 }, { ...profile, guardPort: GUARD_PORT + 1 }, { ...profile, sbPort: 'bad' },
      { ...profile, exitOnMismatch: 'false' }, { ...profile, allowEnvKey: 1 }]) {
      if (input === null) await rm(profileFile);
      else await writeFile(profileFile, JSON.stringify(input));
      const helper = run();
      await verdict(helper);
      await stopChild(helper);
      assert.equal(peer.clients.size, 0);
      assert.notEqual(helper.exitCode, 0);
    }
  });
});

test('interrupted replace preserves the original, reports failure and later saves recover', async () => {
  await session(async ({ path, dir, wire, settings, send }) => {
    const before = await readFile(path, 'utf8');
    const at = wire.command('setInterval', '44000');
    const error = await wire.status(at, s => !!s.storageError, 1500);
    assert.equal(error.intervalMs, 44000);
    assert.equal(await readFile(path, 'utf8'), before);
    assert.ok(!(await readdir(dir)).some(f => f.endsWith('.tmp')));
    assert.doesNotMatch(error.storageError, /fixture-key/);
    await send('setInterval', '55000', s => !s.storageError);
    await waitFor(async () => (await settings()).pollIntervalMs === 55000, 'next successful replace');
  }, { execArgv: ['--require', './tools/interrupt-save.cjs'] });
});

for (const next of ['https://www.start.gg/tournament/test/event/b', '']) {
  test('repeating a ' + (next ? 'selection' : 'clear') + ' retries an interrupted save and survives restart', async () => {
    const old = 'https://www.start.gg/tournament/test/event/a';
    await session(async ({ wire, helper, path, settings, send }) => {
      const failed = await send('setUrl', next, s => !!s.storageError);
      assert.equal(failed.url, next || null);
      assert.equal((await settings()).tournamentUrl, old);
      const at = wire.mark();
      await send('setUrl', next, s => !s.storageError, 2000);
      const saved = await settings();
      assert.equal(saved.tournamentUrl, next || null);
      assert.equal(saved.autoStart, false);
      if (next) assert.ok(!wire.events.slice(at).some(m => m.type === 'octet:update'));
      await stopChild(helper);
      const mark = wire.mark();
      const restarted = startSidecar(path);
      try {
        const fresh = await wire.status(mark);
        assert.equal(fresh.url, next || null);
        assert.equal(fresh.polling, false);
        assert.equal(fresh.storageError, '');
      } finally { await stopChild(restarted); }
    }, { config: { tournamentUrl: old }, execArgv: ['--require', './tools/interrupt-save.cjs'] });
  });
}

test('missing settings seed safe defaults only after the profile is valid', async () => {
  await isolated(async ({ path, run }) => {
    await rm(path);
    run();
    await waitFor(async () => {
      try { return JSON.parse(await readFile(path, 'utf8')).autoStart === false; }
      catch { return false; }
    }, 'default settings');
  });
});

test('remote error details never reach diagnostics or the local log', async () => {
  const api = await provider(() => ({ errors: [{ message: 'private-argument fixture-key-only secret-provider-body' }] }));
  try {
    await session(async ({ dir, send }) => {
      const status = await send('pollNow', undefined, s => s.lastError);
      assert.doesNotMatch(JSON.stringify(status), /private-argument|fixture-key-only|secret-provider-body/);
      assert.doesNotMatch(await readFile(join(dir, 'octet-sidecar.log'), 'utf8'), /private-argument|fixture-key-only|secret-provider-body/);
    }, { config: { tournamentUrl: 'https://www.start.gg/tournament/test/event/x' },
      env: { STARTGG_API_KEY: 'fixture-key-only' }, api });
  } finally { await api.close(); }
});

test('auto-start waits for an approved peer, including a missing greeting name', async () => {
  await isolated(async ({ path, run, peer }) => {
    const original = JSON.stringify({ tournamentUrl: 'stub:platforms/fixtures/stub-result.json', autoStart: true });
    await writeFile(path, original);
    let contacted = false;
    const sent = [];
    peer.on('connection', socket => {
      contacted = true;
      socket.on('message', d => sent.push(d));
      socket.send(JSON.stringify({ request: 'Hello', info: {} }));
    });
    run();
    await waitFor(() => contacted, 'greeting');
    await delay(350);
    assert.deepEqual(sent, []);
    assert.equal(await readFile(path, 'utf8'), original);
  });
});

test('the same profile can restart cleanly with its own saved settings and guard', async () => {
  await isolated(async ({ path, peer, run }) => {
    const statuses = [];
    await writeFile(path, JSON.stringify({ showFlags: true }));
    peer.on('connection', socket => {
      socket.on('message', raw => {
        const m = JSON.parse(raw);
        socket.send(JSON.stringify({ id: m.id, status: 'ok' }));
        if (m.args?.command === '__status') statuses.push(JSON.parse(m.args.value));
      });
      socket.send(JSON.stringify({ request: 'Hello', info: { name: 'Alpha' } }));
    });
    const first = run();
    await waitFor(() => statuses.length, 'initial status');
    assert.equal(statuses[0].showFlags, true);
    const only = [...peer.clients][0];
    only.send(JSON.stringify({ event: { source: 'General', type: 'Custom' },
      data: { type: 'octet:command', command: 'setFlags', value: false } }));
    await waitFor(async () => JSON.parse(await readFile(path, 'utf8')).showFlags === false, 'saved flags');
    await stopChild(first);
    await waitFor(() => peer.clients.size === 0, 'release first connection');
    statuses.length = 0;
    run();
    await waitFor(() => statuses.length, 'restart status');
    assert.equal(peer.clients.size, 1);
    assert.equal(statuses[0].showFlags, false);
  });
});

test('an automatic launcher releases its guard on a named profile switch without sending to the other bot', async () => {
  await isolated(async ({ peer, path, profileFile, run }) => {
    await writeFile(profileFile, JSON.stringify({ ...profile, exitOnMismatch: true }));
    const original = await readFile(path, 'utf8');
    const sent = [];
    let first = true;
    peer.on('connection', socket => {
      const owner = first;
      first = false;
      socket.on('message', raw => {
        if (!owner) return sent.push(raw);
        const m = JSON.parse(raw);
        socket.send(JSON.stringify({ status: 'ok', id: m.id }));
        if (m.args?.command === '__status') socket.close();
      });
      socket.send(JSON.stringify({ request: 'Hello', info: { name: owner ? 'Alpha' : 'Bravo' } }));
    });
    const helper = run();
    await waitFor(() => !first, 'initial connection');
    await Promise.race([once(helper, 'exit'), delay(5500, null, { ref: false })]);
    await verdict(helper);
    assert.equal(helper.exitCode, 0);
    assert.deepEqual(sent, []);
    assert.equal(await readFile(path, 'utf8'), original);
  });
});

test('a shared workstation can opt out of the inherited provider key per profile', async () => {
  const api = await provider(() => ({ status: 401 }));
  try {
    await session(async ({ send }) => {
      const status = await send('pollNow', undefined, s => s.lastError);
      assert.match(status.lastError, /start\.gg 401/);
      assert.equal(api.calls.length, 1);
    }, { profile: { allowEnvKey: false }, config: { tournamentUrl: 'https://www.start.gg/tournament/test/event/one' },
      env: { STARTGG_API_KEY: 'fixture-key-only' }, api });
  } finally { await api.close(); }
});
