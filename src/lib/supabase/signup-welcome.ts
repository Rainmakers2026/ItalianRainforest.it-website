import 'server-only';
import { outboundAllowed } from '../integrations/guard';
import { BrevoError, sendTemplate } from '../newsletter/brevo';
import { brevoSignupConfig, type BrevoSignupConfig } from '../newsletter/config';
import { deploymentEnvironment } from './environment';
import { getSupabase } from './server';

/**
 * "WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST": ONE welcome per email address, whatever the
 * entry point (download filtered / full, map files, Sharing is Caring, update request) or the
 * number of sign-ups. One mechanism only: Brevo transactional API (POST /v3/smtp/email) with
 * the saved bilingual template (BREVO_SIGNUP_TEMPLATE_ID) — no Brevo list automation for it.
 *
 * Sent right after the contact is in the Brevo SIGNUP list (signup-contacts-sync.ts). Register:
 * signup_welcome_emails (migration 10), unique email, CLAIMED before Brevo is called, so a
 * retry, a second sign-up or another entry point never sends again.
 *   SENT       accepted by Brevo (message id recorded)
 *   RETRY      refused for sure (4xx incl. 429): retried by the reconciliation when due (max 5)
 *   AMBIGUOUS  no answer / 5xx: Brevo may have sent it → never resent automatically
 * Gate: SIGNUP_WELCOME_ENABLED=true + outbound gate (Preview allowlist). Never retroactive:
 * a sign-up that happened while the welcome was off is not welcomed later.
 *
 * Environment (supabase/sql/15): the register is unique per (environment, email). A Preview welcome never
 * blocks the Production one for the same address (and the reverse), and each environment retries only its
 * own claims; claims of uncertain origin (environment NULL) are never retried.
 */

const T = 'signup_welcome_emails';
type Source = 'download_registrations' | 'sharing_is_caring_registrations' | 'database_update_requests';
export type SignupWelcomeOutcome = 'sent' | 'already' | 'held' | 'not_configured' | 'retry' | 'ambiguous' | 'error';

const backoff = (attempts: number) => new Date(Date.now() + Math.min(5 * 4 ** Math.max(0, attempts - 1), 1440) * 60_000).toISOString();

function configSafe(): (BrevoSignupConfig & { welcomeTemplateId: number }) | null {
  try {
    const c = brevoSignupConfig();
    return c && c.welcomeTemplateId ? (c as BrevoSignupConfig & { welcomeTemplateId: number }) : null;
  } catch {
    return null;
  }
}

type Claim = { id: string; email: string; template_id: number; attempts: number; first_name?: string | null; last_name?: string | null };

async function deliver(cfg: BrevoSignupConfig, c: Claim): Promise<SignupWelcomeOutcome> {
  const sb = getSupabase();
  try {
    const messageId = await sendTemplate(cfg, {
      templateId: c.template_id,
      email: c.email,
      name: [c.first_name, c.last_name].filter(Boolean).join(' '),
      // The template reads {{ contact.FIRSTNAME }} (synced just before); params as a fallback.
      params: { FIRSTNAME: c.first_name?.trim() ?? '' },
      tag: 'italian-rainforest-signup-welcome',
    });
    await sb
      .from(T)
      .update({
        status: 'SENT',
        brevo_message_id: messageId || null,
        sent_at: new Date().toISOString(),
        attempts: c.attempts + 1,
        last_error: null,
        next_attempt_at: null,
      })
      .eq('id', c.id)
      .eq('environment', deploymentEnvironment());
    console.info('[brevo:signup-welcome] accepted by Brevo');
    return 'sent';
  } catch (err) {
    const definite = err instanceof BrevoError && err.status >= 400 && err.status < 500;
    const code = err instanceof BrevoError ? `${err.status} ${err.code}`.trim() : 'error';
    const attempts = c.attempts + 1;
    await sb
      .from(T)
      .update(
        definite
          ? { status: 'RETRY', attempts, last_error: code.slice(0, 80), next_attempt_at: backoff(attempts) }
          : { status: 'AMBIGUOUS', attempts, last_error: code.slice(0, 80), next_attempt_at: null },
      )
      .eq('id', c.id)
      .eq('environment', deploymentEnvironment());
    console.error(`[brevo:signup-welcome] ${definite ? 'refused' : 'ambiguous'} (${code})`);
    return definite ? 'retry' : 'ambiguous';
  }
}

/** After the contact is in the SIGNUP list. Never throws. */
export async function sendSignupWelcome(
  source: Source,
  row: { id: string | number; email: string; created_at: string; first_name?: string | null; last_name?: string | null },
): Promise<SignupWelcomeOutcome> {
  const cfg = configSafe();
  if (!cfg) return 'not_configured';
  if (!outboundAllowed('welcome_signup', row.email, row.created_at)) return 'held';
  const email = row.email.trim().toLowerCase();
  try {
    const { data, error } = await getSupabase()
      .from(T)
      .insert({
        email,
        source_table: source,
        source_id: String(row.id),
        template_id: cfg.welcomeTemplateId,
        status: 'CLAIMED',
        environment: deploymentEnvironment(),
      })
      .select('id, email, template_id, attempts');
    if (error) {
      if (error.code === '23505') return 'already'; // this address was already welcomed (or claimed) in this environment
      console.error(`[brevo:signup-welcome] claim failed (${error.code || 'network'})`);
      return 'error';
    }
    const claim = (data as unknown as Claim[] | null)?.[0];
    if (!claim) return 'error';
    return await deliver(cfg, { ...claim, first_name: row.first_name, last_name: row.last_name });
  } catch (err) {
    console.error('[brevo:signup-welcome]', (err as Error).message);
    return 'error';
  }
}

/** Reconciliation: only RETRY rows (definite refusals), due, max 5 attempts. Never AMBIGUOUS. */
export async function reconcileSignupWelcome(limit = 10): Promise<{ signupWelcomeSent: number; signupWelcomeRetry: number }> {
  const r = { signupWelcomeSent: 0, signupWelcomeRetry: 0 };
  const cfg = configSafe();
  if (!cfg) return r;
  const now = new Date().toISOString();
  const { data, error } = await getSupabase()
    .from(T)
    .select('id, email, template_id, attempts, next_attempt_at, created_at')
    .eq('status', 'RETRY')
    .eq('environment', deploymentEnvironment())
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) {
    console.error(`[brevo:signup-welcome] reconcile (${error.code || 'network'})`);
    return r;
  }
  for (const row of (data as unknown as (Claim & { next_attempt_at: string | null; created_at: string })[]) ?? []) {
    if ((row.next_attempt_at && row.next_attempt_at > now) || row.attempts >= 5) continue;
    if (!outboundAllowed('welcome_signup', row.email, row.created_at)) continue;
    // Atomic re-claim: only one run may move RETRY → CLAIMED.
    const won = await getSupabase()
      .from(T)
      .update({ status: 'CLAIMED' })
      .eq('id', row.id)
      .eq('environment', deploymentEnvironment())
      .eq('status', 'RETRY')
      .select('id');
    if (!(won.data as unknown[] | null)?.length) continue;
    const out = await deliver(cfg, row);
    if (out === 'sent') r.signupWelcomeSent++;
    if (out === 'retry') r.signupWelcomeRetry++;
  }
  return r;
}
