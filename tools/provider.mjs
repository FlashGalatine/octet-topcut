import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

// Each test supplies replies for real GraphQL envelopes on an ephemeral loopback port.
export async function provider(reply) {
  const calls = [];
  const agents = new Set();
  const server = createServer(async (req, res) => {
    try {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const envelope = JSON.parse(raw);
      const web = Array.isArray(envelope);
      const request = web ? envelope[0] : envelope;
      calls.push(request);
      agents.add(req.headers['user-agent']);
      const result = await reply(request, calls.length);
      const { status = 200, headers = {}, wait = 0, bodyWait = 0, data, errors } = result;
      if (wait) await delay(wait);
      const response = { data, errors };
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.flushHeaders();
      if (bodyWait) await delay(bodyWait);
      res.end(JSON.stringify(web ? [response] : response));
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  return {
    calls, agents, endpoint,
    async close() {
      const done = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await done;
    },
  };
}
