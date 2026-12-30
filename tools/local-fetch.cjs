// Loaded only by test processes. No provider request may escape the test host.
const origin = process.env.OCTET_TEST_PROVIDER;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('Local provider required');
const realFetch = globalThis.fetch;
globalThis.fetch = (_url, options) => realFetch(origin, { ...options, redirect: 'error' });
