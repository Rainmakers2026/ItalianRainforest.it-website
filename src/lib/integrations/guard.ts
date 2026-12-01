import 'server-only';

/**
 * One gate in front of every outbound integration (Airtable, Brevo SIGNUP list, Brevo
 * RAINFOREST RADAR double opt-in, welcome email). Supabase always stores the submission;
 * the gate only decides whether it may leave Supabase now. A row that is not allowed stays
 * PENDING (nothing is marked as sent) and is picked up once the gate opens.
 *
 *   INTEGRATIONS_DISABLED          kill switch: "all", or a comma list of flows
 *                                  (airtable, brevo_signup, brevo_radar, welcome)
 *   INTEGRATIONS_EMAIL_ALLOWLIST   test recipients: exact addresses, "@domain" or
 *                                  "name+*@domain". On Vercel Preview it is REQUIRED:
 *                                  empty = nothing leaves (fail closed).
 *   INTEGRATIONS_SYNC_NOT_BEFORE   ISO date: rows created before it are never processed
 *                                  (keeps pre-existing records out of test runs).
 *   NEWSLETTER_WELCOME_ENABLED     "true" to send the RAINFOREST RADAR welcome (off by default).
 *   SIGNUP_WELCOME_ENABLED         "true" to send the SIGNUP welcome (off by default).
 */

export type Flow = 'airtable' | 'brevo_signup' | 'brevo_radar' | 'welcome' | 'welcome_signup';

const env = (k: string) => process.env[k]?.trim() ?? '';

function disabled(flow: Flow): boolean {
  const v = env('INTEGRATIONS_DISABLED').toLowerCase();
  if (!v) return false;
  const parts = v.split(',').map((s) => s.trim());
  return parts.includes('all') || parts.includes(flow);
}

const escape = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** Allowlist entry → matcher. "a@b.it" exact, "@b.it" domain, "qa+*@b.it" wildcard local part. */
function matcher(entry: string): (email: string) => boolean {
  const e = entry.trim().toLowerCase();
  if (!e) return () => false;
  if (e.startsWith('@')) return (email) => email.endsWith(e);
  if (e.includes('*')) {
    const re = new RegExp(`^${e.split('*').map(escape).join('[^@]*')}$`);
    return (email) => re.test(email);
  }
  return (email) => email === e;
}

function allowlisted(email: string): boolean {
  const list = env('INTEGRATIONS_EMAIL_ALLOWLIST');
  if (!list) return env('VERCEL_ENV') !== 'preview'; // Preview without a test allowlist: fail closed
  const e = email.trim().toLowerCase();
  return list.split(',').some((entry) => matcher(entry)(e));
}

function tooOld(createdAt: string | null | undefined): boolean {
  const nb = Date.parse(env('INTEGRATIONS_SYNC_NOT_BEFORE'));
  if (!Number.isFinite(nb) || !createdAt) return false;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && t < nb;
}

/** May this record leave Supabase through this flow now? */
export function outboundAllowed(flow: Flow, email: string, createdAt?: string | null): boolean {
  if (disabled(flow)) return false;
  if (flow === 'welcome' && env('NEWSLETTER_WELCOME_ENABLED').toLowerCase() !== 'true') return false;
  if (flow === 'welcome_signup' && env('SIGNUP_WELCOME_ENABLED').toLowerCase() !== 'true') return false;
  if (!allowlisted(email)) return false;
  return !tooOld(createdAt);
}

/** Non-secret summary for the reconciliation report (never a value of a secret, never an email). */
export function guardSummary() {
  return {
    disabled: env('INTEGRATIONS_DISABLED') || null,
    allowlist: env('INTEGRATIONS_EMAIL_ALLOWLIST') ? 'set' : env('VERCEL_ENV') === 'preview' ? 'missing (preview: closed)' : 'none',
    notBefore: env('INTEGRATIONS_SYNC_NOT_BEFORE') || null,
    welcome: env('NEWSLETTER_WELCOME_ENABLED').toLowerCase() === 'true',
    signupWelcome: env('SIGNUP_WELCOME_ENABLED').toLowerCase() === 'true',
  };
}
