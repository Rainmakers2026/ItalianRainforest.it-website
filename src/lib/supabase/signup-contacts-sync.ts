import 'server-only';
import { outboundAllowed } from '../integrations/guard';
import { BrevoError, upsertContactInList } from '../newsletter/brevo';
import { brevoSignupConfig } from '../newsletter/config';
import { deploymentEnvironment } from './environment';
import { getSupabase } from './server';
import { sendSignupWelcome } from './signup-welcome';

/**
 * Supabase → Brevo "LISTA SIGNUP CONTACTS ITALIAN RAINFOREST" (one-way; Supabase stays the source).
 *
 *   download_registrations           REGISTRATION rows (later EVENT rows: SKIPPED)
 *   sharing_is_caring_registrations  REGISTRATION rows (later EVENT rows: SKIPPED)
 *   database_update_requests         every request
 *
 * One Brevo contact per email across the three tables: Brevo identifies contacts by email,
 * and a row whose email is already SYNCED elsewhere reuses that contact without a call
 * (unless it brings a first / last name the earlier rows did not have). Only the SIGNUP list
 * is added — never RAINFOREST RADAR (a sign-up is not a newsletter consent), never a
 * blocklist or unsubscription change. No email is sent from here (the SIGNUP welcome is
 * STEP 2). Independent of the Airtable sync: one failing never blocks the other.
 * Failures → ERROR, attempts, next attempt (5, 20, 80 min … 24 h, max 10), retried by the
 * reconciliation. Logs: table + code only, never an email.
 *
 * Environment (supabase/sql/15): every read, write and contact lookup is restricted to the rows of the CURRENT
 * environment (shared Supabase): Preview never syncs, deduplicates against or marks a Production row, and the
 * reverse; rows of uncertain origin (environment NULL) are never processed. Brevo targets: see
 * src/lib/integrations/targets.ts (the Preview may not write to the production SIGNUP list).
 */

export type SignupTable = 'download_registrations' | 'sharing_is_caring_registrations' | 'database_update_requests';
export const SIGNUP_TABLES: SignupTable[] = ['download_registrations', 'sharing_is_caring_registrations', 'database_update_requests'];

const SYNC = 'environment, brevo_contact_id, brevo_sync_status, brevo_sync_attempts, brevo_next_attempt_at';
const COLUMNS: Record<SignupTable, string> = {
  download_registrations: `id, created_at, email, first_name, last_name, entry_type, ${SYNC}`,
  sharing_is_caring_registrations: `id, created_at, email, first_name, last_name, entry_type, ${SYNC}`,
  database_update_requests: `id, created_at, email, first_name, last_name, ${SYNC}`,
};

type Row = {
  id: string | number;
  created_at: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  entry_type?: 'REGISTRATION' | 'EVENT';
  environment?: string | null;
  brevo_contact_id: string | null;
  brevo_sync_status: string;
  brevo_sync_attempts: number | null;
  brevo_next_attempt_at: string | null;
};
export type SignupOutcome = 'synced' | 'deduplicated' | 'skipped' | 'held' | 'error' | 'not_configured';

const backoff = (attempts: number) => new Date(Date.now() + Math.min(5 * 4 ** Math.max(0, attempts - 1), 1440) * 60_000).toISOString();
const norm = (e: string) => e.trim().toLowerCase();

function configSafe() {
  try {
    return brevoSignupConfig();
  } catch (err) {
    console.error('[brevo:signup] configuration', (err as Error).message);
    return null;
  }
}

async function mark(table: SignupTable, id: string | number, values: Record<string, unknown>) {
  const { error } = await getSupabase().from(table).update(values).eq('id', id).eq('environment', deploymentEnvironment());
  if (error) throw new Error(`Supabase ${table} failed (${error.code || 'network'})`);
}

/** A Brevo contact already created for this email by any of the three tables, in the current environment. */
async function knownContact(email: string): Promise<{ id: string; named: boolean } | null> {
  let found: { id: string; named: boolean } | null = null;
  for (const table of SIGNUP_TABLES) {
    const { data, error } = await getSupabase()
      .from(table)
      .select('brevo_contact_id, first_name')
      .eq('email', email)
      .eq('environment', deploymentEnvironment())
      .eq('brevo_sync_status', 'SYNCED')
      .not('brevo_contact_id', 'is', null)
      .limit(1);
    if (error) throw new Error(`Supabase ${table} failed (${error.code || 'network'})`);
    const r = (data as unknown as { brevo_contact_id: string; first_name?: string | null }[] | null)?.[0];
    if (!r) continue;
    const withName = !!r.first_name?.trim();
    if (!found || (withName && !found.named)) found = { id: String(r.brevo_contact_id), named: withName };
    if (found.named) break;
  }
  return found;
}

/** Syncs one row (already stored in Supabase). Never throws: the outcome is recorded on the row. */
export async function syncSignupContactRow(table: SignupTable, row: Row): Promise<SignupOutcome> {
  const cfg = configSafe();
  if (!cfg) return 'not_configured'; // stays PENDING: synced once the configuration exists
  if (row.brevo_sync_status === 'SYNCED' || row.brevo_sync_status === 'SKIPPED') return 'skipped';
  // Another environment's row (or of uncertain origin): never touched from here.
  if (row.environment !== deploymentEnvironment()) return 'held';
  if (table !== 'database_update_requests' && row.entry_type !== 'REGISTRATION') {
    await mark(table, row.id, { brevo_sync_status: 'SKIPPED' });
    return 'skipped';
  }
  if (!outboundAllowed('brevo_signup', row.email, row.created_at)) return 'held';
  const email = norm(row.email);
  const first = row.first_name?.trim() ?? '';
  const last = row.last_name?.trim() ?? '';
  try {
    const known = await knownContact(email);
    if (known && (!first || known.named)) {
      await mark(table, row.id, {
        brevo_contact_id: known.id,
        brevo_sync_status: 'SYNCED',
        brevo_synced_at: new Date().toISOString(),
        brevo_sync_error: null,
        brevo_next_attempt_at: null,
      });
      // Welcome: one per email (register), so a known contact is normally already welcomed.
      await sendSignupWelcome(table, row);
      return 'deduplicated';
    }
    const id = await upsertContactInList(cfg, { email, listId: cfg.listId, attributes: { FIRSTNAME: first, LASTNAME: last } });
    await mark(table, row.id, {
      brevo_contact_id: String(id),
      brevo_sync_status: 'SYNCED',
      brevo_synced_at: new Date().toISOString(),
      brevo_sync_error: null,
      brevo_next_attempt_at: null,
    });
    // In the SIGNUP list: "WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST" (once per email; never throws).
    await sendSignupWelcome(table, row);
    return 'synced';
  } catch (err) {
    const code = err instanceof BrevoError ? `${err.status} ${err.code}`.trim() : 'error';
    const attempts = (row.brevo_sync_attempts ?? 0) + 1;
    console.error(`[brevo:signup] ${table}`, err instanceof Error ? err.message : 'error');
    await mark(table, row.id, {
      brevo_sync_status: 'ERROR',
      brevo_sync_error: code.slice(0, 80),
      brevo_sync_attempts: attempts,
      brevo_next_attempt_at: backoff(attempts),
    }).catch(() => {});
    return 'error';
  }
}

/** Right after a submission was stored (best effort: the reconciliation catches up). */
export async function syncSignupContactByRequestId(table: SignupTable, requestId: string): Promise<SignupOutcome> {
  if (!configSafe()) return 'not_configured';
  try {
    const { data, error } = await getSupabase()
      .from(table)
      .select(COLUMNS[table])
      .eq('request_id', requestId)
      .eq('environment', deploymentEnvironment())
      .limit(1);
    if (error) throw new Error(`Supabase ${table} failed (${error.code || 'network'})`);
    const row = (data as unknown as Row[] | null)?.[0];
    return row ? await syncSignupContactRow(table, row) : 'skipped';
  } catch (err) {
    console.error('[brevo:signup]', (err as Error).message);
    return 'error';
  }
}

export type SignupContactsReport = { signupSynced: number; signupDeduplicated: number; signupErrors: number; signupHeld: number };

/** Reconciliation: PENDING / ERROR rows that are due, oldest first, per table. */
export async function reconcileSignupContacts(limit = 25): Promise<SignupContactsReport> {
  const r: SignupContactsReport = { signupSynced: 0, signupDeduplicated: 0, signupErrors: 0, signupHeld: 0 };
  if (!configSafe()) return r;
  const now = new Date().toISOString();
  for (const table of SIGNUP_TABLES) {
    let q = getSupabase()
      .from(table)
      .select(COLUMNS[table])
      .eq('environment', deploymentEnvironment())
      .in('brevo_sync_status', ['PENDING', 'ERROR']);
    if (table !== 'database_update_requests') q = q.eq('entry_type', 'REGISTRATION');
    const { data, error } = await q.order('created_at', { ascending: true }).limit(limit);
    if (error) {
      console.error(`[brevo:signup] reconcile ${table} (${error.code || 'network'})`);
      continue;
    }
    for (const row of (data as unknown as Row[]) ?? []) {
      if (row.brevo_next_attempt_at && row.brevo_next_attempt_at > now) continue;
      if ((row.brevo_sync_attempts ?? 0) >= 10) continue;
      const out = await syncSignupContactRow(table, row);
      if (out === 'synced') r.signupSynced++;
      if (out === 'deduplicated') r.signupDeduplicated++;
      if (out === 'error') r.signupErrors++;
      if (out === 'held') r.signupHeld++;
    }
  }
  return r;
}
