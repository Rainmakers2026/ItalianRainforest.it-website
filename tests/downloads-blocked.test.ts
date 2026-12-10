/**
 * Map and database downloads blocked (owner request 2026-12-10, src/lib/features.ts):
 *   - unset NEXT_PUBLIC_DOWNLOADS_ENABLED = blocked (the shipped state);
 *   - /api/download refuses every format (GET and POST, CSV / XLSX / map PDF list) with 403
 *     and records nothing;
 *   - no download control is rendered: map (desktop pill and compact mobile toolbar),
 *     database dialog, /database-preview CSV — while the map, the database and their filters
 *     stay rendered.
 * The rest of the suite runs with downloads on (tests/support/enable-downloads.ts), so the
 * pipeline itself stays guarded for when the owner re-enables them.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

describe('downloads blocked (shipped state)', () => {
  const previous = process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED;
  let route: typeof import('@/app/api/download/route');

  beforeAll(async () => {
    delete process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED;
    for (const k of ['AIRTABLE_TOKEN', 'AIRTABLE_BASE_ID', 'AIRTABLE_TABLE']) delete process.env[k];
    process.env.DOWNLOAD_REQUIRES_EMAIL = 'false';
    vi.resetModules();
    route = await import('@/app/api/download/route');
  });
  afterAll(() => {
    process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED = previous;
  });

  it('the flag defaults to blocked and only "true" re-enables it', async () => {
    const { downloadsEnabled } = await import('@/lib/features');
    expect(downloadsEnabled()).toBe(false);
    for (const v of ['', 'false', '1', 'TRUE', 'yes']) {
      process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED = v;
      expect(downloadsEnabled()).toBe(false);
    }
    delete process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED;
  });

  it('GET /api/download refuses every format with 403 and no file', async () => {
    for (const q of ['scope=all&format=csv', 'scope=filtered&format=xlsx', 'region=lombardia&format=table']) {
      const res = await route.GET(new Request(`http://localhost/api/download?${q}`));
      expect(res.status).toBe(403);
      expect(res.headers.get('content-disposition')).toBeNull();
      expect(await res.json()).toEqual({ error: 'downloads_disabled' });
    }
  });

  it('POST /api/download refuses before reading the body (nothing recorded)', async () => {
    for (const format of ['csv', 'xlsx', 'table']) {
      const res = await route.POST(
        new Request('http://localhost/api/download', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost' },
          body: JSON.stringify({ format, query: 'scope=all' }),
        }),
      );
      expect(res.status).toBe(403);
      expect(res.headers.get('content-disposition')).toBeNull();
    }
  });

  it('no download control is rendered; map and database stay', () => {
    const map = readFileSync('src/components/explorer/MapExplorer.tsx', 'utf8');
    const db = readFileSync('src/components/explorer/DatabaseExplorer.tsx', 'utf8');
    const proto = readFileSync('src/components/database-preview/DatabasePreview.tsx', 'utf8');
    // Every <MapDownloads …/> sits behind the flag (compact toolbar + desktop pill).
    expect(map.match(/<MapDownloads\b/g)).toHaveLength(2);
    expect(map).toContain('downloadsEnabled() && <MapDownloads compact />');
    expect(map).toMatch(/state === 'ready' && downloadsEnabled\(\) && \(\s*<div[^>]*>\s*<MapDownloads \/>/);
    expect(map).toContain('<MapCanvas />');
    expect(db).toContain('{downloadsEnabled() && <DatabaseDownload />}');
    expect(db.match(/<DatabaseDownload\b/g)).toHaveLength(1);
    expect(db).toContain('<table');
    expect(proto).toMatch(/\{downloadsEnabled\(\) && \(\s*<button\s+type="button"\s+onClick=\{downloadCsv\}/);
  });
});
