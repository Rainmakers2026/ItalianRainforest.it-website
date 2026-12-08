/**
 * RAINFOREST RADAR workflow guards (scripts/news.mts). Pure functions with an injected fetch so
 * the tests run them against mocks: live publication check, Brevo campaign de-duplication and the
 * checks immediately before a send. No module here sends anything by itself.
 */
import { createHash } from 'node:crypto';
import { campaignHtml, contentHash, NEWS_LOCALES, type NewsEdition, type NewsLocale } from './news';
import { channelUtm, editionSlug, planLinks, shortUrl, withUtm, type ChannelId, type ShortLinkEntry } from './shortlinks';

export const sha256 = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');
export const campaignName = (id: string) => `RAINFOREST RADAR – ${id}`;
export const editionLocales = (e: NewsEdition) => NEWS_LOCALES.filter((l) => e.content[l]);
export const articleUrl = (origin: string, id: string, l: NewsLocale) => `${origin.replace(/\/$/, '')}/${l}/news/${id}`;
export const editionHash = (e: NewsEdition) => contentHash(e, sha256);

/** Origin the campaign links and images point to: public https, never local or a Vercel preview. */
export function campaignOriginIssues(origin: string | undefined): string[] {
  if (!origin) return ['NEWSLETTER_PUBLIC_URL missing (public https origin of the site, e.g. https://www.italianrainforest.org)'];
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return ['NEWSLETTER_PUBLIC_URL: not a URL'];
  }
  const issues: string[] = [];
  if (u.protocol !== 'https:') issues.push('https only');
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.)/.test(u.hostname) || u.hostname.endsWith('.local'))
    issues.push('local address');
  if (u.hostname.endsWith('.vercel.app')) issues.push('Vercel preview URL (protected / temporary)');
  if (u.pathname !== '/' || u.search || u.hash || u.username) issues.push('origin only (no path, query or credentials)');
  return issues.map((i) => `NEWSLETTER_PUBLIC_URL: ${i}`);
}

type Res = {
  ok: boolean;
  status: number;
  headers: { get(n: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
};
export type HttpGet = (url: string, init?: { redirect?: 'manual' | 'follow'; headers?: Record<string, string> }) => Promise<Res>;

/**
 * Live check of a published edition at `origin`: every language page answers 200 with the
 * edition marker (data-edition="<id>") and its title; the three cover files answer 200 with the
 * right type and EXACTLY the bytes recorded at `news cover` (sha256). The native short links of
 * the edition are checked separately (verifyShortLink in src/lib/shortlinks.ts). Returns the list
 * of problems (empty = live and complete).
 */
export async function verifyLive(e: NewsEdition, origin: string, get: HttpGet): Promise<string[]> {
  const problems: string[] = [];
  const o = origin.replace(/\/$/, '');
  const noCache = { 'cache-control': 'no-cache' };
  for (const l of editionLocales(e)) {
    const url = articleUrl(o, e.id, l);
    try {
      const r = await get(url, { headers: noCache });
      if (r.status !== 200) {
        problems.push(`${url} → ${r.status}`);
        continue;
      }
      const html = await r.text();
      if (!html.includes(`data-edition="${e.id}"`)) problems.push(`${url}: edition marker missing (old build?)`);
      const title = e.content[l]!.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (!html.includes(title)) problems.push(`${url}: title "${e.content[l]!.title}" not found`);
      if (/data-news-test="true"/.test(html)) problems.push(`${url}: TEST edition rendered`);
    } catch (err) {
      problems.push(`${url}: ${(err as Error).message}`);
    }
  }
  if (!e.cover) problems.push('no cover recorded');
  else
    for (const [k, type] of [
      ['webp', 'image/webp'],
      ['webpSmall', 'image/webp'],
      ['jpg', 'image/jpeg'],
    ] as const) {
      const url = o + e.cover[k];
      try {
        const r = await get(url, { headers: noCache });
        if (r.status !== 200) {
          problems.push(`${url} → ${r.status}`);
          continue;
        }
        if (!(r.headers.get('content-type') ?? '').startsWith(type)) problems.push(`${url}: content-type ${r.headers.get('content-type')}`);
        if (sha256(new Uint8Array(await r.arrayBuffer())) !== e.cover.sha256[k])
          problems.push(`${url}: bytes differ from the approved cover`);
      } catch (err) {
        problems.push(`${url}: ${(err as Error).message}`);
      }
    }
  return problems;
}

/** Short links usable in a campaign: verified OK in Production only. */
const usable = (l: ShortLinkEntry | undefined) => (l?.verified?.ok && l.verified.production ? l : undefined);

/**
 * Campaign HTML for the edition at the public origin. Article links: the edition's email short link
 * (/r/<AAMM>-email, /r/<AAMM>-en-email) once verified in Production, else the public article URL.
 */
export function editionCampaignHtml(e: NewsEdition, origin: string, links: ShortLinkEntry[] = []): string {
  const article: Partial<Record<NewsLocale, string>> = {};
  const locales = editionLocales(e);
  for (const l of locales) {
    const slug = e.shortSlug ? (l === 'en' && locales.length > 1 ? `${e.shortSlug}-en-email` : `${e.shortSlug}-email`) : null;
    const link = usable(links.find((x) => x.slug === slug));
    article[l] = link ? shortUrl(link.slug, origin) : articleUrl(origin, e.id, l);
  }
  return campaignHtml(e, { origin, article });
}

/**
 * Native short links of an edition (pure plan, nothing written):
 *   <AAMM>            → /news/<id> (language of the visitor when IT and EN exist, else the one language) — no tracking
 *   <AAMM>-it, -en    → the fixed language (bilingual editions only) — no tracking
 *   <AAMM>-<channel>  → main destination + UTM (campaign rainforest_radar_<AAMM>)
 *   <AAMM>-en-email   → EN article + email UTM (bilingual editions: the English part of the campaign)
 */
export function editionLinkPlan(e: NewsEdition, channels: ChannelId[], now?: string): ShortLinkEntry[] {
  const slug = e.shortSlug ?? editionSlug(e);
  const locales = editionLocales(e);
  if (!locales.length) throw new Error(`${e.id}: no content`);
  const bilingual = locales.length > 1;
  const main = bilingual ? `/news/${e.id}` : `/${locales[0]}/news/${e.id}`;
  const campaign = `rainforest_radar_${slug}`;
  const base = { kind: 'edition' as const, edition: e.id, now };
  const out = planLinks({ ...base, slug, destination: main, channels, campaign });
  if (bilingual)
    for (const l of locales) {
      out.push(...planLinks({ ...base, slug: `${slug}-${l}`, destination: `/${l}/news/${e.id}` }).map((x) => ({ ...x, parent: slug })));
      if (l === 'en' && channels.includes('email'))
        out.push({
          ...planLinks({ ...base, slug: `${slug}-en-email`, destination: `/en/news/${e.id}` })[0]!,
          destination: withUtm(`/en/news/${e.id}`, channelUtm('email', campaign)),
          parent: slug,
          channel: 'email',
        });
    }
  return out;
}

/** What `campaign` may do. Pure: the caller performs the Brevo calls. */
export function campaignPlan(
  e: NewsEdition,
  ctx: { origin: string | undefined; existing: { id: number; name: string; status: string }[]; update: boolean; links?: ShortLinkEntry[] },
): { action: 'create' | 'adopt' | 'update' | 'unchanged'; id?: number; html: string; hash: string } {
  if (e.test) throw new Error('TEST edition: no Brevo campaign');
  if (e.status !== 'PUBLISHED') throw new Error(`${e.id} is ${e.status}: the campaign is prepared after the publication`);
  const originIssues = campaignOriginIssues(ctx.origin);
  if (originIssues.length) throw new Error(originIssues.join('; '));
  const origin = ctx.origin!.replace(/\/$/, '');
  if (!e.verified || e.verified.origin !== origin || e.verified.contentHash !== editionHash(e))
    throw new Error(`run "news verify ${e.id}" first: the live pages at ${origin} must match this edition`);
  const html = editionCampaignHtml(e, origin, ctx.links);
  const hash = sha256(html);
  const named = ctx.existing.filter((c) => c.name === campaignName(e.id));
  if (named.length > 1)
    throw new Error(`${named.length} Brevo campaigns named "${campaignName(e.id)}": resolve the duplicate in Brevo first`);
  const remote = named[0];
  if (e.brevoCampaignId && remote && remote.id !== e.brevoCampaignId)
    throw new Error(`recorded campaign ${e.brevoCampaignId} ≠ Brevo campaign ${remote.id} with the same name`);
  if (!remote) {
    if (e.brevoCampaignId) throw new Error(`recorded campaign ${e.brevoCampaignId} not found in Brevo: check it before creating another`);
    return { action: 'create', html, hash };
  }
  if (remote.status !== 'draft') throw new Error(`campaign ${remote.id} is ${remote.status}: never modified or recreated`);
  if (!e.brevoCampaignId) return { action: 'adopt', id: remote.id, html, hash };
  if (e.campaignHash === hash) return { action: 'unchanged', id: remote.id, html, hash };
  if (!ctx.update) throw new Error(`campaign ${remote.id} differs from the edition: re-run with --update to rewrite the draft`);
  return { action: 'update', id: remote.id, html, hash };
}

/** Checks immediately before the real send. Returns the problems (empty = sendable). */
export function sendProblems(
  e: NewsEdition,
  remote: { id: number; name: string; status: string; htmlContent?: string; recipients?: { lists?: number[]; listIds?: number[] } } | null,
  ctx: { listId: number; confirm?: string; liveProblems: string[] },
): string[] {
  const p: string[] = [];
  if (e.test) p.push('TEST edition: never sent');
  if (e.status === 'SENT' || e.sentAt) p.push(`${e.id} was already sent on ${e.sentAt}`);
  else if (e.status !== 'PUBLISHED') p.push(`${e.id} is ${e.status}: publish it first`);
  if (!e.brevoCampaignId) p.push('no campaign: run "news campaign" first');
  if (ctx.confirm !== `SEND ${e.id}`) p.push(`real send to the RADAR list: repeat with --confirm "SEND ${e.id}"`);
  if (ctx.listId !== 7) p.push(`unexpected RADAR list ${ctx.listId}`);
  p.push(...ctx.liveProblems.map((x) => `live check: ${x}`));
  if (e.brevoCampaignId) {
    if (!remote) p.push(`campaign ${e.brevoCampaignId} not found in Brevo`);
    else {
      if (remote.name !== campaignName(e.id)) p.push(`campaign ${remote.id} is "${remote.name}", not "${campaignName(e.id)}"`);
      if (remote.status !== 'draft')
        p.push(`campaign ${remote.id} is ${remote.status}: possibly already sent — never resent automatically`);
      const lists = remote.recipients?.lists ?? remote.recipients?.listIds ?? [];
      if (lists.length !== 1 || lists[0] !== ctx.listId)
        p.push(`campaign ${remote.id} targets lists [${lists.join(', ')}], expected [${ctx.listId}]`);
      if (remote.htmlContent !== undefined && sha256(remote.htmlContent) !== e.campaignRemoteHash)
        p.push(
          `campaign ${remote.id} content differs from the prepared draft (edited in Brevo?): re-run "news campaign --update" and a test send`,
        );
    }
  }
  if (e.sendAttemptedAt && !e.sentAt)
    p.push(`a send was already attempted on ${e.sendAttemptedAt} without confirmation: check Brevo by hand (at-most-once)`);
  return p;
}
