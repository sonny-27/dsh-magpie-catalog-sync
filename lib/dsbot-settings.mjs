import fs from 'node:fs';
import path from 'node:path';

const ASSET = '/api/magpie-subscription-dsbot-ui';
const SCRIPT = `<script defer src=".${ASSET}"></script>`;

export function installDsBotSettings(ctx, profileDir) {
  const profileManifest = path.join(profileDir, 'package.json');
  if (!fs.existsSync(profileManifest)) return;
  const profile = JSON.parse(fs.readFileSync(profileManifest, 'utf8'));
  if (!profile.dsh?.profile?.bundles?.includes('dsbot-engine')) return;

  const server = ctx.webServer;
  if (typeof server?.responderFor !== 'function') return;
  const script = fs.readFileSync(new URL('../dsbot-client.js', import.meta.url));
  ctx.effect(() => ctx.connection.fetch.register({
    path: ASSET,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: () => new Response(script, { headers: {
      'content-type': 'text/javascript; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    } }),
  }), 'magpie-subscription:dsbot-ui-script');

  // The standalone engine's fallback serves a static index, so DSH's index
  // injection lifecycle is not called over HTTP. Delegate the original root
  // request to that same fallback to keep its authentication and redirects.
  ctx.effect(() => server.register({
    kind: 'exact',
    path: '/',
    resource: async (request, peer) => {
      const responder = server.responderFor('/index.html');
      if (typeof responder?.resource !== 'function') return new Response(null, { status: 404 });
      const response = await responder.resource(request, peer);
      if (request.method !== 'GET' || response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) return response;
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('etag');
      const body = (await response.text()).replace(/<\/head\s*>/i, match => SCRIPT + match);
      return new Response(body, { status: response.status, headers });
    },
  }), 'magpie-subscription:dsbot-settings-entry');
}
