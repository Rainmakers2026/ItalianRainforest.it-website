import 'server-only';
import { isQaTestAddress, notificationAllowed } from '../integrations/guard';
import { notificationsConfigured, notifyInternal } from '../notifications/internal';
import { partnerNotification, type PartnerNotificationRow } from '../notifications/triggers';
import { deploymentEnvironment } from './environment';
import { getSupabase } from './server';

/**
 * BECOME A PARTNER → internal notification (Brevo SMTP → INTERNAL_NOTIFICATION_EMAIL, subject
 * "ITALIAN RAINFOREST – BECOME A PARTNER"), tracked on partner_requests (supabase/sql/13), at most
 * once per request:
 *
 *   PENDING → CLAIMED   conditional update (only from PENDING / RETRY): one server instance wins,
 *                       a retry / second instance / repeated submission can never send it again
 *   CLAIMED → SENT      accepted by SMTP (message id kept)
 *   CLAIMED → RETRY     certainly not delivered (refused, never connected, rate cap): retried by the
 *                       existing reconciliation (Supabase Cron 09 + lease lock 12) with back-off
 *                       5, 20, 80 min … 24 h, at most 10 attempts
 *   CLAIMED → AMBIGUOUS the outcome is unknown (timeout, connection lost after the hand-over) or a
 *                       claim left by a crashed instance (> 10 min): NEVER resent automatically
 *   → SKIPPED           at submission time: notifications off (INTERNAL_NOTIFICATIONS_DISABLED),
 *                       SMTP not configured, Preview address not allowlisted, QA test record
 *
 * Environment (supabase/sql/14): Preview and Production share the Supabase project; every read,
 * claim and update below is restricted to rows stored by THIS environment (`environment` column,
 * set by the server). A row of the other environment — or of uncertain origin (NULL) — is never
 * claimed, retried, marked AMBIGUOUS or notified from here.
 *
 * The reconciliation never marks a row SKIPPED: a row this environment may not send right now is
 * left as it is. Logs: status and code only — never an address or a value of the request.
 */

const TABLE = 'partner_requests';
const COLUMNS =
  'id, created_at, email, first_name, last_name, phone, organization_name, website, role, message, locale, page_path, page_section, cta, environment, notification_status, notification_attempts, notification_next_attempt_at';
export const PARTNER_NOTIFICATION_MAX_ATTEMPTS = 10;
/** A claim older than this was left by an instance that died mid-send: the outcome is unknown. */
export const STALE_CLAIM_MS = 10 * 60_000;
/** Never-attempted rows older than this are not picked up by the reconciliation (no late surprises). */
const PENDING_WINDOW_MS = 24 * 60 * 60_000;

type Row = PartnerNotificationRow & {
  created_at: string;
  environment?: string | null;
  notification_status: string;
  notification_attempts: number | null;
  notification_next_attempt_at: string | null;
};
export type PartnerNotifyOutcome = 'sent' | 'retry' | 'ambiguous' | 'skipped' | 'held' | 'not_claimed' | 'error';

const backoff = (attempts: number) => new Date(Date.now() + Math.min(5 * 4 ** Math.max(0, attempts - 1), 1440) * 60_000).toISOString();
const nowIso = () => new Date().toISOString();

async function markFrom(id: string | number, from: string[], values: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from(TABLE)
    .update(values)
    .eq('id', id)
    .eq('environment', deploymentEnvironment())
    .in('notification_status', from)
    .select('id');
  if (error) throw new Error(`Supabase ${TABLE} failed (${error.code || 'network'})`);
  return Array.isArray(data) && data.length > 0;
}

/** Why this environment may not send this notification now (null = it may). */
function blocker(email: string): string | null {
  if (isQaTestAddress(email)) return 'qa test record';
  if (process.env.INTERNAL_NOTIFICATIONS_DISABLED?.trim().toLowerCase() === 'true') return 'disabled';
  if (!notificationsConfigured()) return 'not_configured';
  if (!notificationAllowed(email)) return 'not_allowlisted';
  return null;
}

/**
 * One row. `mode`: "submission" (right after the request was stored: a blocked notification is
 * SKIPPED for good) or "reconcile" (a blocked notification is left untouched). Never throws.
 */
export async function processPartnerNotification(row: Row, mode: 'submission' | 'reconcile'): Promise<PartnerNotifyOutcome> {
  try {
    if (row.notification_status !== 'PENDING' && row.notification_status !== 'RETRY') return 'not_claimed';
    // Another environment's row (or of uncertain origin): never touched from here.
    if (row.environment !== deploymentEnvironment()) return 'held';
    const blocked = blocker(row.email);
    if (blocked) {
      if (mode === 'reconcile') return 'held';
      await markFrom(row.id, ['PENDING'], { notification_status: 'SKIPPED', notification_error: blocked });
      return 'skipped';
    }
    const attempts = (row.notification_attempts ?? 0) + 1;
    const claimed = await markFrom(row.id, ['PENDING', 'RETRY'], {
      notification_status: 'CLAIMED',
      notification_claimed_at: nowIso(),
      notification_attempts: attempts,
      notification_error: null,
    });
    if (!claimed) return 'not_claimed'; // another instance / run has it
    const res = await notifyInternal(partnerNotification(row));
    if (res.ok) {
      await markFrom(row.id, ['CLAIMED'], {
        notification_status: 'SENT',
        notification_sent_at: nowIso(),
        notification_message_id: res.messageId.slice(0, 200) || null,
        notification_next_attempt_at: null,
      });
      return 'sent';
    }
    if (res.reason === 'smtp_error' && res.delivery !== 'not_sent') {
      await markFrom(row.id, ['CLAIMED'], {
        notification_status: 'AMBIGUOUS',
        notification_error: `unknown outcome (${res.code ?? 'error'})`.slice(0, 80),
      });
      console.error('[notify:partner] ambiguous SMTP outcome: not resent automatically');
      return 'ambiguous';
    }
    // Certainly not delivered (refused, never connected, rate cap, configuration changed mid-way): retry later.
    await markFrom(row.id, ['CLAIMED'], {
      notification_status: 'RETRY',
      notification_error: `${res.reason}${res.code ? ` ${res.code}` : ''}`.slice(0, 80),
      notification_next_attempt_at: backoff(attempts),
    });
    return 'retry';
  } catch (err) {
    console.error('[notify:partner]', (err as Error).message);
    return 'error';
  }
}

/** Right after /api/partner stored a NEW request. */
export async function notifyPartnerRequestByRequestId(requestId: string): Promise<PartnerNotifyOutcome> {
  try {
    const { data, error } = await getSupabase()
      .from(TABLE)
      .select(COLUMNS)
      .eq('request_id', requestId)
      .eq('environment', deploymentEnvironment())
      .limit(1);
    if (error) throw new Error(`Supabase ${TABLE} failed (${error.code || 'network'})`);
    const row = (data as unknown as Row[] | null)?.[0];
    return row ? await processPartnerNotification(row, 'submission') : 'not_claimed';
  } catch (err) {
    console.error('[notify:partner]', (err as Error).message);
    return 'error';
  }
}

export type PartnerNotificationsReport = {
  partnerNotificationsSent: number;
  partnerNotificationsRetry: number;
  partnerNotificationsAmbiguous: number;
};

/** Reconciliation (existing scheduler and lock): stale claims → AMBIGUOUS, then due PENDING / RETRY rows. */
export async function reconcilePartnerNotifications(limit = 25): Promise<PartnerNotificationsReport> {
  const r: PartnerNotificationsReport = { partnerNotificationsSent: 0, partnerNotificationsRetry: 0, partnerNotificationsAmbiguous: 0 };
  const sb = getSupabase();
  const env = deploymentEnvironment();
  const stale = await sb
    .from(TABLE)
    .update({ notification_status: 'AMBIGUOUS', notification_error: 'claim not completed (instance stopped): not resent' })
    .eq('environment', env)
    .eq('notification_status', 'CLAIMED')
    .lt('notification_claimed_at', new Date(Date.now() - STALE_CLAIM_MS).toISOString())
    .select('id');
  if (stale.error) throw new Error(`Supabase ${TABLE} failed (${stale.error.code || 'network'})`);
  r.partnerNotificationsAmbiguous += stale.data?.length ?? 0;

  const { data, error } = await sb
    .from(TABLE)
    .select(COLUMNS)
    .eq('environment', env)
    .in('notification_status', ['PENDING', 'RETRY'])
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw new Error(`Supabase ${TABLE} failed (${error.code || 'network'})`);
  const now = Date.now();
  for (const row of (data as unknown as Row[] | null) ?? []) {
    if (row.notification_next_attempt_at && Date.parse(row.notification_next_attempt_at) > now) continue;
    if ((row.notification_attempts ?? 0) >= PARTNER_NOTIFICATION_MAX_ATTEMPTS) continue;
    if (row.notification_status === 'PENDING' && now - Date.parse(row.created_at) > PENDING_WINDOW_MS) continue;
    const out = await processPartnerNotification(row, 'reconcile');
    if (out === 'sent') r.partnerNotificationsSent++;
    if (out === 'retry') r.partnerNotificationsRetry++;
    if (out === 'ambiguous') r.partnerNotificationsAmbiguous++;
  }
  return r;
}
