# Third-party notices

## Libraries

- [ws](https://github.com/websockets/ws) (MIT) is the only production npm dependency.
  The sidecar and the local test tools use it for WebSocket communication.
- [playwright-core](https://github.com/microsoft/playwright) (Apache-2.0) is a locked
  development dependency. `npm ci` installs it for browser tests and screenshots.
  `npm ci --omit=dev` excludes it from the production installation. Supply Edge,
  Chrome or a compatible Chromium separately.

The country-to-flag table in [country-codes.js](platforms/country-codes.js)
is adapted from the author's Tally / StreamScoreboard roster importer.

## Tournament data

The [start.gg adapter](platforms/startgg.js) uses the [developer API](https://developer.start.gg/docs/authentication/)
when a token is configured. Without a token it calls the site's undocumented
web endpoint. That route may change or become unavailable. No start.gg code
is bundled. Follow the service's terms and keep credentials and captures private.

The [developer API limits](https://developer.start.gg/docs/rate-limits/) cover
both request frequency and nested object counts. A single poll may need multiple
requests. Octet enforces a local request budget and a minimum recurring interval
of 15 seconds. Other clients may use the same upstream allowance.
