// Scene relay. Validate before advancing the replay cursor. A failed renderer
// can veto a candidate without changing the last good picture.
(() => {
  'use strict';
  const sync = typeof window.__SB_SYNC_ACTION === 'string' ? window.__SB_SYNC_ACTION : 'Octet Push';
  const accept = window.octetUpdateOrder();
  const client = window.octetConnect({
    connection(online) { document.body.classList.toggle('offline', !online); },
    ready() { if (sync) client.action(sync, { reason: 'overlay-connect' }); },
    data(detail) {
      if (detail.type === 'octet:error') {
        window.dispatchEvent(new CustomEvent('octet:error', { detail }));
        return;
      }
      if (detail.type !== 'octet:update' || !window.octetValidUpdate(detail) || !accept(detail, false)) return;
      if (window.dispatchEvent(new CustomEvent('octet:update', { detail, cancelable: true }))) {
        accept(detail);
        window.__octetLast = detail;
      }
    },
  });
})();
