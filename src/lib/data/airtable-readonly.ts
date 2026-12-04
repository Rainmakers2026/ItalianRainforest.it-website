import 'server-only';

/**
 * The ONLY module allowed to talk to Airtable.
 *
 * Italian Rainforest is READ-ONLY towards Airtable: this client exposes a single
 * `airtableGet` function, hard-codes `method: 'GET'` and rejects anything else at
 * runtime. scripts/check-airtable-readonly.mjs fails the build if any other file
 * references the Airtable API or if a write verb appears next to it.
 */

const API = 'https://api.airtable.com/v0';

export type AirtableConfig = { token: string; baseId: string; table: string; view?: string };

export function airtableConfigFromEnv(): AirtableConfig | null {
  const token = process.env.AIRTABLE_TOKEN;
  const baseId = process.env.AIRTABLE_BASE_ID;
  const table = process.env.AIRTABLE_TABLE;
  if (!token || !baseId || !table) return null;
  // The public read uses its own read-only token: never the CRM sync token (write access).
  if (process.env.AIRTABLE_SYNC_PAT && token === process.env.AIRTABLE_SYNC_PAT) {
    console.error('[data] AIRTABLE_TOKEN is the CRM sync token: live source disabled, snapshot used');
    return null;
  }
  return { token, baseId, table, view: process.env.AIRTABLE_VIEW || undefined };
}

type ListResponse = { records: { id: string; createdTime: string; fields: Record<string, unknown> }[]; offset?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Requests made by this process (read-only GETs): reported by the live check, never logged with data. */
export const requestCounter = { count: 0 };

/**
 * One read-only GET. Retries Airtable's rate limit (429, once after its 30 s penalty) and transient
 * 5xx / network errors (twice); every other error is final. Airtable allows 5 requests/second per base. 15 s timeout.
 * The response is never cached by fetch itself: the live dataset is cached as a whole,
 * after validation, by the data provider (unstable_cache).
 */
async function airtableGet<T = ListResponse>(cfg: AirtableConfig, url: string): Promise<T> {
  const init = {
    method: 'GET' as const,
    headers: { Authorization: `Bearer ${cfg.token}` },
    cache: 'no-store' as const,
  };
  if (init.method !== 'GET') throw new Error('Airtable client is read-only');
  for (let attempt = 0; ; attempt++) {
    requestCounter.count++;
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      if (attempt < 2) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw new Error(`Airtable read failed (network: ${(err as Error).name})`);
    }
    if (res.ok) return (await res.json()) as T;
    // Airtable's rate-limit penalty is 30 s: one wait, then give up (the last good dataset stays).
    if (res.status === 429 && attempt < 1) {
      await sleep(30_000);
      continue;
    }
    if (res.status >= 500 && attempt < 2) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    // Status only: never the body (it could echo request details).
    throw new Error(`Airtable read failed (${res.status})`);
  }
}

/**
 * Column names of the configured table, in order, from the Airtable Metadata API: names
 * only, never values. Shapes the downloadable files (new master columns appear as empty
 * headers). Null when unavailable (e.g. token without the schema.bases:read scope).
 */
export async function readTableColumns(cfg: AirtableConfig): Promise<string[] | null> {
  try {
    const meta = await airtableGet<{ tables: { id: string; name: string; fields: { name: string }[] }[] }>(
      cfg,
      `${API}/meta/bases/${encodeURIComponent(cfg.baseId)}/tables`,
    );
    const table = meta.tables.find((t) => t.id === cfg.table || t.name === cfg.table);
    return table ? table.fields.map((f) => f.name) : null;
  } catch {
    return null;
  }
}

/**
 * Reads every record of the configured table/view, following pagination. `fields` is the
 * public allowlist: only those columns are requested, so reserved values (REFERENCE,
 * REFERENCE SURNAME / NAME, INFORMATION SOURCE, PHONE, EMAIL) are never even fetched.
 */
export async function readAllRecords(cfg: AirtableConfig, fields: readonly string[]) {
  const out: ListResponse['records'] = [];
  let offset: string | undefined;
  let pages = 0;
  do {
    const params = new URLSearchParams({ pageSize: '100' });
    for (const f of fields) params.append('fields[]', f);
    if (cfg.view) params.set('view', cfg.view);
    if (offset) params.set('offset', offset);
    const page = await airtableGet(cfg, `${API}/${encodeURIComponent(cfg.baseId)}/${encodeURIComponent(cfg.table)}?${params}`);
    out.push(...page.records);
    offset = page.offset;
    // Stay well under 5 requests/second; cap the pages so a misconfigured view cannot loop.
    if (offset) await sleep(250);
    if (++pages > 500) throw new Error('Airtable read aborted: more than 50,000 records');
  } while (offset);
  return out;
}
