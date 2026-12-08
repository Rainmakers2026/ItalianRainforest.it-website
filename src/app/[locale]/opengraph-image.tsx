import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import geo from '../../../public/geo/italy-regions.json';
import { getPublishedPlayers } from '@/lib/data/monthly';
import { getDataset } from '@/lib/data/provider';
import { computeStats } from '@/lib/data/stats';
import { CATEGORY_BY_KEY, FAMILY_BY_KEY, type FamilyKey } from '@/lib/data/taxonomy';
import { isLocale, LOCALES, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n';

/**
 * Share image (link previews in chats and social networks): the real map of Italy with every
 * published player at its coordinates, coloured by family (public dataset, monthly perimeter — same
 * numbers as the site), radar rings, the official logo file (never redrawn) and Roboto (assets/fonts, OFL).
 */
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 21600;
export const alt = 'Italian Rainforest';
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

const COPY: Record<Locale, { eyebrow: string; title: string; url: string }> = {
  it: {
    eyebrow: 'MAPPA · DATABASE · INFOGRAFICA',
    title: 'L’ecosistema italiano dell’innovazione',
    url: 'italianrainforest.org',
  },
  en: { eyebrow: 'MAP · DATABASE · INFOGRAPHIC', title: 'Italy’s innovation ecosystem', url: 'italianrainforest.org' },
};

// Full-size art layer (map on the right) and projection: equirectangular, longitudes scaled by cos(42°).
const MAP = { w: 1200, h: 630, lng0: 6.4, lat1: 47.3, k: 50.5, kx: 50.5 * Math.cos((42 * Math.PI) / 180), dx: 702, dy: 18 };
const px = (lng: number) => MAP.dx + (lng - MAP.lng0) * MAP.kx;
const py = (lat: number) => MAP.dy + (MAP.lat1 - lat) * MAP.k;

type Ring = number[][];
const rings: Ring[] = (geo as { features: { geometry: { type: string; coordinates: unknown } }[] }).features.flatMap((f) =>
  f.geometry.type === 'Polygon' ? (f.geometry.coordinates as Ring[]) : (f.geometry.coordinates as Ring[][]).flat(),
);
const ITALY_PATH = rings.map((r) => `M${r.map(([lng, lat]) => `${px(lng!).toFixed(1)},${py(lat!).toFixed(1)}`).join('L')}Z`).join('');

export default async function OG({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const l: Locale = isLocale(locale) ? locale : 'it';
  const t = getDictionary(l);
  const copy = COPY[l];
  const dataset = await getDataset();
  const published = await getPublishedPlayers(dataset);
  const stats = computeStats({ ...dataset, players: published.players, updatedAt: published.frozenAt });
  const [roboto500, roboto800, roboto900, logo] = await Promise.all([
    readFile(join(process.cwd(), 'assets', 'fonts', 'Roboto-500.ttf')),
    readFile(join(process.cwd(), 'assets', 'fonts', 'Roboto-800.ttf')),
    readFile(join(process.cwd(), 'assets', 'fonts', 'Roboto-900.ttf')),
    readFile(join(process.cwd(), 'public', 'brand', 'irf-logo-white.png'), 'base64'),
  ]);

  // Players with a real position (never demo positions), coloured by family.
  const dots = published.players
    .filter((p) => p.location?.source === 'data' && p.location.lat != null && p.location.lng != null)
    .map((p) => {
      const fam = CATEGORY_BY_KEY[p.categories[0]!]?.family as FamilyKey | undefined;
      return { x: px(p.location!.lng!), y: py(p.location!.lat!), c: fam && FAMILY_BY_KEY[fam] ? FAMILY_BY_KEY[fam].color : '#9fe3f5' };
    })
    .filter((d) => d.x > 0 && d.x < MAP.w && d.y > 0 && d.y < MAP.h);

  const cx = px(12.5);
  const cy = py(42.3);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${MAP.w}" height="${MAP.h}" viewBox="0 0 ${MAP.w} ${MAP.h}">
<defs>
<radialGradient id="glow" cx="${cx}" cy="${cy}" r="300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2596be" stop-opacity=".45"/><stop offset="1" stop-color="#2596be" stop-opacity="0"/></radialGradient>
<linearGradient id="sweep" x1="${cx}" y1="${cy}" x2="${cx + 250}" y2="${cy - 110}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#9fe3f5" stop-opacity=".35"/><stop offset="1" stop-color="#9fe3f5" stop-opacity="0"/></linearGradient>
</defs>
<circle cx="${cx}" cy="${cy}" r="300" fill="url(#glow)"/>
${[90, 170, 250, 330].map((r, i) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#9fe3f5" stroke-opacity="${0.26 - i * 0.055}" stroke-width="1.5"/>`).join('')}
<path d="M${cx},${cy} L${cx + 240},${cy - 150} A283,283 0 0,1 ${cx + 278},${cy - 50} Z" fill="url(#sweep)"/>
<path d="${ITALY_PATH}" fill="#1b3a5c" fill-opacity=".85" stroke="#9fe3f5" stroke-opacity=".55" stroke-width="1"/>
${dots.map((d) => `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="3.6" fill="${d.c}" fill-opacity=".95"/>`).join('')}
</svg>`;

  const chip = (value: number | string, label: string) => (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 10,
        padding: '12px 20px',
        borderRadius: 999,
        background: 'rgba(159,227,245,0.12)',
        border: '1.5px solid rgba(159,227,245,0.35)',
      }}
    >
      <span style={{ fontSize: 30, fontWeight: 900, color: '#ffffff' }}>{value}</span>
      <span style={{ fontSize: 20, fontWeight: 500, color: '#9fe3f5' }}>{label}</span>
    </div>
  );

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        background: 'linear-gradient(120deg, #0b1a2e 0%, #142d4a 55%, #1b3a5c 100%)',
        color: 'white',
        fontFamily: 'Roboto',
        position: 'relative',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`}
        width={MAP.w}
        height={MAP.h}
        style={{ position: 'absolute', left: 0, top: 0 }}
        alt=""
      />
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 720, padding: '56px 0 52px 64px' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/png;base64,${logo}`} width={289} height={84} alt="Italian Rainforest" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 4, color: '#9fe3f5' }}>{copy.eyebrow}</div>
          <div style={{ fontSize: 66, fontWeight: 900, lineHeight: 1.02, letterSpacing: -1 }}>{copy.title}</div>
          <div style={{ display: 'flex', gap: 14, marginTop: 10 }}>
            {chip(stats.total, t.hero.statOrgs)}
            {chip(stats.categories, t.hero.statTypes)}
            {chip(stats.regions, t.hero.statRegions)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 22, fontWeight: 500, color: 'rgba(255,255,255,0.8)' }}>
          <span style={{ fontWeight: 800, color: '#ffffff' }}>{copy.url}</span>
          <span style={{ width: 6, height: 6, borderRadius: 99, background: '#9fe3f5' }} />
          <span>{t.footer.initiative}</span>
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: 'Roboto', data: roboto500, weight: 500, style: 'normal' },
        { name: 'Roboto', data: roboto800, weight: 800, style: 'normal' },
        { name: 'Roboto', data: roboto900, weight: 900, style: 'normal' },
      ],
    },
  );
}
