import registry from '../../../../content/shortlinks.json';
import { onShortLinkHit, resolveShortLink, type ShortLinkRegistry } from '@/lib/shortlinks';

/**
 * Native short links: /r/<slug> → 307 to an internal page (registry content/shortlinks.json, bundled at
 * build). The Location is a RELATIVE path checked against the allowlist, so the redirect never leaves the
 * visitor's domain and never loops. Nothing is recorded (no cookie, no IP, no analytics).
 * Rules: src/lib/shortlinks.ts · docs/native-url-shortener.md.
 */
const REG = registry as ShortLinkRegistry;
const HEADERS = {
  'cache-control': 'no-store',
  vary: 'Accept-Language',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-content-type-options': 'nosniff',
};

const NOT_FOUND = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link non trovato — Italian Rainforest</title></head>
<body style="margin:0;font-family:Roboto,Arial,sans-serif;background:#f3f6fd;color:#14304f;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px">
<main><h1 style="font-size:24px">Link non trovato · Link not found</h1><p>Questo link breve non esiste. · This short link does not exist.</p>
<p><a href="/" style="color:#4b61d1;font-weight:bold">Italian Rainforest</a></p></main></body></html>`;

export function GET(req: Request, ctx: RouteContext<'/r/[slug]'>) {
  return handle(req, ctx);
}
export function HEAD(req: Request, ctx: RouteContext<'/r/[slug]'>) {
  return handle(req, ctx, true);
}

async function handle(req: Request, ctx: RouteContext<'/r/[slug]'>, head = false) {
  const { slug } = await ctx.params;
  const target = resolveShortLink(REG, slug, req.headers.get('accept-language'));
  if (!target)
    return new Response(head ? null : NOT_FOUND, { status: 404, headers: { ...HEADERS, 'content-type': 'text/html; charset=utf-8' } });
  onShortLinkHit(slug); // no-op today: extension point for a future aggregated count
  return new Response(null, { status: 307, headers: { ...HEADERS, location: target } });
}
