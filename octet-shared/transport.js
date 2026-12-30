// Shared WebSocket client for the scene and the dock. Wait for the correct
// local bot and a subscription receipt before any sync or commands.
(() => {
  'use strict';

  function settings() {
    const q = new URLSearchParams(location.search);
    const number = value => /^\d+$/.test(value) && +value > 0 && +value <= 65535;
    const port = q.get('sbport');
    const name = q.get('instance');
    if (q.getAll('sbport').length > 1 || (port !== null && !number(port)) ||
        q.getAll('instance').length > 1 || (name !== null && !name.trim())) return null;
    const override = window.__SB_WS_URL;
    if (override === undefined) return { url: 'ws://127.0.0.1:' + (port === null ? 8080 : +port) + '/', name };
    if (typeof override !== 'string') return null;
    const match = /^ws:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?\/?$/i.exec(override);
    if (!match || !number(match[2] ?? '80') || (port !== null && +port !== +(match[2] ?? '80'))) return null;
    return { url: override, name };
  }

  window.octetConnect = function ({ connection, ready, data, receipt, failure }) {
    const target = settings();
    const pending = new Map();
    let active = null;
    let nextId = 0;
    let reconnect = 2000;
    const debug = window.__SB_DEBUG || new URLSearchParams(location.search).get('sbdebug') === '1';

    function state(online, message) {
      if (debug) console.log('[octet]', message);
      connection(online, message);
    }

    function action(name, args = {}) {
      if (active?.readyState !== 1) {
        failure?.('Offline. The command was not sent.', name, args);
        return false;
      }
      const id = String(++nextId);
      try {
        active.send(JSON.stringify({ request: 'DoAction', id, action: { name }, args }));
      } catch {
        failure?.('Disconnected. The command was not sent.', name, args);
        return false;
      }
      const timeout = setTimeout(() => {
        pending.delete(id);
        failure?.('No receipt for ' + name + '. Check Streamer.bot.', name, args);
      }, 2200);
      pending.set(id, { name, args, timeout });
      return true;
    }

    function acknowledge(message) {
      const item = pending.get(message.id);
      if (!item) return;
      pending.delete(message.id);
      clearTimeout(item.timeout);
      if (message.status === 'ok') {
        receipt?.(message.args?.queueName ?? message.queueName, item.name, item.args);
      } else {
        const missing = /not found|unknown action|does not exist/i.test(String(message.error));
        failure?.(item.name + (missing ? ' not found. Check the action name.' : ' refused by Streamer.bot.'),
          item.name, item.args);
      }
    }

    function connect() {
      let ws;
      try { ws = new WebSocket(target.url); }
      catch { return state(false, 'Invalid local WebSocket address. Check the source settings.'); }
      let subscription = null;
      let reason = '';
      function close(message) {
        reason = message;
        ws.close();
      }
      const timeout = setTimeout(() => close('No greeting or subscription reply.'), 5000);
      ws.onmessage = event => {
        if (reason) return;
        let m;
        try { m = JSON.parse(event.data); } catch { return; }
        if (m?.request === 'Hello') {
          const name = m.info?.name;
          if (subscription || typeof name !== 'string' || !name.trim() || (target.name && name !== target.name)) {
            return close('Wrong Streamer.bot instance. Check the profile.');
          }
          // Legacy links without an explicit name pin the first peer for reconnects.
          target.name = name;
          subscription = String(++nextId);
          ws.send(JSON.stringify({ request: 'Subscribe', id: subscription, events: { general: ['Custom'] } }));
          return;
        }
        if (active !== ws) {
          if (!subscription || m?.id !== subscription || m.event) return;
          if (m.status !== 'ok') return close('Subscription refused.');
          clearTimeout(timeout);
          active = ws;
          reconnect = 2000;
          state(true, 'Connected to ' + target.name);
          ready();
          return;
        }
        if (m?.id && !m.event) return acknowledge(m);
        if (m?.event?.source !== 'General' || m.event.type !== 'Custom') return;
        let detail = m.data;
        if (typeof detail === 'string') {
          try { detail = JSON.parse(detail); } catch { return; }
        }
        if (typeof detail?.type === 'string') data(detail);
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        active = null;
        for (const item of pending.values()) clearTimeout(item.timeout);
        pending.clear();
        state(false, (reason || 'Disconnected from Streamer.bot.') + ' Retrying…');
        setTimeout(connect, reconnect);
        reconnect = Math.min(15000, reconnect * 1.5);
      };
    }

    if (target) {
      state(false, 'Connecting to Streamer.bot…');
      connect();
    } else state(false, 'Invalid local connection settings. Check sbport and instance.');
    return { action };
  };
})();
