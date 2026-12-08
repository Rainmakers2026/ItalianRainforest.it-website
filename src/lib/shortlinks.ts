/**
 * Native URL shortener of Italian Rainforest: https://www.italianrainforest.org/r/<slug>.
 * No external service, no database, no API key, no DNS change. Full text: docs/native-url-shortener.md.
 *
 * - Registry: content/shortlinks.json, versioned in Git, bundled at build time by
 *   src/app/r/[slug]/route.ts (a new or changed link goes online only with an authorised deploy).
 * - Destinations are INTERNAL PATHS ONLY (allowlist below), never a URL with a host: the redirect is
 *   relative, so it can never leave the domain the visitor is on (no open redirect, no localhost or
 *   Preview target in Production) and never points back to /r/ (no loop).
 * - Locale-neutral destinations ("/news/radar-2026-12", "/#map") get the visitor's language
 *   (Accept-Language, same rule as the proxy); "/it/…" / "/en/…" are fixed.
 * - 307 (temporary): destinations may change; the slug stays. Unknown slug → 404.
 * - Channel variants "<slug>-<channel>" carry UTM parameters; the main slug carries none.
 * - Links verified in Production are DISTRIBUTED: their destination is locked (change only with the
 *   owner's explicit authorisation, recorded in `history`). Slugs are never deleted or reused.
 * - Privacy: nothing is recorded on a click (no cookie, no IP, no analytics). `onShortLinkHit` is the
 *   one place where a future aggregated counter would go — today it does nothing.
 */
import { LOCALES, type Locale } from './i18n/config';
import { preferredLocale } from './i18n/negotiate';

export const SHORT_BASE_URL = 'https://www.italianrainforest.org';
export const PRODUCTION_HOSTS = ['italianrainforest.org', 'www.italianrainforest.org'];
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 40;

export type ChannelId = 'ig' | 'fb' | 'li' | 'x' | 'tt' | 'igs' | 'fbs' | 'email' | 'wa';
/** UTM per channel: lowercase tokens, never personal data. */
export const CHANNELS: Record<ChannelId, { label: string; source: string; medium: string; content?: string }> = {
  ig: { label: 'Instagram (post / bio)', source: 'instagram', medium: 'social' },
  igs: { label: 'Instagram Stories', source: 'instagram', medium: 'social', content: 'stories' },
  fb: { label: 'Facebook', source: 'facebook', medium: 'social' },
  fbs: { label: 'Facebook Stories', source: 'facebook', medium: 'social', content: 'stories' },
  li: { label: 'LinkedIn', source: 'linkedin', medium: 'social' },
  x: { label: 'X', source: 'x', medium: 'social' },
  tt: { label: 'TikTok', source: 'tiktok', medium: 'social' },
  email: { label: 'Email (Brevo)', source: 'newsletter', medium: 'email' },
  wa: { label: 'WhatsApp', source: 'whatsapp', medium: 'messaging' },
};
export const CHANNEL_IDS = Object.keys(CHANNELS) as ChannelId[];

export type ShortLinkEntry = {
  slug: string;
  /** Internal path (+ optional utm_* query and #fragment), e.g. "/news/radar-2026-12?utm_source=…". */
  destination: string;
  kind: 'edition' | 'fixed' | 'custom';
  /** Main slug this entry derives from (channel / language variants). */
  parent?: string | null;
  channel?: ChannelId | null;
  edition?: string | null;
  note?: string;
  createdAt: string;
  /** Set when the link is first verified in Production: from then on its destination is locked. */
  distributedAt?: string | null;
  verified?: { at: string; origin: string; production: boolean; ok: boolean; detail?: string } | null;
  history?: { destination: string; until: string; authorization: string }[];
};
export type ShortLinkRegistry = { version: 1; links: ShortLinkEntry[] };

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const UTM_VALUE = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const FRAGMENT = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Public pages a short link may lead to (locale prefix optional). Everything else is refused. */
const ALLOWED_PATHS = [/^\/?$/, /^\/news$/, /^\/news\/[a-z0-9]+(?:-[a-z0-9]+)*$/, /^\/privacy$/];
/** Never shortened (signed / reserved / technical), even if the allowlist ever grows. */
const FORBIDDEN = /^\/(?:(?:it|en)\/)?(?:api|r|_next|newsletter|embed)(?:\/|$)/i;

/** Problems of a destination (empty = allowed). */
export function destinationIssues(dest: string): string[] {
  if (typeof dest !== 'string' || !dest.startsWith('/') || dest.startsWith('//'))
    return ['internal path only (starting with "/"), never a URL with a host'];
  if (/[\\\s\x00-\x1f]|%2f|%5c|%00/i.test(dest)) return ['forbidden characters'];
  let u: URL;
  try {
    u = new URL(dest, 'https://irf.invalid');
  } catch {
    return ['not a valid path'];
  }
  if (u.origin !== 'https://irf.invalid') return ['internal path only'];
  const issues: string[] = [];
  if (FORBIDDEN.test(u.pathname))
    issues.push(`reserved path ${u.pathname} (API, short links, newsletter confirmation / unsubscribe, embeds) is never shortened`);
  const bare = u.pathname.replace(/^\/(it|en)(?=\/|$)/, '') || '/';
  if (!FORBIDDEN.test(u.pathname) && !ALLOWED_PATHS.some((re) => re.test(bare)))
    issues.push(`path ${u.pathname} is not an authorised public page`);
  for (const [k, v] of u.searchParams) {
    if (!UTM_KEYS.includes(k)) issues.push(`query parameter "${k}" not allowed (utm_* only)`);
    else if (!UTM_VALUE.test(v)) issues.push(`${k}: lowercase letters, digits, "_" and "-" only (no personal data)`);
  }
  if (u.hash && !FRAGMENT.test(u.hash.slice(1))) issues.push(`fragment ${u.hash} not allowed`);
  return issues;
}

export function slugIssues(slug: string): string[] {
  if (!SLUG.test(slug)) return ['slug: lowercase letters, digits and single hyphens'];
  if (slug.length > SLUG_MAX) return [`slug: max ${SLUG_MAX} characters`];
  return [];
}

/** Path + UTM + fragment → destination string (UTM before the fragment). */
export function withUtm(dest: string, utm: Record<string, string | undefined>): string {
  const u = new URL(dest, 'https://irf.invalid');
  for (const k of UTM_KEYS) {
    const v = utm[k.replace('utm_', '')];
    if (v) u.searchParams.set(k, v);
  }
  return `${u.pathname}${u.search}${u.hash}`;
}

export function channelUtm(channel: ChannelId, campaign: string) {
  const c = CHANNELS[channel];
  return { source: c.source, medium: c.medium, campaign, content: c.content };
}

/** Main entry + channel variants for a destination. Pure: nothing is written. */
export function planLinks(input: {
  slug: string;
  destination: string;
  kind: ShortLinkEntry['kind'];
  channels?: ChannelId[];
  campaign?: string;
  edition?: string | null;
  note?: string;
  now?: string;
}): ShortLinkEntry[] {
  const now = input.now ?? new Date().toISOString();
  const issues = [...slugIssues(input.slug), ...destinationIssues(input.destination)];
  const base = new URL(input.destination, 'https://irf.invalid');
  if ([...base.searchParams.keys()].length)
    issues.push('the main link carries no tracking: give the destination without utm_* (channels add them)');
  const campaign = input.campaign ?? input.slug.replace(/-/g, '_');
  if ((input.channels ?? []).length && !UTM_VALUE.test(campaign)) issues.push('campaign: lowercase letters, digits, "_" and "-"');
  if (issues.length) throw new Error(issues.join('; '));
  const main: ShortLinkEntry = {
    slug: input.slug,
    destination: input.destination,
    kind: input.kind,
    parent: null,
    channel: null,
    edition: input.edition ?? null,
    ...(input.note ? { note: input.note } : {}),
    createdAt: now,
  };
  const variants = (input.channels ?? []).map((ch): ShortLinkEntry => ({
    slug: `${input.slug}-${ch}`,
    destination: withUtm(input.destination, channelUtm(ch, campaign)),
    kind: input.kind,
    parent: input.slug,
    channel: ch,
    edition: input.edition ?? null,
    createdAt: now,
  }));
  for (const v of variants) if (slugIssues(v.slug).length) throw new Error(`${v.slug}: ${slugIssues(v.slug).join('; ')}`);
  return [main, ...variants];
}

/** AAMM slug of a monthly edition ("radar-2026-12" or date 2026-12-…) → "2612". */
export function editionSlug(edition: { id: string; date: string }): string {
  const m = /(\d{4})-(\d{2})/.exec(/^radar-\d{4}-\d{2}/.test(edition.id) ? edition.id : edition.date);
  if (!m) throw new Error(`cannot derive AAMM from ${edition.id} / ${edition.date}`);
  return `${m[1]!.slice(2)}${m[2]}`;
}

export type MergeResult = { registry: ShortLinkRegistry; added: string[]; unchanged: string[]; changed: string[] };

/**
 * Adds planned entries. Same slug + same destination → unchanged (idempotent). Same slug + other
 * destination → refused, unless the slug is listed in `authorize` (owner's explicit authorisation);
 * the old destination is kept in `history`. A distributed link always needs the authorisation.
 */
export function mergeLinks(
  reg: ShortLinkRegistry,
  planned: ShortLinkEntry[],
  opts: { authorize?: string[]; authorization?: string; now?: string } = {},
): MergeResult {
  const now = opts.now ?? new Date().toISOString();
  const links = reg.links.map((l) => ({ ...l }));
  const res: MergeResult = { registry: { version: 1, links }, added: [], unchanged: [], changed: [] };
  for (const p of planned) {
    const cur = links.find((l) => l.slug === p.slug);
    if (!cur) {
      links.push(p);
      res.added.push(p.slug);
      continue;
    }
    if (cur.destination === p.destination) {
      res.unchanged.push(p.slug);
      continue;
    }
    if (!opts.authorize?.includes(p.slug))
      throw new Error(
        `/r/${p.slug} already exists → ${cur.destination}${cur.distributedAt ? ` (DISTRIBUTED since ${cur.distributedAt})` : ''}: not overwritten. A change needs the owner's explicit authorisation (--authorize "CHANGE ${p.slug}")`,
      );
    cur.history = [...(cur.history ?? []), { destination: cur.destination, until: now, authorization: opts.authorization ?? 'owner' }];
    cur.destination = p.destination;
    cur.verified = null;
    res.changed.push(p.slug);
  }
  return res;
}

/** Consistency of the whole registry (run by the tests and before every write). */
export function registryIssues(reg: ShortLinkRegistry): string[] {
  const issues: string[] = [];
  if (reg.version !== 1) issues.push('registry version must be 1');
  const seen = new Set<string>();
  for (const l of reg.links) {
    if (seen.has(l.slug)) issues.push(`duplicate slug ${l.slug}`);
    seen.add(l.slug);
    issues.push(...slugIssues(l.slug).map((i) => `${l.slug}: ${i}`), ...destinationIssues(l.destination).map((i) => `${l.slug}: ${i}`));
    if (l.parent && !reg.links.some((x) => x.slug === l.parent)) issues.push(`${l.slug}: parent ${l.parent} missing`);
    if (!l.channel && /[?&]utm_/.test(l.destination)) issues.push(`${l.slug}: a main link carries no tracking`);
    if (l.channel && !CHANNELS[l.channel]) issues.push(`${l.slug}: unknown channel ${l.channel}`);
  }
  return issues;
}

/**
 * Where /r/<slug> leads for this visitor: the entry's internal path, with the locale prefix added
 * when the destination is locale-neutral. null = unknown slug (404).
 */
export function resolveShortLink(reg: ShortLinkRegistry, slug: string, acceptLanguage: string | null): string | null {
  const s = slug.toLowerCase();
  if (!SLUG.test(s)) return null;
  const entry = reg.links.find((l) => l.slug === s);
  if (!entry || destinationIssues(entry.destination).length) return null; // a bad entry is never served
  return localize(entry.destination, preferredLocale(acceptLanguage));
}

export function localize(dest: string, locale: Locale): string {
  const u = new URL(dest, 'https://irf.invalid');
  if (!LOCALES.some((l) => u.pathname === `/${l}` || u.pathname.startsWith(`/${l}/`)))
    u.pathname = `/${locale}${u.pathname === '/' ? '' : u.pathname}`;
  return `${u.pathname}${u.search}${u.hash}`;
}

/** Extension point for a FUTURE aggregated click count (owner authorisation required). Records nothing. */
export function onShortLinkHit(_slug: string): void {
  /* intentionally empty: no analytics, no cookie, no IP, no storage */
}

export const shortUrl = (slug: string, base = SHORT_BASE_URL) => `${base.replace(/\/$/, '')}/r/${slug}`;
export const isProductionOrigin = (origin: string) => {
  try {
    const u = new URL(origin);
    return u.protocol === 'https:' && PRODUCTION_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
};

type Res = { status: number; headers: { get(n: string): string | null }; text(): Promise<string>; url?: string };
export type ManualGet = (url: string, headers: Record<string, string>) => Promise<Res>;

/**
 * Live check of one short link at `origin`, for each language when the destination is
 * locale-neutral: /r/<slug> answers 307 to exactly the expected path (host-only hops such as
 * www → apex are followed, any other hop is a failure), the destination answers 200 without further
 * redirect, every UTM parameter is still in the final URL, and the #fragment exists in the page.
 */
export async function verifyShortLink(entry: ShortLinkEntry, origin: string, get: ManualGet): Promise<string[]> {
  const problems: string[] = [];
  const o = origin.replace(/\/$/, '');
  const neutral = !/^\/(it|en)(\/|$|\?|#)/.test(entry.destination);
  for (const locale of neutral ? LOCALES : [null]) {
    const lang = locale ?? 'it';
    const headers = { 'accept-language': lang, 'cache-control': 'no-cache' };
    const expected = localize(entry.destination, lang);
    let url = `${o}/r/${entry.slug}`;
    let res: Res | null = null;
    for (let hop = 0; hop < 4; hop++) {
      res = await get(url, headers);
      const loc = res.headers.get('location');
      if (res.status === 308 || res.status === 301) {
        // only a host change of the same /r/<slug> path (e.g. www → apex) is accepted
        const next = loc ? new URL(loc, url) : null;
        if (!next || next.pathname !== `/r/${entry.slug}`) {
          problems.push(`${url} → ${res.status} ${loc ?? ''} (unexpected hop)`);
          res = null;
          break;
        }
        url = next.toString();
        continue;
      }
      break;
    }
    if (!res) continue;
    const tag = locale ? ` [${locale}]` : '';
    if (res.status !== 307) {
      problems.push(`/r/${entry.slug}${tag} → ${res.status} (expected 307)`);
      continue;
    }
    const loc = res.headers.get('location') ?? '';
    const target = new URL(loc, url);
    if (target.origin !== new URL(url).origin) problems.push(`/r/${entry.slug}${tag} leaves the domain: ${target.origin}`);
    if (`${target.pathname}${target.search}${target.hash}` !== expected)
      problems.push(`/r/${entry.slug}${tag} → ${loc}, expected ${expected}`);
    const page = await get(`${target.origin}${target.pathname}${target.search}`, headers);
    if (page.status !== 200) {
      problems.push(`${target.pathname}${target.search}${tag} → ${page.status} (expected 200, no further redirect)`);
      continue;
    }
    for (const [k, v] of new URL(expected, 'https://irf.invalid').searchParams)
      if (target.searchParams.get(k) !== v) problems.push(`/r/${entry.slug}${tag}: ${k} lost`);
    if (target.hash && !(await page.text()).includes(`id="${target.hash.slice(1)}"`))
      problems.push(`/r/${entry.slug}${tag}: section ${target.hash} not found in the page`);
  }
  return problems;
}

/** CSV cell with the formula-injection guard of the project downloads. */
const cell = (v: string | null | undefined) => {
  let s = String(v ?? '');
  if (/^[\s]*[=+\-@\t\r＝＋－＠]/.test(s)) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Monthly / editorial report: one row per link (UTF-8 with BOM, CRLF, Excel and Google Sheets). */
export function linksCsv(entries: ShortLinkEntry[], base = SHORT_BASE_URL): string {
  const head = [
    'edition_id',
    'slug',
    'short_url',
    'channel',
    'destination',
    'original_url',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'publication_status',
    'verified_at',
    'verified_origin',
    'redirect_check',
  ];
  const rows = entries.map((e) => {
    const q = new URL(e.destination, 'https://irf.invalid').searchParams;
    const status =
      e.verified?.ok && e.verified.production
        ? 'LIVE (verified in Production)'
        : e.verified?.ok
          ? 'verified outside Production'
          : 'registered, not verified';
    return [
      e.edition ?? '',
      e.slug,
      shortUrl(e.slug, base),
      e.channel ? CHANNELS[e.channel].label : 'main (no tracking)',
      e.destination,
      `${base.replace(/\/$/, '')}${e.destination}`,
      q.get('utm_source'),
      q.get('utm_medium'),
      q.get('utm_campaign'),
      q.get('utm_content'),
      status,
      e.verified?.at ?? '',
      e.verified?.origin ?? '',
      e.verified ? (e.verified.ok ? 'OK' : `FAILED: ${e.verified.detail ?? ''}`) : 'not run',
    ]
      .map(cell)
      .join(',');
  });
  return `﻿${[head.join(','), ...rows].join('\r\n')}\r\n`;
}
