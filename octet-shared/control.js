// Confirm settings from sidecar status. A socket receipt means an action was
// queued, and cannot by itself confirm a setting or a healthy poller.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const accept = window.octetUpdateOrder();
  const issues = { action: '', push: '', probe: '', result: '', server: '' };
  let online = false;
  let latest = 0;
  let last = null;
  let missed = 0;
  let probe = null;

  function issue(key, message) {
    issues[key] = message;
    $('err').textContent = Object.values(issues).filter(Boolean).join(' ');
  }

  function bold(value) {
    const node = document.createElement('b');
    node.textContent = String(value);
    return node;
  }

  function editor(id, button, command) {
    const field = $(id);
    const hint = $(id + 'State');
    let confirmed = '';
    let dirty = false;
    // A lost receipt or connection leaves the outcome uncertain. Retain
    // the submitted text until a status confirms it or the user edits again.
    let submitted = null;
    let pending = false;
    function display() {
      hint.textContent = pending ? 'Pending confirmation' : dirty ? 'Unsaved · Esc to revert' : '';
      field.classList.toggle('edited', dirty || pending);
    }
    field.oninput = () => {
      submitted = null;
      pending = false;
      dirty = true;
      display();
    };
    function submit() {
      const value = field.value.trim();
      if (send(command, value)) {
        dirty = dirty || value !== confirmed;
        submitted = dirty ? value : null;
        pending = dirty;
      }
      display();
    }
    field.onkeydown = event => {
      if (event.key === 'Escape') {
        submitted = null;
        pending = false;
        dirty = false;
        field.value = confirmed;
        display();
      } else if (event.key === 'Enter') submit();
    };
    $(button).onclick = submit;
    return {
      confirm(value) {
        confirmed = value ?? '';
        if (submitted !== null && submitted === confirmed) {
          submitted = null;
          pending = false;
          dirty = false;
        }
        if (!dirty) field.value = confirmed;
        display();
      },
      interrupt(value) {
        if (value !== undefined && value !== submitted) return;
        pending = false;
        display();
      },
    };
  }

  const url = editor('url', 'setUrl', 'setUrl');
  const phase = editor('phase', 'setPhase', 'setPhase');

  function switches(status) {
    if (!status) return;
    if (status.format) $('format').value = status.format;
    if (typeof status.showFlags === 'boolean') $('flags').checked = status.showFlags;
    if (typeof status.auto?.enabled === 'boolean') $('autosched').checked = status.auto.enabled;
    if (status.intervalMs && document.activeElement !== $('interval')) $('interval').value = status.intervalMs / 1000;
  }

  function reject(message, args = {}) {
    if (args.command === 'setUrl') url.interrupt(args.value);
    if (args.command === 'setPhase') phase.interrupt(args.value);
    switches(last);
    issue('action', message);
  }

  function onStatus(s) {
    if (!s || typeof s !== 'object') return;
    const at = Date.parse(s.statusAt);
    if (Number.isFinite(at)) {
      if (at < latest) return;
      latest = at;
    }
    last = s;
    issue('probe', '');
    missed = 0;
    probe = null;
    document.body.classList.remove('no-sidecar');
    const auto = s.auto || {};
    const waiting = s.polling && auto.waitingUntil;
    const pill = document.createElement('span');
    pill.className = 'pill ' + (s.polling ? 'on' : 'off');
    pill.textContent = waiting ? 'WAITING' : s.polling ? 'POLLING' : 'STOPPED';
    const line = $('status');
    line.replaceChildren(pill);
    if (s.continuingAt) {
      line.append(' continuing at ' + new Date(s.continuingAt).toLocaleTimeString());
    } else if (waiting) {
      line.append(' next poll ' + new Date(auto.waitingUntil).toLocaleTimeString());
      if (auto.startAt) line.append(' (starts ' + new Date(auto.startAt).toLocaleString() + ')');
    } else if (auto.stopped === 'completed') line.append(' event complete');
    line.append(' · platform ', bold(s.platform || '—'), ' · format ', bold(s.resolvedFormat || s.format || '—'));
    const resolved = 'resolvedPhase' in s ? s.resolvedPhase : s.phaseName;
    if (resolved) line.append(' · phase ', bold(resolved));
    if (s.lastPollAt) line.append(' · last poll ' + new Date(s.lastPollAt).toLocaleTimeString());

    if (s.commandError) {
      url.interrupt();
      phase.interrupt();
    }
    if ('url' in s) url.confirm(s.url);
    if ('configuredPhase' in s) phase.confirm(s.configuredPhase);
    switches(s);
    const warnings = [s.selectionPending && 'Selection pending.', s.phaseWarning, s.lastError, s.storageError, s.deliveryError];
    issue('server', [...new Set(warnings.filter(Boolean))].join(' '));
  }

  function preview(p) {
    if (!window.octetValidUpdate(p)) return issue('result', 'Invalid result. Showing the last good view.');
    if (!accept(p)) return;
    issue('result', '');
    issue('push', '');
    $('preview').replaceChildren('format ', bold(p.format || '—'), ' · ', p.tournament?.name || '(no tournament)',
      ' · ' + p.standings.length + ' placements', ' · ' + (p.sets?.length || 0) + ' sets');
    if (p.standings[0]) $('preview').append(' · leader ', bold(p.standings[0].name));
  }

  function incoming(d) {
    if (d.type === 'octet:error') {
      if (d.message === 'Octet Push failed') return issue('push', d.message);
      // Older command broadcasts carry no field identifier. Keep both
      // submissions available for the next authoritative status.
      url.interrupt();
      phase.interrupt();
      return reject('Action execution failed. ' + String(d.message || ''));
    }
    if (d.type === 'octet:update') return preview(d);
    if (d.type !== 'octet:command') return;
    if (d.command === '__status') {
      let status;
      try { status = JSON.parse(d.value); } catch { return issue('server', 'Invalid sidecar status.'); }
      onStatus(status);
    } else if (d.command === 'status' && probe) probe.echo = true;
  }

  function send(command, value) {
    if (command !== 'status') issue('action', '');
    const args = value === undefined ? { command } : { command, value };
    return client.action('Octet Command', args);
  }

  function heartbeat() {
    if (!online) return;
    if (probe) {
      if (probe.echo) {
        missed++;
        if (missed >= 2) document.body.classList.add('no-sidecar');
      } else {
        missed = 0;
        document.body.classList.remove('no-sidecar');
        if (probe.queued) issue('probe', 'Octet Command queued without a broadcast. Check the compiled action and queue.');
      }
    }
    probe = { queued: false, echo: false };
    send('status');
  }

  const client = window.octetConnect({
    connection(ok, message) {
      online = ok;
      $('connection').textContent = message;
      $('connection').classList.toggle('online', ok);
      if (!ok) {
        probe = null;
        missed = latest = 0;
        issue('probe', '');
        document.body.classList.remove('no-sidecar');
        url.interrupt();
        phase.interrupt();
        switches(last);
      }
    },
    ready() {
      issue('action', '');
      $('queue').textContent = '';
      client.action('Octet Push', { reason: 'control-connect' });
      heartbeat();
    },
    receipt(queue, name, args) {
      if (queue === 'Default') $('queue').textContent = 'Default queue detected. Move both Octet actions to one blocking queue.';
      if (args.command === 'status' && probe) probe.queued = true;
    },
    failure(message, name, args) {
      if (name === 'Octet Push') return issue('push', message);
      if (args.command === 'status') probe = null;
      reject(message, args);
    },
    data: incoming,
  });

  for (const cmd of ['start', 'stop', 'pollNow']) $(cmd).onclick = () => send(cmd);
  $('format').onchange = () => send('setFormat', $('format').value);
  $('flags').onchange = () => send('setFlags', $('flags').checked);
  $('autosched').onchange = () => send('setAutoSchedule', $('autosched').checked);
  $('interval').onchange = () => {
    const milliseconds = Number($('interval').value) * 1000;
    if (!Number.isSafeInteger(milliseconds) || milliseconds < 15000 || milliseconds > 3600000) {
      $('interval').value = last?.intervalMs / 1000 || 30;
      return reject('Choose a polling interval from 15 to 3600 seconds.');
    }
    send('setInterval', String(milliseconds));
  };
  setInterval(heartbeat, 4000);
})();
