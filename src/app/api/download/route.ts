import { getDataset, getExportColumns } from '@/lib/data/provider';
import { downloadsEnabled } from '@/lib/features';
import { buildExport, exportFilename, toCsv } from '@/lib/export';
import {
  clientKey,
  deliverLead,
  DownloadRequestSchema,
  downloadRequiresEmail,
  isSameOrigin,
  json,
  looksAutomated,
  rateLimited,
  sinkConfigured,
} from '@/lib/leads';
import { recordDownload, storeOrFail } from '@/lib/supabase/store';
import { toXlsx, XLSX_MIME } from '@/lib/xlsx';

/**
 * "csv" and "xlsx" are the files; "table" is the list for the map PDF, as JSON. All three
 * contain the approved public columns only (EXPORT_COLUMNS=public, definitive).
 */
type Format = 'csv' | 'xlsx' | 'table';

/**
 * The only endpoint for data files (CLAUDE.md "Downloads", "Export pipeline"). Built from
 * the public dataset only (never the master): the approved public columns of the Rainmakers
 * OS master, original names, master relative order. Private and new columns are left out.
 */
async function buildFile(query: string, format: Format) {
  const [{ players }, schema] = await Promise.all([getDataset(), getExportColumns()]);
  const { scope, columns, rows } = buildExport(players, schema, new URLSearchParams(query));
  const headers: Record<string, string> = {
    'cache-control': 'no-store',
    'x-row-count': String(rows.length),
    'x-export-scope': scope,
  };
  if (format === 'table') {
    return new Response(JSON.stringify({ columns, rows }), { headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } });
  }
  const name = exportFilename(scope, format);
  const body = format === 'csv' ? toCsv(columns, rows) : new Uint8Array(toXlsx(columns, rows));
  return new Response(body, {
    headers: {
      ...headers,
      'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : XLSX_MIME,
      'content-disposition': `attachment; filename="${name}"`,
    },
  });
}

export async function POST(req: Request) {
  // Downloads blocked (src/lib/features.ts): no file, no record.
  if (!downloadsEnabled()) return json({ error: 'downloads_disabled' }, 403);
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  if (rateLimited(`download:${clientKey(req)}`, 20)) return json({ error: 'rate' }, 429);
  const parsed = DownloadRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid', fields: parsed.error.issues.map((i) => i.path.join('.')) }, 400);
  const data = parsed.data;
  const file = await buildFile(data.query, data.format);
  // Bots get the open data but are not recorded. "table" is only the list that goes into
  // the map PDF: the PDF itself is recorded by the browser once it exists (/api/signup event).
  if (looksAutomated(data, 'action') || !file.ok || data.format === 'table') return file;
  // Every download of a signed-up visitor is recorded (download_registrations, EVENT)
  // before the file is handed over: no file when the record could not be saved.
  const failed = await storeOrFail('download', () => recordDownload(data, Number(file.headers.get('x-row-count'))));
  if (failed) return failed;
  if (sinkConfigured()) await deliverLead({ kind: 'download', ...data }).catch((err) => console.error('[download] extra sink', (err as Error).message));
  return file;
}

export async function GET(req: Request) {
  if (!downloadsEnabled()) return json({ error: 'downloads_disabled' }, 403);
  if (downloadRequiresEmail()) return json({ error: 'email_required' }, 405);
  const url = new URL(req.url);
  if (rateLimited(`download:${clientKey(req)}`, 20)) return json({ error: 'rate' }, 429);
  const f = url.searchParams.get('format');
  const format: Format = f === 'xlsx' || f === 'table' ? f : 'csv';
  return buildFile(url.searchParams.toString(), format);
}
