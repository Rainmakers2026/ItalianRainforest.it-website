import 'server-only';
import { flowTargetsAllowed, targetsSummary } from './targets';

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
 *   NEWSLETTER_WELCOME_ACTIVE_FROM ISO date, MANDATORY for the RADAR welcome: only a consent
 *                                  cycle CONFIRMED at or after it is welcomed (never retroactive).
 *   SIGNUP_WELCOME_ACTIVE_FROM     ISO date, MANDATORY for the SIGNUP welcome: only a
 *                                  REGISTRATION created at or after it is welcomed.
 *                                  Missing or invalid date = no welcome at all.
 *
 * Always excluded, whatever the configuration: the fictitious QA records
 * (test-irf-qa+…@example.com). With INTEGRATIONS_DISABLED=all the Brevo and Airtable HTTP
 * clients refuse every request (assertOutboundOpen) and the reconciliation stops before any
 * flow runs: nothing leaves, nothing is marked.
 *
 * Targets per environment (targets.ts): outside Production the production Brevo lists / Airtable CRM tables
 * are refused (the row stays PENDING), GOCCE never.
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

/** The fictitious QA records of the earlier test runs: never sent to any integration. */
export const QA_TEST_ADDRESS = /^test-irf-qa\+[^@]*@example\.com$/i;
export const isQaTestAddress = (email: string) => QA_TEST_ADDRESS.test(email.trim());

/** INTEGRATIONS_DISABLED=all: every outbound integration is off. */
export const integrationsKilled = () => disabled('all' as Flow);

export class OutboundDisabledError extends Error {
  constructor(service: string) {
    super(`${service}: outbound integrations disabled (INTEGRATIONS_DISABLED)`);
  }
}

/** Backstop in the HTTP clients: no Brevo / Airtable request at all while the kill switch is on. */
export function assertOutboundOpen(service: 'brevo' | 'airtable') {
  if (integrationsKilled()) throw new OutboundDisabledError(service);
}

const WELCOME_FROM: Partial<Record<Flow, string>> = {
  welcome: 'NEWSLETTER_WELCOME_ACTIVE_FROM',
  welcome_signup: 'SIGNUP_WELCOME_ACTIVE_FROM',
};
const validDate = (s: string) => (/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) ? Date.parse(s) : NaN);

/**
 * Welcome flows only: the activation date is mandatory, and the event that earns the welcome
 * (the registration for SIGNUP, the confirmation of the consent cycle for RADAR) must be at
 * or after it. A retry of a welcome claimed after the activation stays allowed.
 */
function welcomeActive(flow: Flow, eventAt: string | null | undefined): boolean {
  const from = validDate(env(WELCOME_FROM[flow]!));
  if (!Number.isFinite(from) || !eventAt) return false;
  const t = Date.parse(eventAt);
  return Number.isFinite(t) && t >= from;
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

/**
 * May this record leave Supabase through this flow now? `eventAt` (welcome flows): when the
 * welcome was earned — registration (SIGNUP) or confirmation of the consent cycle (RADAR).
 */
export function outboundAllowed(flow: Flow, email: string, createdAt?: string | null, eventAt?: string | null): boolean {
  if (disabled(flow)) return false;
  if (isQaTestAddress(email)) return false;
  if (!flowTargetsAllowed(flow)) return false;
  if (flow === 'welcome' && env('NEWSLETTER_WELCOME_ENABLED').toLowerCase() !== 'true') return false;
  if (flow === 'welcome_signup' && env('SIGNUP_WELCOME_ENABLED').toLowerCase() !== 'true') return false;
  if ((flow === 'welcome' || flow === 'welcome_signup') && !welcomeActive(flow, eventAt ?? createdAt)) return false;
  if (!allowlisted(email)) return false;
  return !tooOld(createdAt);
}

/**
 * Internal notifications (team inbox): outside Production they are a test tool, so on Vercel
 * Preview a notification about a submission leaves only when the submitter's address is in
 * INTEGRATIONS_EMAIL_ALLOWLIST (empty = none): a real visitor of the Preview never triggers one.
 * QA records never do. Production / local: unchanged (only the kill switch applies).
 */
export function notificationAllowed(email: string): boolean {
  if (isQaTestAddress(email)) return false;
  if (env('VERCEL_ENV') !== 'preview') return true;
  if (!env('INTEGRATIONS_EMAIL_ALLOWLIST')) return false;
  return allowlisted(email);
}

/** Non-secret summary for the reconciliation report (never a value of a secret, never an email). */
export function guardSummary() {
  return {
    disabled: env('INTEGRATIONS_DISABLED') || null,
    allowlist: env('INTEGRATIONS_EMAIL_ALLOWLIST') ? 'set' : env('VERCEL_ENV') === 'preview' ? 'missing (preview: closed)' : 'none',
    notBefore: env('INTEGRATIONS_SYNC_NOT_BEFORE') || null,
    welcome: env('NEWSLETTER_WELCOME_ENABLED').toLowerCase() === 'true',
    welcomeActiveFrom: Number.isFinite(validDate(env('NEWSLETTER_WELCOME_ACTIVE_FROM'))) ? env('NEWSLETTER_WELCOME_ACTIVE_FROM') : null,
    signupWelcome: env('SIGNUP_WELCOME_ENABLED').toLowerCase() === 'true',
    signupWelcomeActiveFrom: Number.isFinite(validDate(env('SIGNUP_WELCOME_ACTIVE_FROM'))) ? env('SIGNUP_WELCOME_ACTIVE_FROM') : null,
    targets: targetsSummary(),
  };
}
