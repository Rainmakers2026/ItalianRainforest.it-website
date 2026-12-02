/**
 * Safety protections before any real activation (Preview):
 *  - INTEGRATIONS_DISABLED=all: the Brevo and Airtable HTTP clients refuse every request (reads
 *    included) and the reconciliation stops before any flow runs (no request, no row marked);
 *  - welcome emails (SIGNUP and RADAR): flag + MANDATORY activation date, never retroactive;
 *  - the fictitious QA records (test-irf-qa+…@example.com): excluded from every integration;
 *  - INTERNAL_NOTIFICATIONS_DISABLED=true: no SMTP connection at all.
 * Nothing leaves the process: fetch is stubbed and counts every call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const KEYS = [
  'VERCEL_ENV',
  'INTEGRATIONS_DISABLED',
  'INTEGRATIONS_EMAIL_ALLOWLIST',
  'INTEGRATIONS_SYNC_NOT_BEFORE',
  'NEWSLETTER_WELCOME_ENABLED',
  'NEWSLETTER_WELCOME_ACTIVE_FROM',
  'SIGNUP_WELCOME_ENABLED',
  'SIGNUP_WELCOME_ACTIVE_FROM',
  'INTERNAL_NOTIFICATIONS_DISABLED',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'PRIVACY_POLICY_VERSION',
  'NEWSLETTER_CRON_SECRET',
  'BREVO_SMTP_HOST',
  'BREVO_SMTP_PORT',
  'BREVO_SMTP_USER',
  'BREVO_SMTP_PASSWORD',
  'BREVO_SMTP_FROM',
  'INTERNAL_NOTIFICATION_EMAIL',
];
let calls: string[] = [];

beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
  calls = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    calls.push(input instanceof Request ? input.url : String(input));
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  for (const level of ['info', 'error', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of KEYS) delete process.env[k];
});

const guard = () => import('@/lib/integrations/guard');
const PAST = '2026-01-01T00:00:00Z';

describe('outbound gate', () => {
  it('INTEGRATIONS_DISABLED=all closes every flow, also for allowlisted addresses', async () => {
    const { outboundAllowed, integrationsKilled } = await guard();
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = 'qa@example.org';
    process.env.NEWSLETTER_WELCOME_ENABLED = process.env.SIGNUP_WELCOME_ENABLED = 'true';
    process.env.NEWSLETTER_WELCOME_ACTIVE_FROM = process.env.SIGNUP_WELCOME_ACTIVE_FROM = PAST;
    const now = new Date().toISOString();
    const flows = ['airtable', 'brevo_signup', 'brevo_radar', 'welcome', 'welcome_signup'] as const;
    expect(flows.map((f) => outboundAllowed(f, 'qa@example.org', now))).toEqual([true, true, true, true, true]);
    process.env.INTEGRATIONS_DISABLED = 'all';
    expect(integrationsKilled()).toBe(true);
    expect(flows.map((f) => outboundAllowed(f, 'qa@example.org', now))).toEqual([false, false, false, false, false]);
  });

  it('QA records (test-irf-qa+…@example.com) never leave, even if allowlisted', async () => {
    const { outboundAllowed, isQaTestAddress } = await guard();
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = '@example.com';
    process.env.NEWSLETTER_WELCOME_ENABLED = process.env.SIGNUP_WELCOME_ENABLED = 'true';
    process.env.NEWSLETTER_WELCOME_ACTIVE_FROM = process.env.SIGNUP_WELCOME_ACTIVE_FROM = PAST;
    const now = new Date().toISOString();
    for (const email of ['test-irf-qa+notif-filtered@example.com', ' TEST-IRF-QA+x@EXAMPLE.COM ', 'test-irf-qa+@example.com']) {
      expect(isQaTestAddress(email)).toBe(true);
      for (const f of ['airtable', 'brevo_signup', 'brevo_radar', 'welcome', 'welcome_signup'] as const)
        expect(outboundAllowed(f, email.trim().toLowerCase(), now)).toBe(false);
    }
    // Only that exact pattern: other addresses of the domain stay allowed by the allowlist.
    expect(isQaTestAddress('test-irf-qa@example.com')).toBe(false);
    expect(isQaTestAddress('test-irf-qa+x@example.org')).toBe(false);
    expect(outboundAllowed('airtable', 'someone@example.com', now)).toBe(true);
  });

  it('welcome flows: flag AND a valid activation date, event at or after it (never retroactive)', async () => {
    const { outboundAllowed } = await guard();
    const before = '2026-11-30T23:59:59Z';
    const after = '2026-12-01T00:00:00Z';
    for (const [flow, flag, from] of [
      ['welcome', 'NEWSLETTER_WELCOME_ENABLED', 'NEWSLETTER_WELCOME_ACTIVE_FROM'],
      ['welcome_signup', 'SIGNUP_WELCOME_ENABLED', 'SIGNUP_WELCOME_ACTIVE_FROM'],
    ] as const) {
      process.env[from] = '2026-12-01T00:00:00Z';
      expect(outboundAllowed(flow, 'a@b.it', after, after)).toBe(false); // flag off
      process.env[flag] = 'true';
      expect(outboundAllowed(flow, 'a@b.it', after, after)).toBe(true);
      expect(outboundAllowed(flow, 'a@b.it', after, before)).toBe(false); // earned before the activation
      expect(outboundAllowed(flow, 'a@b.it', before)).toBe(false); // created before, no event date
      for (const bad of ['', 'yesterday', '01/12/2026', '2026-13-45']) {
        process.env[from] = bad;
        expect(outboundAllowed(flow, 'a@b.it', after, after)).toBe(false);
      }
      delete process.env[from];
      expect(outboundAllowed(flow, 'a@b.it', after, after)).toBe(false); // missing date
    }
  });

  it('INTEGRATIONS_SYNC_NOT_BEFORE stays a general protection for every flow', async () => {
    const { outboundAllowed } = await guard();
    process.env.INTEGRATIONS_SYNC_NOT_BEFORE = '2026-12-01T00:00:00Z';
    expect(outboundAllowed('airtable', 'a@b.it', '2026-11-30T10:00:00Z')).toBe(false);
    expect(outboundAllowed('airtable', 'a@b.it', '2026-12-01T10:00:00Z')).toBe(true);
  });
});

describe('kill switch backstop in the HTTP clients (no request at all)', () => {
  it('Brevo: every call refused before fetch, reads included', async () => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    const brevo = await import('@/lib/newsletter/brevo');
    const cfg = { apiKey: 'xkeysib-not-real', baseUrl: 'http://127.0.0.1:1/brevo' } as never;
    await expect(brevo.getContact(cfg, 'a@b.it')).rejects.toThrow(/disabled/);
    await expect(brevo.sendTemplate(cfg, { templateId: 1, to: 'a@b.it', params: {} } as never)).rejects.toThrow(/disabled/);
    await expect(brevo.upsertContactInList(cfg, { email: 'a@b.it', listId: 1, attributes: {} })).rejects.toThrow(/disabled/);
    expect(calls).toEqual([]);
  });

  it('Airtable: every call refused before fetch, reads included', async () => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    const at = await import('@/lib/newsletter/airtable');
    const cfg = { pat: 'patNOTREAL', baseUrl: 'http://127.0.0.1:1/airtable', baseId: 'appNOTREAL0000001' };
    await expect(at.upsertBySupabaseId(cfg, 'tblX', { 'SUPABASE ID': 'x' })).rejects.toThrow(/disabled/);
    await expect(at.listTables(cfg)).rejects.toThrow(/disabled/);
    expect(calls).toEqual([]);
  });

  it('without the kill switch the clients do call (the backstop is the only difference)', async () => {
    const brevo = await import('@/lib/newsletter/brevo');
    await brevo.getContact({ apiKey: 'k', baseUrl: 'http://127.0.0.1:1/brevo' } as never, 'a@b.it').catch(() => undefined);
    expect(calls).toHaveLength(1);
  });
});

describe('reconciliation with INTEGRATIONS_DISABLED=all', () => {
  it('authorised call: no flow runs, no request (Supabase, Brevo, Airtable), gate reported', async () => {
    Object.assign(process.env, {
      SUPABASE_URL: 'http://127.0.0.1:1',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-not-real-0123456789',
      PRIVACY_POLICY_VERSION: 'draft-2026-11',
      NEWSLETTER_CRON_SECRET: 'test-cron-secret-0123456789abcdef',
      INTEGRATIONS_DISABLED: 'all',
      VERCEL_ENV: 'preview',
    });
    const route = await import('@/app/api/newsletter/reconcile/route');
    const res = await route.GET(
      new Request('http://localhost/api/newsletter/reconcile', { headers: { authorization: 'Bearer test-cron-secret-0123456789abcdef' } }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, disabled: 'all', failed: [], report: {} });
    expect(body.guard).toMatchObject({
      disabled: 'all',
      allowlist: 'missing (preview: closed)',
      welcomeActiveFrom: null,
      signupWelcomeActiveFrom: null,
    });
    expect(calls).toEqual([]);
    // Unauthorised: 401 before anything else.
    expect((await route.GET(new Request('http://localhost/api/newsletter/reconcile'))).status).toBe(401);
  });
});

describe('internal SMTP notifications', () => {
  it('INTERNAL_NOTIFICATIONS_DISABLED=true: nothing sent, no SMTP connection', async () => {
    Object.assign(process.env, {
      BREVO_SMTP_HOST: 'smtp.invalid',
      BREVO_SMTP_PORT: '587',
      BREVO_SMTP_USER: 'user',
      BREVO_SMTP_PASSWORD: 'not-real',
      BREVO_SMTP_FROM: 'info@italianrainforest.org',
      INTERNAL_NOTIFICATION_EMAIL: 'info@italianrainforest.org',
      INTERNAL_NOTIFICATIONS_DISABLED: 'true',
    });
    const n = await import('@/lib/notifications/internal');
    const sendMail = vi.fn(async () => ({ messageId: 'x' }));
    n.setNotificationTransportForTests({ sendMail } as never);
    try {
      const r = await n.notifyInternal({
        kind: 'update',
        email: 'a@b.it',
        locale: 'it',
        origin: { page: '/it', section: 'update', cta: 'x' },
        details: [],
      } as never);
      expect(r).toEqual({ ok: false, reason: 'not_configured' });
      expect(sendMail).not.toHaveBeenCalled();
    } finally {
      n.setNotificationTransportForTests(null);
    }
  });
});
