/**
 * Search-engine indexing of a deployment (owner request 2026-12-08: no Preview may ever be indexed).
 *
 * Two independent layers, so that neither alone has to be right:
 * 1. Build-time: a Vercel deployment that is not Production (VERCEL=1 and VERCEL_ENV ≠ production — every
 *    Preview, whatever its alias or temporary URL) gets `<meta name="robots" content="noindex, nofollow">` on
 *    every page and `X-Robots-Tag: noindex, nofollow` on every response.
 * 2. Request-time (next.config.ts): any host other than the canonical one (www.italianrainforest.org) gets
 *    `X-Robots-Tag: noindex, nofollow` — this also covers the *.vercel.app URLs of Production deployments.
 *
 * The canonical Production host is unchanged: no header, the pages' own robots metadata.
 * robots.txt keeps `Allow: /` everywhere: a crawler blocked by robots.txt could never read the noindex.
 * Imported by next.config.ts: no path aliases, no server-only imports.
 */

type Env = Record<string, string | undefined>;

export const NOINDEX_VALUE = 'noindex, nofollow';
export const NOINDEX_ROBOTS = { index: false, follow: false } as const;

const DEFAULT_SITE_URL = 'https://www.italianrainforest.org';

/** True on every Vercel deployment that is not Production (Preview, development builds on Vercel). */
export function isNonProductionDeployment(env: Env = process.env): boolean {
  return env.VERCEL?.trim() === '1' && env.VERCEL_ENV?.trim() !== 'production';
}

/** The page robots metadata for this deployment: forced noindex outside Production, else the page's own. */
export function robotsFor<T extends { index?: boolean; follow?: boolean }>(robots: T, env: Env = process.env): T | typeof NOINDEX_ROBOTS {
  return isNonProductionDeployment(env) ? NOINDEX_ROBOTS : robots;
}

/** Hostname of the canonical site (www.italianrainforest.org unless NEXT_PUBLIC_SITE_URL says otherwise). */
export function canonicalHost(env: Env = process.env): string {
  return new URL((env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim()).hostname.toLowerCase();
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** next.config.ts headers() rule adding X-Robots-Tag where indexing is not allowed. */
export function noindexHeaderRule(env: Env = process.env) {
  const header = { key: 'X-Robots-Tag', value: NOINDEX_VALUE };
  if (isNonProductionDeployment(env)) return { source: '/:path*', headers: [header] };
  // Next anchors the value (^…$) and compares it with the request hostname, port removed.
  return { source: '/:path*', missing: [{ type: 'host' as const, value: escapeRegex(canonicalHost(env)) }], headers: [header] };
}
