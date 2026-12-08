/* eslint-disable @next/next/no-img-element -- 500+ pre-optimised, pre-sized logo files (public/logos): plain lazy <img> is lighter than the image optimiser */
import { Fragment, type CSSProperties } from 'react';
import type { PublicPlayer } from '@/lib/data/schema';
import { CATEGORY_BY_KEY, CATEGORY_FAMILIES, type CategoryKey } from '@/lib/data/taxonomy';
import { HTML_LANG, type Locale } from '@/lib/i18n/config';
import { fmt, type Dictionary } from '@/lib/i18n';
import { PARTNER_GROUPS, partnersOf } from '@/lib/partners';
import { OutboundLink } from '../OutboundLink';
import { InfographicTracker } from './InfographicTracker';
import { Icon, type IconName } from '../ui/Icon';
import { SectionHeader } from './SectionHeader';

type Item = Pick<PublicPlayer, 'id' | 'name' | 'logo' | 'website'>;

const esc = (v: string | number) =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const httpUrl = (u: string | null | undefined) => {
  try {
    const url = new URL(u ?? '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

/**
 * Logo tiles of one panel as static HTML (every value escaped, websites http(s) only). ~1,000
 * tiles = ~4,000 DOM nodes: rendered as one string React neither serialises node by node nor
 * hydrates, which keeps the mobile main thread free. Styling: .irf-tile in globals.css. Logo
 * without a frame, linked to the organisation's website (new tab); white / pale artwork is
 * rendered dark so it reads on white. Clicks are tracked by one delegated listener
 * (InfographicTracker).
 */
function tilesHtml(items: Item[], visit: string): string {
  return items
    .map((p, i) => {
      const art = p.logo
        ? `<img src="${esc(p.logo.onLight ?? p.logo.src)}" alt="${esc(p.name)}"${p.logo.w ? ` width="${esc(p.logo.w)}"` : ''}${p.logo.h ? ` height="${esc(p.logo.h)}"` : ''} loading="lazy" decoding="async">`
        : `<span class="irf-tile-text">${esc(p.name)}</span>`;
      const inner = `${art}<span class="irf-tile-label">${esc(p.name)}</span>`;
      const href = httpUrl(p.website);
      const tile = href
        ? `<a href="${esc(href)}" target="_blank" rel="noopener" data-player="${esc(p.id)}" title="${esc(`${p.name} · ${visit}`)}" class="irf-tile">${inner}</a>`
        : `<span title="${esc(p.name)}" tabindex="0" class="irf-tile">${inner}</span>`;
      return `<li${i ? ` style="--i:${Math.min(i, 30)}"` : ''}>${tile}</li>`;
    })
    .join('');
}

/**
 * "Infografica": one visual map of every enabler, logo by logo, in panels per player
 * type (Italian Rainforest taxonomy) grouped by kind of enabler. Each organisation
 * appears once, under its main type. The downloadable PNG is generated from the same
 * data by scripts/build-infographic.mts.
 */
export function Infographic({
  players,
  locale,
  t,
  families,
  partnerGroups,
}: {
  players: PublicPlayer[];
  locale: Locale;
  t: Dictionary['infographic'];
  families: Dictionary['what']['families'];
  partnerGroups: Dictionary['partners']['groups'];
}) {
  const nf = new Intl.NumberFormat(HTML_LANG[locale]);
  // The public dataset is already the publishable perimeter: no filtering here.
  const listed = [...players].sort((a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' }));
  const byType = new Map<CategoryKey, Item[]>();
  for (const p of listed) {
    const k = p.categories[0]!;
    byType.set(k, [...(byType.get(k) ?? []), p]);
  }
  const groups = [
    ...CATEGORY_FAMILIES.map((f) => ({
      key: f.key as string,
      label: families[f.key],
      color: f.color,
      icon: f.icon as IconName,
      types: f.categories as readonly CategoryKey[],
    })),
    {
      key: 'other',
      label: CATEGORY_BY_KEY.other.label[locale],
      color: CATEGORY_BY_KEY.other.color,
      icon: 'grid' as IconName,
      types: ['other', 'unclassified', 'abroad'] as CategoryKey[],
    },
  ]
    .map((g) => ({ ...g, panels: g.types.map((k) => ({ key: k, items: byType.get(k) ?? [] })).filter((x) => x.items.length) }))
    .filter((g) => g.panels.length);

  // Partners of the initiative, right below the Media panel: content partners, then media partners
  // right below them (stacked, owner request 2026-12-08; no heading of their own).
  const partnerRow = (
    <div className="mt-4 flex w-full flex-col items-start gap-y-8">
      {PARTNER_GROUPS.map((g) => {
        const list = partnersOf(g);
        return (
          <section
            key={g}
            aria-label={partnerGroups[g]}
            className="relative min-w-0 rounded-[28px] border-[3px] border-savoia-700 bg-white px-4 pt-7 pb-4"
            style={{ width: `min(100%, ${Math.max(list.length * 9 + 2.5, 16)}rem)`, flex: '0 1 auto' }}
          >
            <h4 className="absolute -top-3.5 left-6 bg-white px-2.5 text-[0.9375rem] leading-none font-bold text-ink">
              {partnerGroups[g]}
            </h4>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3">
              {list.map((p) => (
                <li key={p.key} className="flex h-16 items-center justify-center px-2">
                  {p.url ? (
                    <OutboundLink
                      href={p.url}
                      event="partner_outbound"
                      props={{ partner: p.key, from: 'infographic' }}
                      title={p.name}
                      className="flex h-full w-full items-center justify-center"
                    >
                      <img
                        src={p.logo}
                        alt={p.name}
                        width={p.w}
                        height={p.h}
                        loading="lazy"
                        decoding="async"
                        className={`${(p.w ?? 2) / (p.h ?? 1) < 1.5 ? 'max-h-14' : 'max-h-10'} w-auto max-w-full object-contain`}
                      />
                    </OutboundLink>
                  ) : (
                    <img
                      src={p.logo}
                      alt={p.name}
                      width={p.w}
                      height={p.h}
                      loading="lazy"
                      decoding="async"
                      className={`${(p.w ?? 2) / (p.h ?? 1) < 1.5 ? 'max-h-14' : 'max-h-10'} w-auto max-w-full object-contain`}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );

  return (
    <section id="infographic" aria-labelledby="infographic-title" className="section relative overflow-hidden bg-white">
      <InfographicTracker />
      <div className="container-irf">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHeader caps id="infographic-title" title={t.title} accent={t.accent} lead={t.lead} />
          <div className="reveal grid gap-1.5">
            <div className="flex flex-wrap gap-2">
              <a href={`/infographic/italian-rainforest-infografica-${locale}.pdf`} download className="btn btn-primary">
                <Icon name="download" size={18} />
                {t.download} · PDF
              </a>
              <a href={`/infographic/italian-rainforest-infografica-${locale}.png`} download className="btn btn-outline">
                <Icon name="download" size={18} />
                {t.downloadPng}
              </a>
            </div>
            <span className="text-center text-xs text-subtle">{fmt(t.downloadHint, { n: nf.format(listed.length) })}</span>
          </div>
        </div>

        <p className="reveal mt-8 flex items-center gap-2 text-sm text-muted">
          <Icon name="info" size={16} className="shrink-0" />
          {t.hoverHint}
        </p>

        <div className="mt-10 grid gap-12">
          {groups.map((g) => (
            <div key={g.key} className="reveal">
              <h3 className="flex items-center gap-2.5 text-lg font-black tracking-[0.06em] uppercase" style={{ color: g.color }}>
                <span
                  className="flex size-8 items-center justify-center rounded-lg text-white"
                  style={{ background: g.color }}
                  aria-hidden="true"
                >
                  <Icon name={g.icon} size={17} />
                </span>
                {g.label}
              </h3>
              <div className="mt-6 flex flex-wrap gap-x-4 gap-y-4">
                {g.panels.map(({ key, items }) => {
                  const c = CATEGORY_BY_KEY[key];
                  // Box, button and logo tiles take the FAMILY colour (owner request 2026-12-08): one colour per
                  // family in the infographic; the per-type shades stay on the map, ring chart and legends.
                  // Width follows the content: as many 7rem columns as a balanced block needs
                  // (never wider than the row), so no panel keeps large empty areas.
                  const n = items.length;
                  const cols = n <= 6 ? n : Math.min(12, Math.ceil(Math.sqrt(n * 2.6)));
                  const titleRem = (c.label[locale].length + 6) * 0.55 + 3;
                  const width = `min(100%, ${Math.max(cols * 7 + 2.5, titleRem)}rem)`;
                  return (
                    <Fragment key={key}>
                      {/* Collapsible panel: every category starts closed; opening one closes the
                          previous (native exclusive accordion via `name`, no JS). Logos of closed
                          panels are not rendered, so they are not downloaded until opened. */}
                      <details
                        name="irf-infographic"
                        className="irf-acc group/acc relative min-w-0 rounded-[28px] border-[3px] bg-white"
                        style={{ borderColor: g.color, width, flex: '0 1 auto' } as CSSProperties}
                      >
                        <summary
                          aria-label={`${c.label[locale]}: ${fmt(t.count, { n: nf.format(n) })}`}
                          className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-[25px] px-5 py-3 select-none [&::-webkit-details-marker]:hidden"
                        >
                          <h4 className="text-[0.9375rem] leading-tight font-bold text-ink">
                            {c.label[locale]} <span className="font-semibold text-subtle tabular-nums">· {nf.format(items.length)}</span>
                          </h4>
                          <span
                            aria-hidden="true"
                            className="flex size-7 shrink-0 items-center justify-center rounded-full text-white transition-transform duration-300 ease-out group-open/acc:rotate-180"
                            style={{ background: g.color }}
                          >
                            <Icon name="chevronDown" size={16} />
                          </span>
                        </summary>
                        <ul
                          className="irf-acc-body irf-panel"
                          style={{ '--tile': g.color } as CSSProperties}
                          dangerouslySetInnerHTML={{ __html: tilesHtml(items, t.visit) }}
                        />
                      </details>
                      {key === 'media' && partnerRow}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <p className="reveal mt-10 flex items-start gap-2 text-sm text-subtle">
          <Icon name="info" size={16} className="mt-0.5 shrink-0" />
          {t.note}
        </p>
      </div>
    </section>
  );
}
