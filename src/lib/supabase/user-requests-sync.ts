import 'server-only';
import {
  AirtableError,
  partnerRequestFields,
  upsertBySupabaseId,
  userRequestFields,
  type UserRequestRow,
  type UserRequestTable,
} from '../newsletter/airtable';
import { outboundAllowed } from '../integrations/guard';
import { airtableUserRequestsConfig } from '../newsletter/config';
import { deploymentEnvironment } from './environment';
import { getSupabase } from './server';

/**
 * Supabase → Airtable "IRF - USERS REQUESTS" (one-way; Supabase stays the source).
 *
 *   download_registrations           REGISTRATION rows → MAP DOWNLOAD / DATABASE DOWNLOAD - FULL / - FILTERED
 *   sharing_is_caring_registrations  REGISTRATION rows → EMBED MAP / EMBED DATABASE
 *   database_update_requests         every request     → DATABASE UPDATE REQUEST (+ TYPE OF REQUEST)
 *   partner_requests                 every request     → BECOME A PARTNER (TYPE OF REQUEST + REQUEST SOURCE,
 *                                                        LANGUAGE, PHONE NUMBER if given; Assignee never sent)
 *
 * Later EVENT rows (each download / copy) are analytics: SKIPPED, never synced.
 * Key: "SUPABASE ID" = "<table>:<id>" (unique across the three tables). Idempotent upsert;
 * a row is SYNCED only once Airtable returned the record; failures → ERROR with attempts and
 * a next attempt (5, 20, 80 min … 24 h), retried by the reconciliation. The operative fields
 * (REVIEW STATUS, STATUS, INTERNAL NOTES) are never written. Logs: table + code only.
 */

const COLUMNS: Record<UserRequestTable, string> = {
  download_registrations:
    'id, created_at, email, first_name, last_name, page_section, cta, request_type, download_scope, privacy_consent, newsletter_consent, entry_type, environment, airtable_sync_status, airtable_sync_attempts',
  sharing_is_caring_registrations:
    'id, created_at, email, first_name, last_name, embed_kind, privacy_consent, newsletter_consent, entry_type, environment, airtable_sync_status, airtable_sync_attempts',
  database_update_requests:
    'id, created_at, email, first_name, last_name, change_type, organization_name, website, details, privacy_consent, newsletter_consent, environment, airtable_sync_status, airtable_sync_attempts',
  partner_requests:
    'id, created_at, email, first_name, last_name, phone, organization_name, website, role, message, locale, privacy_consent, environment, airtable_sync_status, airtable_sync_attempts',
};
/** Tables with one row per request (no REGISTRATION / EVENT distinction). */
const EVERY_ROW: readonly UserRequestTable[] = ['database_update_requests', 'partner_requests'];
export const USER_REQUEST_TABLES = Object.keys(COLUMNS) as UserRequestTable[];
/**
 * Every table records the environment that stored the row (supabase/sql/14 and 15): every read and write is
 * restricted to the CURRENT environment — Preview and Production (shared Supabase) never sync each other's
 * rows, and rows of uncertain origin (environment NULL, before 14 / 15) are never processed.
 */
type Eq<Q> = { eq(column: string, value: string | number): Q };
function scoped<Q>(_table: UserRequestTable, q: Q): Q {
  return (q as unknown as Eq<Q>).eq('environment', deploymentEnvironment());
}

type Row = UserRequestRow & {
  entry_type?: 'REGISTRATION' | 'EVENT';
  environment?: string | null;
  airtable_sync_status: string;
  airtable_sync_attempts: number | null;
};
type Outcome = 'synced' | 'skipped' | 'error' | 'not_configured' | 'held';

const backoff = (attempts: number) => new Date(Date.now() + Math.min(5 * 4 ** Math.max(0, attempts - 1), 1440) * 60_000).toISOString();

async function mark(table: UserRequestTable, id: string | number, values: Record<string, unknown>) {
  const { error } = await scoped(table, getSupabase().from(table).update(values).eq('id', id));
  if (error) throw new Error(`Supabase ${table} failed (${error.code || 'network'})`);
}

/** Syncs one row (already stored in Supabase). Never throws: the outcome is recorded on the row. */
export async function syncUserRequestRow(table: UserRequestTable, row: Row): Promise<Outcome> {
  let cfg;
  try {
    cfg = airtableUserRequestsConfig();
  } catch (err) {
    console.error('[airtable:user-requests] configuration', (err as Error).message);
    return 'error';
  }
  if (!cfg) return 'not_configured'; // stays PENDING: synced once the configuration exists
  if (row.airtable_sync_status === 'SKIPPED' || row.airtable_sync_status === 'SYNCED') return 'skipped';
  // Another environment's row (or of uncertain origin): never touched from here.
  if (row.environment !== deploymentEnvironment()) return 'held';
  if (!EVERY_ROW.includes(table) && row.entry_type !== 'REGISTRATION') {
    await mark(table, row.id, { airtable_sync_status: 'SKIPPED' });
    return 'skipped';
  }
  // Gate (kill switch, Preview test allowlist, activation date): stays PENDING.
  if (!outboundAllowed('airtable', row.email, row.created_at)) return 'held';
  try {
    const fields = table === 'partner_requests' ? partnerRequestFields(row) : userRequestFields(table, row);
    const recordId = await upsertBySupabaseId(cfg, cfg.tableId, fields);
    await mark(table, row.id, {
      airtable_record_id: recordId,
      airtable_sync_status: 'SYNCED',
      airtable_synced_at: new Date().toISOString(),
      airtable_sync_error: null,
      airtable_next_attempt_at: null,
    });
    return 'synced';
  } catch (err) {
    const code = err instanceof AirtableError ? `${err.status} ${err.code}`.trim() : 'error';
    const attempts = (row.airtable_sync_attempts ?? 0) + 1;
    console.error(`[airtable:user-requests] ${table}`, err instanceof Error ? err.message : 'error');
    await mark(table, row.id, {
      airtable_sync_status: 'ERROR',
      airtable_sync_error: code.slice(0, 80),
      airtable_sync_attempts: attempts,
      airtable_next_attempt_at: backoff(attempts),
    }).catch(() => {});
    return 'error';
  }
}

/** Right after a submission was stored (best effort: the reconciliation catches up). */
export async function syncUserRequestByRequestId(table: UserRequestTable, requestId: string): Promise<Outcome> {
  if (!airtableUserRequestsConfigSafe()) return 'not_configured';
  try {
    const { data, error } = await scoped(table, getSupabase().from(table).select(COLUMNS[table]).eq('request_id', requestId)).limit(1);
    if (error) throw new Error(`Supabase ${table} failed (${error.code || 'network'})`);
    const row = (data as unknown as Row[] | null)?.[0];
    return row ? await syncUserRequestRow(table, row) : 'skipped';
  } catch (err) {
    console.error('[airtable:user-requests]', (err as Error).message);
    return 'error';
  }
}

/**
 * BECOME A PARTNER, right after the submission. Preview and Production share the Supabase project,
 * so on the Preview (VERCEL_ENV=preview) a request that may not leave NOW (Airtable not configured,
 * kill switch, address not in the test allowlist, cut-off date) is marked SKIPPED for good: no
 * reconciliation — of the Preview or, later, of Production — can ever sync a Preview submission
 * the Preview itself did not sync. Production / local: unchanged (held rows stay PENDING and are
 * synced once the gate opens).
 */
export async function syncPartnerRequestAfterSubmission(requestId: string): Promise<Outcome> {
  const out = await syncUserRequestByRequestId('partner_requests', requestId);
  if (process.env.VERCEL_ENV?.trim() !== 'preview' || (out !== 'held' && out !== 'not_configured')) return out;
  try {
    const { error } = await getSupabase()
      .from('partner_requests')
      .update({
        airtable_sync_status: 'SKIPPED',
        airtable_sync_error: `preview submission: ${out === 'held' ? 'not allowed' : 'not configured'}`,
      })
      .eq('request_id', requestId)
      .eq('environment', deploymentEnvironment())
      .eq('airtable_sync_status', 'PENDING');
    if (error) throw new Error(`Supabase partner_requests failed (${error.code || 'network'})`);
    return 'skipped';
  } catch (err) {
    console.error('[airtable:user-requests]', (err as Error).message);
    return 'error';
  }
}

function airtableUserRequestsConfigSafe() {
  try {
    return airtableUserRequestsConfig();
  } catch {
    return null;
  }
}

export type UserRequestsReport = { userRequestsSynced: number; userRequestsErrors: number };

/** Reconciliation: PENDING / ERROR rows that are due, oldest first, per table. */
export async function reconcileUserRequests(limit = 25): Promise<UserRequestsReport> {
  const r: UserRequestsReport = { userRequestsSynced: 0, userRequestsErrors: 0 };
  if (!airtableUserRequestsConfigSafe()) return r;
  const now = new Date().toISOString();
  for (const table of USER_REQUEST_TABLES) {
    let q = scoped(
      table,
      getSupabase().from(table).select(`${COLUMNS[table]}, airtable_next_attempt_at`).in('airtable_sync_status', ['PENDING', 'ERROR']),
    );
    if (!EVERY_ROW.includes(table)) q = q.eq('entry_type', 'REGISTRATION');
    const { data, error } = await q.order('created_at', { ascending: true }).limit(limit);
    if (error) {
      console.error(`[airtable:user-requests] reconcile ${table} (${error.code || 'network'})`);
      continue;
    }
    for (const row of (data as unknown as (Row & { airtable_next_attempt_at: string | null })[]) ?? []) {
      if (row.airtable_next_attempt_at && row.airtable_next_attempt_at > now) continue;
      if ((row.airtable_sync_attempts ?? 0) >= 10) continue;
      const out = await syncUserRequestRow(table, row);
      if (out === 'synced') r.userRequestsSynced++;
      if (out === 'error') r.userRequestsErrors++;
    }
  }
  return r;
}
