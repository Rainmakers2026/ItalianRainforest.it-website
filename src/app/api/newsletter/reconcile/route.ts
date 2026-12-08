import { json } from '@/lib/leads';
import { cronSecret } from '@/lib/newsletter/config';
import { reconcile } from '@/lib/newsletter/service';
import { bearerMatches } from '@/lib/newsletter/token';
import { storeConfigured } from '@/lib/supabase/store';
import { guardSummary, integrationsKilled } from '@/lib/integrations/guard';
import { reconcileSignupContacts } from '@/lib/supabase/signup-contacts-sync';
import { reconcileSignupWelcome } from '@/lib/supabase/signup-welcome';
import { reconcileUserRequests } from '@/lib/supabase/user-requests-sync';
import { reconcilePartnerNotifications } from '@/lib/supabase/partner-notifications';
import { acquireReconcileLock } from '@/lib/supabase/reconcile-lock';

/**
 * RAINFOREST RADAR reconciliation: double opt-in retries, confirmations seen late, missing
 * welcome emails, unsubscriptions missed by the webhook, Airtable retries; IRF - USERS
 * REQUESTS (Airtable, BECOME A PARTNER included), the SIGNUP list (Brevo) and the tracked
 * BECOME A PARTNER internal notifications (retry / stale claims). Each flow runs independently: one failing
 * never stops the others. Called every 10 minutes by Supabase Cron (supabase/sql/09); one run
 * at a time (lease lock, supabase/sql/12).
 * `Authorization: Bearer <NEWSLETTER_CRON_SECRET | CRON_SECRET>` (Vercel Cron sends GET).
 */
async function run(req: Request) {
  if (!bearerMatches(req.headers.get('authorization'), cronSecret())) return json({ error: 'unauthorized' }, 401);
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  // Kill switch: no flow runs (no Brevo / Airtable request, no row marked, no email).
  if (integrationsKilled()) return json({ ok: true, disabled: 'all', failed: [], report: {}, guard: guardSummary() });
  // One run at a time (lease lock in Supabase): an overlapping run stops before any call.
  let lease;
  try {
    lease = await acquireReconcileLock();
  } catch (err) {
    console.error('[reconcile:lock]', (err as Error).message);
    return json({ error: 'unavailable' }, 503);
  }
  if (!lease) return json({ ok: true, skipped: 'another run in progress', failed: [], report: {}, guard: guardSummary() });
  const flows = {
    newsletter: reconcile,
    userRequests: reconcileUserRequests,
    signupContacts: reconcileSignupContacts,
    signupWelcome: reconcileSignupWelcome,
    partnerNotifications: reconcilePartnerNotifications,
  };
  const results = await Promise.allSettled(Object.values(flows).map((f) => f())).finally(() => lease.release().catch(() => {}));
  const report: Record<string, unknown> = {};
  const failed: string[] = [];
  Object.keys(flows).forEach((name, i) => {
    const r = results[i]!;
    if (r.status === 'fulfilled') Object.assign(report, r.value);
    else {
      failed.push(name);
      console.error(`[reconcile:${name}]`, (r.reason as Error)?.message ?? 'error');
    }
  });
  // Counts and the gate state only — never an email, never a secret.
  return json({ ok: failed.length === 0, failed, report, guard: guardSummary() }, failed.length === Object.keys(flows).length ? 500 : 200);
}

export const GET = run;
export const POST = run;
export const maxDuration = 60;
