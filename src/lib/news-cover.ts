/**
 * RAINFOREST RADAR cover pipeline (scripts/news.mts `cover`; never used by the site at runtime).
 *
 * Input: the APPROVED cover image (local file, or downloaded read-only from Google Drive), at
 * least 1600×900, 16:9 (±2 %; other ratios refused unless `crop` is explicit). Output, in
 * public/news/<id>/ with content-hashed names:
 *   cover-<hash>.webp        1600×900  site (article hero, og:image)
 *   cover-<hash>-800.webp     800×450  news list
 *   cover-<hash>-email.jpg   1200×675  Brevo (progressive mozjpeg, sRGB, no metadata)
 * Optional brand overlay (`brand`): the OFFICIAL logo file public/brand/irf-logo-white.png
 * composited as is (never redrawn or recoloured) + "RAINFOREST RADAR" and the edition label in
 * Roboto (assets/fonts, OFL) — three palette colours only: deep #142d4a, white, sky #9fe3f5.
 * Metadata (EXIF, GPS, ICC of the camera) is stripped; colours are converted to sRGB.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp, { type Metadata, type OverlayOptions } from 'sharp';
import type { NewsCover, NewsLocale } from './news';

export const COVER = { width: 1600, height: 900, small: 800, email: { width: 1200, height: 675 } } as const;
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
const BUDGET = { webp: 450_000, webpSmall: 140_000, jpg: 300_000 };
const FORMATS = ['jpeg', 'png', 'webp', 'tiff', 'heif', 'avif'];
export const ROOT = process.cwd();
export const FONT_FILE = path.join(ROOT, 'assets', 'fonts', 'Roboto[wdth,wght].ttf');
export const LOGO_FILE = path.join(ROOT, 'public', 'brand', 'irf-logo-white.png');
const PALETTE = { deep: '#142d4a', white: '#ffffff', sky: '#9fe3f5' };

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const MONTHS: Record<NewsLocale, string[]> = {
  it: ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE'],
  en: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'],
};
/** "DICEMBRE 2026" (or "DECEMBER 2026") from the edition date. */
export const editionLabel = (date: string, locale: NewsLocale = 'it') =>
  `${MONTHS[locale][Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(0, 4)}`.trim();

export class CoverRefused extends Error {}

/** Validation of the source image; returns its metadata. */
export async function inspectSource(input: Buffer, opts: { crop?: boolean } = {}) {
  if (input.length > MAX_INPUT_BYTES) throw new CoverRefused(`source over ${MAX_INPUT_BYTES / 1024 / 1024} MB`);
  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new CoverRefused('not a readable image');
  }
  if (!meta.format || !FORMATS.includes(meta.format))
    throw new CoverRefused(`format ${meta.format ?? '?'} not accepted (JPEG, PNG, WebP, TIFF, HEIF, AVIF)`);
  // EXIF orientation 5–8 swaps the sides.
  const [w, h] = (meta.orientation ?? 1) >= 5 ? [meta.height ?? 0, meta.width ?? 0] : [meta.width ?? 0, meta.height ?? 0];
  if (w < COVER.width || h < COVER.height) throw new CoverRefused(`source ${w}×${h}: at least ${COVER.width}×${COVER.height} required`);
  const ratio = w / h / (16 / 9);
  if (Math.abs(ratio - 1) > 0.02 && !opts.crop)
    throw new CoverRefused(
      `source ${w}×${h} is not 16:9: provide a 16:9 image (e.g. 2400×1350) or pass --crop (centre crop, to be re-approved)`,
    );
  return { width: w, height: h, format: meta.format, pages: meta.pages ?? 1 };
}

function pangoEscape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
async function textLayer(text: string, font: string, color: string, spacing = 0) {
  const markup = `<span foreground="${color}"${spacing ? ` letter_spacing="${spacing}"` : ''}>${pangoEscape(text)}</span>`;
  return sharp({ text: { text: markup, font, fontfile: FONT_FILE, rgba: true, dpi: 72 } })
    .png()
    .toBuffer({ resolveWithObject: true });
}

/** 1600×900 base: the source resized (cover fit), plus the optional brand overlay and TEST mark. */
export async function composeBase(input: Buffer, opts: { brand: boolean; label: string; test?: boolean; crop?: boolean }): Promise<Buffer> {
  await inspectSource(input, { crop: opts.crop });
  const { width: W, height: H } = COVER;
  const layers: OverlayOptions[] = [];
  if (opts.brand) {
    // Legibility gradient from the bottom (deep blue → transparent), then logo + title.
    const grad = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${PALETTE.deep}" stop-opacity=".92"/><stop offset=".45" stop-color="${PALETTE.deep}" stop-opacity=".35"/><stop offset=".7" stop-color="${PALETTE.deep}" stop-opacity="0"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`,
    );
    layers.push({ input: grad, top: 0, left: 0 });
    const logo = await sharp(LOGO_FILE).resize({ width: 330 }).png().toBuffer({ resolveWithObject: true });
    const title = await textLayer('RAINFOREST RADAR', 'Roboto Bold 60', PALETTE.white, 3072);
    const label = await textLayer(opts.label, 'Roboto Medium 30', PALETTE.sky, 4096);
    const M = 72;
    layers.push({ input: label.data, left: M, top: H - M - label.info.height });
    layers.push({ input: title.data, left: M, top: H - M - label.info.height - 18 - title.info.height });
    layers.push({ input: logo.data, left: W - M - logo.info.width, top: H - M - logo.info.height + 6 });
  }
  if (opts.test) {
    const t = await textLayer('TEST — CONTENUTO SINTETICO, NON EDITORIALE', 'Roboto Bold 30', PALETTE.deep, 2048);
    const pad = 22;
    const pill = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${t.info.width + pad * 2}" height="${t.info.height + pad}"><rect width="100%" height="100%" rx="${(t.info.height + pad) / 2}" fill="${PALETTE.sky}"/></svg>`,
    );
    layers.push({ input: pill, left: 48, top: 48 }, { input: t.data, left: 48 + pad, top: 48 + pad / 2 });
  }
  return sharp(input, { pages: 1 })
    .rotate() // apply EXIF orientation
    .resize(W, H, { fit: 'cover', position: 'attention' })
    .toColourspace('srgb')
    .composite(layers)
    .png()
    .toBuffer();
}

async function encode(base: Buffer, kind: 'webp' | 'webpSmall' | 'jpg'): Promise<Buffer> {
  for (const q of [84, 78, 72, 66, 60]) {
    const img = sharp(base);
    const out =
      kind === 'jpg'
        ? await img
            .resize(COVER.email.width, COVER.email.height)
            .jpeg({ quality: q, mozjpeg: true, progressive: true, chromaSubsampling: '4:2:0' })
            .toBuffer()
        : kind === 'webpSmall'
          ? await img
              .resize(COVER.small, (COVER.small * 9) / 16)
              .webp({ quality: q, effort: 5 })
              .toBuffer()
          : await img.webp({ quality: q, effort: 5 }).toBuffer();
    if (out.length <= BUDGET[kind]) return out;
  }
  throw new CoverRefused(`${kind}: over ${BUDGET[kind]} bytes even at low quality — simplify the image`);
}

/**
 * Builds the three files in <publicDir>/news/<id>/ (old cover-* files of that edition removed)
 * and returns the cover record for the edition JSON.
 */
export async function buildCover(
  input: Buffer,
  opts: {
    id: string;
    publicDir: string;
    alt: Record<NewsLocale, string>;
    sourceName: string;
    brand: boolean;
    label: string;
    test?: boolean;
    crop?: boolean;
  },
): Promise<NewsCover> {
  const base = await composeBase(input, opts);
  const [webp, webpSmall, jpg] = await Promise.all([encode(base, 'webp'), encode(base, 'webpSmall'), encode(base, 'jpg')]);
  const h = sha(Buffer.concat([webp, jpg])).slice(0, 10);
  const dir = path.join(opts.publicDir, 'news', opts.id);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^cover-/.test(f)) rmSync(path.join(dir, f));
  const names = { webp: `cover-${h}.webp`, webpSmall: `cover-${h}-800.webp`, jpg: `cover-${h}-email.jpg` };
  writeFileSync(path.join(dir, names.webp), webp);
  writeFileSync(path.join(dir, names.webpSmall), webpSmall);
  writeFileSync(path.join(dir, names.jpg), jpg);
  return {
    webp: `/news/${opts.id}/${names.webp}`,
    webpSmall: `/news/${opts.id}/${names.webpSmall}`,
    jpg: `/news/${opts.id}/${names.jpg}`,
    width: COVER.width,
    height: COVER.height,
    alt: opts.alt,
    sha256: { source: sha(input), webp: sha(webp), webpSmall: sha(webpSmall), jpg: sha(jpg) },
    sourceName: path.basename(opts.sourceName),
    branded: opts.brand,
    processedAt: new Date().toISOString(),
  };
}

/** Synthetic TEST image (2400×1350, abstract shapes + "TEST" text): for local tests only. */
export async function syntheticTestImage(seed = 'TEST'): Promise<Buffer> {
  const W = 2400;
  const H = 1350;
  const n = [...seed].reduce((a, c) => a + c.charCodeAt(0), 0);
  const rings = Array.from(
    { length: 6 },
    (_, i) =>
      `<circle cx="${1500 + (n % 200)}" cy="600" r="${140 + i * 120}" fill="none" stroke="#9fe3f5" stroke-opacity="${0.5 - i * 0.07}" stroke-width="3"/>`,
  ).join('');
  const grid = Array.from(
    { length: 24 },
    (_, i) => `<line x1="${i * 100}" y1="0" x2="${i * 100}" y2="${H}" stroke="#2596be" stroke-opacity=".12"/>`,
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b3a5c"/><stop offset="1" stop-color="#142d4a"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#b)"/>${grid}${rings}</svg>`;
  const t = await textLayer(`TEST ${seed}`, 'Roboto Black 160', '#ffffff', 0);
  return sharp(Buffer.from(svg))
    .composite([{ input: t.data, left: 160, top: 260 }])
    .jpeg({ quality: 90 })
    .toBuffer();
}
