/**
 * "Diventa partner / Become a partner" — the REAL route handlers (/api/partner,
 * /api/newsletter/reconcile) against SIMULATED Supabase (schema of supabase/sql/13) and Airtable
 * (IRF - USERS REQUESTS as verified on the live base on 2026-12-08) and a FAKE SMTP transport.
 * Synthetic data only: nothing leaves the process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIntegrationsMock } from './support/integrations-mock';
import { createSupabaseMock } from './support/supabase-mock';

vi.mock('server-only', () => ({}));

const SUPABASE_URL = 'http://127.0.0.1:54361';
const MOCK = 'http://127.0.0.1:54362';
const KEY = 'test-service-role-key-not-real-0123456789';
const PAT = 'patTEST.partner-requests-not-real';
const BASE = 'appPARTNERTEST001';
const UR = 'tblPARTNERUSERRQ1';
const CRON = 'test-cron-secret-partner-0123456789';
const INBOX = 'info@italianrainforest.org';
const db = createSupabaseMock(KEY);
const ext = createIntegrationsMock({
  brevoKey: 'xkeysib-unused-not-real',
  listId: 7,
  attributes: [],
  airtablePat: PAT,
  baseId: BASE,
  subscribersTable: 'tblNOTUSEDSUBS001',
  unsubscribersTable: 'tblNOTUSEDUNSU001',
  userRequestsTable: UR,
});

const ENV = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: KEY,
  PRIVACY_POLICY_VERSION: 'draft-2026-11',
  AIRTABLE_SYNC_PAT: PAT,
  AIRTABLE_SYNC_BASE_ID: BASE,
  AIRTABLE_USER_REQUESTS_TABLE_ID: UR,
  AIRTABLE_API_BASE: `${MOCK}/airtable`,
  NEWSLETTER_CRON_SECRET: CRON,
  // SMTP: dummy values; the transport is replaced by the fake one below.
  BREVO_SMTP_HOST: 'smtp.example.invalid',
  BREVO_SMTP_PORT: '587',
  BREVO_SMTP_USER: 'not-a-real-user',
  BREVO_SMTP_PASSWORD: 'not-a-real-password',
  BREVO_SMTP_FROM: 'noreply@example.invalid',
  INTERNAL_NOTIFICATION_EMAIL: INBOX,
};
const EXTRA = [
  'VERCEL_ENV',
  'INTERNAL_NOTIFICATIONS_DISABLED',
  'INTEGRATIONS_DISABLED',
  'INTEGRATIONS_EMAIL_ALLOWLIST',
  'INTEGRATIONS_SYNC_NOT_BEFORE',
];

type Mail = { to: string; replyTo: string; subject: string; text: string; html: string };
const mails: Mail[] = [];
/** Next SMTP outcomes, consumed in order: an error to throw, or undefined = accepted. */
const smtpPlan: (Record<string, unknown> | undefined)[] = [];
const fakeTransport = {
  sendMail: async (m: Mail) => {
    const next = smtpPlan.shift();
    if (next) throw Object.assign(new Error(String(next.message ?? 'smtp failure')), next);
    mails.push(m);
    return { messageId: `<fake-${mails.length}@smtp>`, rejected: [] };
  },
};

const ORIGIN = 'http://localhost:3000';
let ip = 0;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  partner.POST(
    new Request(`${ORIGIN}/api/partner`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3000',
        origin: ORIGIN,
        'x-forwarded-for': `10.9.${Math.floor(++ip / 250)}.${ip % 250}`,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
const id = () => crypto.randomUUID();
const it_ = (extra: object = {}) => ({
  firstName: 'Giulia',
  lastName: 'Verdi',
  email: 'Giulia.Verdi@Example.com',
  organization: 'Acme Ventures Srl',
  role: 'Head of Innovation',
  website: 'https://acme.example',
  phone: '+39 333 1234567',
  message: 'Vorremmo sostenere Italian Rainforest come content partner.',
  consent: true,
  locale: 'it',
  requestId: id(),
  origin: { page: '/it', section: 'partners', cta: 'become_partner' },
  company_url: '',
  elapsed: 6000,
  ...extra,
});
const en_ = (extra: object = {}) => ({
  firstName: 'John',
  lastName: 'Smith',
  email: 'john.smith@example.com',
  organization: 'Example Media Ltd',
  message: 'We would like to become a media partner of Italian Rainforest.',
  consent: true,
  locale: 'en',
  requestId: id(),
  origin: { page: '/en', section: 'partners', cta: 'become_partner' },
  company_url: '',
  elapsed: 6000,
  ...extra,
});
type AtBody = { typecast?: boolean; records: { fields: Record<string, unknown> }[] };
/** Bodies of the Airtable writes, as sent (null values included). */
const atBodies: AtBody[] = [];
const rows = () => db.tables.partner_requests as Record<string, unknown>[];
const records = () => ext.airtable.records[UR]!;
const reconcileReq = () => new Request(`${ORIGIN}/api/newsletter/reconcile`, { headers: { authorization: `Bearer ${CRON}` } });
/** Makes every scheduled retry due now. */
const makeDue = () =>
  rows().forEach((r) => {
    if (r.airtable_next_attempt_at) r.airtable_next_attempt_at = new Date(Date.now() - 1000).toISOString();
    if (r.notification_next_attempt_at) r.notification_next_attempt_at = new Date(Date.now() - 1000).toISOString();
  });

let partner: typeof import('@/app/api/partner/route');
let reconcile: typeof import('@/app/api/newsletter/reconcile/route');
let notif: typeof import('@/lib/supabase/partner-notifications');
let internal: typeof import('@/lib/notifications/internal');
let leads: typeof import('@/lib/leads');
let errorLog: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  for (const k of ['LEAD_WEBHOOK_URL', 'AIRTABLE_LEADS_TOKEN', 'AIRTABLE_TOKEN', 'AIRTABLE_BASE_ID', 'BREVO_API_KEY', ...EXTRA])
    delete process.env[k];
  Object.assign(process.env, ENV);
  for (const level of ['info', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(SUPABASE_URL)) return db.handle(new Request(input, init));
    if (url.startsWith(MOCK)) {
      const r = new Request(input, init);
      if (r.method === 'PATCH') atBodies.push((await r.clone().json()) as AtBody);
      return ext.handle(r);
    }
    throw new Error(`unexpected outbound request: ${url}`);
  });
  vi.resetModules();
  partner = await import('@/app/api/partner/route');
  reconcile = await import('@/app/api/newsletter/reconcile/route');
  notif = await import('@/lib/supabase/partner-notifications');
  internal = await import('@/lib/notifications/internal');
  leads = await import('@/lib/leads');
  internal.setNotificationTransportForTests(fakeTransport as never);
});
afterAll(() => {
  internal.setNotificationTransportForTests(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of [...Object.keys(ENV), ...EXTRA]) delete process.env[k];
});
beforeEach(() => {
  db.reset();
  ext.reset();
  mails.length = 0;
  smtpPlan.length = 0;
  atBodies.length = 0;
  errorLog.mockClear();
  internal.resetNotificationCapForTests();
  for (const k of EXTRA) delete process.env[k];
  Object.assign(process.env, ENV);
});

describe('form → Supabase partner_requests (IT and EN, same endpoint)', () => {
  it('IT request: stored once with locale it, fixed BECOME A PARTNER type, lower-cased email, optional fields kept', async () => {
    const body = it_();
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      request_id: body.requestId,
      request_type: 'BECOME A PARTNER',
      source: 'ITALIAN RAINFOREST WEBSITE',
      first_name: 'Giulia',
      last_name: 'Verdi',
      email: 'giulia.verdi@example.com',
      phone: '+39 333 1234567',
      organization_name: 'Acme Ventures Srl',
      website: 'https://acme.example',
      role: 'Head of Innovation',
      locale: 'it',
      page_path: '/it',
      page_section: 'partners',
      cta: 'become_partner',
      privacy_consent: true,
      privacy_policy_version: 'draft-2026-11',
    });
  });

  it('EN request without optional fields: locale en, phone / website / role null', async () => {
    expect((await post(en_())).status).toBe(200);
    expect(rows()[0]).toMatchObject({ locale: 'en', phone: null, website: null, role: null, organization_name: 'Example Media Ltd' });
  });

  it('missing mandatory fields → 400 with the field list, nothing stored, nothing sent', async () => {
    for (const field of ['firstName', 'lastName', 'email', 'organization', 'message', 'consent', 'requestId', 'locale']) {
      const body: Record<string, unknown> = it_();
      delete body[field];
      const res = await post(body);
      expect(res.status, field).toBe(400);
      expect((await res.json()).fields, field).toContain(field);
    }
    expect(rows()).toHaveLength(0);
    expect(records()).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('privacy acknowledgement is mandatory (false / "true" refused)', async () => {
    expect((await post(it_({ consent: false }))).status).toBe(400);
    expect((await post(it_({ consent: 'true' }))).status).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it('the client cannot choose the request type, subscribe to a newsletter or add fields (strict schema)', async () => {
    for (const extra of [
      { requestType: 'OTHER' },
      { request_type: 'NEW PLAYER' },
      { marketing: true },
      { partnershipType: 'media' },
      { source: 'X' },
    ]) {
      const res = await post(it_(extra));
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect(rows()).toHaveLength(0);
    expect(db.tables.newsletter_subscribers).toHaveLength(0);
  });

  it('field rules: lengths in characters, phone and email format, message ≥ 10 characters', async () => {
    expect((await post(it_({ message: '🌳🌳🌳🌳🌳🌳🌳🌳🌳' }))).status).toBe(400); // 9 characters (18 UTF-16 units)
    expect((await post(it_({ message: '🌳🌳🌳🌳🌳🌳🌳🌳🌳🌳' }))).status).toBe(200); // 10 characters
    expect((await post(it_({ phone: 'call me' }))).status).toBe(400);
    expect((await post(it_({ phone: '12' }))).status).toBe(400);
    expect((await post(it_({ phone: '   ' }))).status).toBe(200); // blank optional phone = not given
    expect((await post(it_({ email: 'not-an-email' }))).status).toBe(400);
    expect((await post(it_({ role: 'x'.repeat(121) }))).status).toBe(400);
    expect((await post(it_({ organization: 'x'.repeat(201) }))).status).toBe(400);
    expect((await post(it_({ message: 'Ciao\u0000mondo, testo valido' }))).status).toBe(400);
    expect(rows().map((r) => r.phone)).toEqual([expect.any(String), null]);
  });

  it('honeypot / too fast: fake success, nothing stored or sent', async () => {
    expect((await post(it_({ company_url: 'http://spam.example' }))).status).toBe(200);
    expect((await post(it_({ elapsed: 200 }))).status).toBe(200);
    expect(rows()).toHaveLength(0);
    expect(records()).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('cross-site or non-JSON requests are refused (403)', async () => {
    expect((await post(it_(), { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(it_(), { 'content-type': 'text/plain' })).status).toBe(403);
    expect(rows()).toHaveLength(0);
  });

  it('rate limit per client: the 6th request in 10 minutes → 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await post(it_(), { 'x-forwarded-for': '10.99.0.1' })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('Supabase unavailable → 503, and nothing goes to Airtable or SMTP', async () => {
    db.state.failOn = 'partner_requests';
    expect((await post(it_())).status).toBe(503);
    expect(records()).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('idempotency: the same request id twice → 1 row, 1 Airtable record, 1 notification', async () => {
    const body = it_();
    expect((await post(body)).status).toBe(200);
    expect((await post(body)).status).toBe(200);
    expect(rows()).toHaveLength(1);
    expect(records()).toHaveLength(1);
    expect(mails).toHaveLength(1);
    // The reconciliation run twice changes nothing.
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
    expect(records()).toHaveLength(1);
    expect(mails).toHaveLength(1);
  });

  it('never a newsletter subscription, a Brevo contact or a welcome email', async () => {
    await post(it_());
    await post(en_());
    expect(db.tables.newsletter_subscribers).toHaveLength(0);
    expect(db.tables.signup_welcome_emails).toHaveLength(0);
    expect(ext.brevo.contactWrites).toHaveLength(0);
    expect(ext.brevo.doiRequests).toHaveLength(0);
    expect(ext.brevo.emails).toHaveLength(0);
    // Only the internal notifications, to the team inbox.
    expect(mails.map((m) => m.to)).toEqual([INBOX, INBOX]);
  });
});

describe('Airtable IRF - USERS REQUESTS (BECOME A PARTNER)', () => {
  it('IT request → exact fields: type and source BECOME A PARTNER, LANGUAGE IT, phone, role before the message', async () => {
    await post(it_());
    const row = rows()[0]!;
    expect(row).toMatchObject({ airtable_sync_status: 'SYNCED', airtable_record_id: records()[0]!.id });
    expect(records()[0]!.fields).toEqual({
      'SUPABASE ID': `partner_requests:${row.id}`,
      Name: 'Giulia Verdi',
      'REQUEST DATE': new Date(String(row.created_at)).toISOString(),
      'TYPE OF REQUEST': 'BECOME A PARTNER',
      'REQUEST SOURCE': 'BECOME A PARTNER',
      'REFERENCE NAME': 'Giulia',
      'REFERENCE SURNAME': 'Verdi',
      EMAIL: 'giulia.verdi@example.com',
      'PHONE NUMBER': '+39 333 1234567',
      'ORGANIZATION CONCERNED': 'Acme Ventures Srl',
      WEBSITE: 'https://acme.example',
      'UPDATE DETAILS': 'Ruolo: Head of Innovation\n\nVorremmo sostenere Italian Rainforest come content partner.',
      'PRIVACY ACKNOWLEDGMENT': true,
      'NEWSLETTER CONSENT': false,
      LANGUAGE: 'IT',
    });
  });

  it('EN request without optional fields → LANGUAGE EN, no PHONE NUMBER, message only', async () => {
    await post(en_());
    const f = records()[0]!.fields;
    expect(f).toMatchObject({ LANGUAGE: 'EN', 'UPDATE DETAILS': 'We would like to become a media partner of Italian Rainforest.' });
    expect(f).not.toHaveProperty('PHONE NUMBER');
    expect(f).not.toHaveProperty('WEBSITE');
  });

  it('EN request with a role → "Role:" prefix', async () => {
    await post(en_({ role: 'Editor in chief' }));
    expect(records()[0]!.fields['UPDATE DETAILS']).toBe(
      'Role: Editor in chief\n\nWe would like to become a media partner of Italian Rainforest.',
    );
  });

  it('Assignee and the team fields are never sent, and survive a re-sync', async () => {
    await post(it_());
    expect(atBodies).toHaveLength(1);
    for (const b of atBodies)
      for (const f of ['Assignee', 'REVIEW STATUS', 'Status', 'STATUS 2', 'INTERNAL NOTES', 'Notes', 'Attachments', 'Attachment Summary'])
        expect(Object.keys(b.records[0]!.fields), f).not.toContain(f);
    // The team assigns and reviews in Airtable; a later re-sync of the row keeps their values.
    Object.assign(records()[0]!.fields, {
      Assignee: 'DATABASE UPDATE REQUEST',
      'REVIEW STATUS': 'IN_REVIEW',
      'INTERNAL NOTES': 'call back',
    });
    rows()[0]!.airtable_sync_status = 'ERROR';
    await reconcile.GET(reconcileReq());
    expect(records()).toHaveLength(1);
    expect(records()[0]!.fields).toMatchObject({
      Assignee: 'DATABASE UPDATE REQUEST',
      'REVIEW STATUS': 'IN_REVIEW',
      'INTERNAL NOTES': 'call back',
    });
  });

  it('typecast stays off', async () => {
    await post(it_());
    expect(atBodies.length).toBeGreaterThan(0);
    expect(atBodies.every((b) => b.typecast === false)).toBe(true);
  });

  it('Airtable down → request kept, ERROR with back-off; the reconciliation syncs it once, no duplicate', async () => {
    ext.airtable.fail = 2; // the client retries a 5xx once
    expect((await post(it_())).status).toBe(200);
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'ERROR', airtable_sync_attempts: 1 });
    expect(Date.parse(String(rows()[0]!.airtable_next_attempt_at))).toBeGreaterThan(Date.now());
    expect(records()).toHaveLength(0);
    // Not due yet: the reconciliation leaves it.
    await reconcile.GET(reconcileReq());
    expect(records()).toHaveLength(0);
    makeDue();
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'SYNCED', airtable_sync_error: null });
    expect(records()).toHaveLength(1);
    // The notification is independent of Airtable: sent once, right away.
    expect(mails).toHaveLength(1);
  });

  it('a missing select option (422, typecast off) → ERROR, the request is kept and retried', async () => {
    ext.airtable.schema[UR]!.LANGUAGE = { type: 'singleSelect', options: ['IT'] };
    expect((await post(en_())).status).toBe(200);
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'ERROR' });
    expect(String(rows()[0]!.airtable_sync_error)).toMatch(/^422 INVALID_MULTIPLE_CHOICE_OPTIONS/);
    ext.airtable.schema[UR]!.LANGUAGE = { type: 'singleSelect', options: ['IT', 'EN'] };
    makeDue();
    await reconcile.GET(reconcileReq());
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'SYNCED' });
    expect(records()[0]!.fields.LANGUAGE).toBe('EN');
  });

  it('only the IRF - USERS REQUESTS table is written (never the master, never another table)', async () => {
    await post(it_());
    expect(ext.airtable.requests.length).toBeGreaterThan(0);
    expect(ext.airtable.requests.every((r) => r === `PATCH /v0/${BASE}/${UR}`)).toBe(true);
  });
});

describe('internal notification (tracked, at most once)', () => {
  it('sent to the team inbox with the request data and language; subject fixed (+ [TEST PREVIEW] outside Production)', async () => {
    await post(en_({ role: 'Editor in chief', phone: '+44 20 7946 0000', website: 'https://media.example' }));
    expect(mails).toHaveLength(1);
    const m = mails[0]!;
    expect(m.to).toBe(INBOX);
    expect(m.replyTo).toBe('john.smith@example.com');
    expect(m.subject).toBe('[TEST PREVIEW] ITALIAN RAINFOREST – BECOME A PARTNER');
    for (const s of [
      'Organizzazione: Example Media Ltd',
      'Ruolo: Editor in chief',
      'Sito web: https://media.example',
      'Nome: John',
      'Cognome: Smith',
      'Email: john.smith@example.com',
      'Telefono: +44 20 7946 0000',
      'Messaggio: We would like to become a media partner of Italian Rainforest.',
      'Lingua della richiesta: EN – rispondere in inglese',
      'Lingua del sito: Inglese (EN)',
      'Tipo di richiesta: BECOME A PARTNER',
    ])
      expect(m.text).toContain(s);
    expect(rows()[0]).toMatchObject({ notification_status: 'SENT', notification_attempts: 1, notification_message_id: '<fake-1@smtp>' });
    expect(rows()[0]!.notification_sent_at).toBeTruthy();
  });

  it('Production: the subject is exactly "ITALIAN RAINFOREST – BECOME A PARTNER"', async () => {
    process.env.VERCEL_ENV = 'production';
    await post(it_());
    expect(mails[0]!.subject).toBe('ITALIAN RAINFOREST – BECOME A PARTNER');
    expect(mails[0]!.text).toContain('Lingua della richiesta: IT – rispondere in italiano');
  });

  it('SMTP certainly not delivered (auth refused) → RETRY with back-off; the reconciliation sends it once', async () => {
    smtpPlan.push({ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN', message: 'Invalid login' });
    await post(it_());
    expect(rows()[0]).toMatchObject({ notification_status: 'RETRY', notification_attempts: 1 });
    expect(Date.parse(String(rows()[0]!.notification_next_attempt_at))).toBeGreaterThan(Date.now());
    expect(mails).toHaveLength(0);
    await reconcile.GET(reconcileReq()); // not due yet
    expect(mails).toHaveLength(0);
    makeDue();
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
    expect(mails).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ notification_status: 'SENT', notification_attempts: 2 });
  });

  it('SMTP never reached (connection refused) and refused message (EMESSAGE 550) → RETRY', async () => {
    smtpPlan.push({ code: 'ESOCKET', originalCode: 'ECONNREFUSED', command: 'CONN', message: 'connect ECONNREFUSED' });
    await post(it_());
    smtpPlan.push({ code: 'EMESSAGE', responseCode: 550, command: 'DATA', message: 'Message failed' });
    await post(en_());
    expect(rows().map((r) => r.notification_status)).toEqual(['RETRY', 'RETRY']);
  });

  it.each([
    ['connection closed after the message was sent', { code: 'ECONNECTION', command: 'CONN', message: 'Connection closed unexpectedly' }],
    ['socket timeout', { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT', command: 'CONN', message: 'Timeout' }],
    ['no answer within 15 s', { code: 'ETIMEOUT', message: 'timeout' }],
    ['socket error mid-way', { code: 'ESOCKET', originalCode: 'ECONNRESET', command: 'CONN', message: 'read ECONNRESET' }],
  ])('ambiguous SMTP outcome (%s) → AMBIGUOUS, never resent automatically', async (_label, err) => {
    smtpPlan.push(err);
    await post(it_());
    expect(rows()[0]).toMatchObject({ notification_status: 'AMBIGUOUS' });
    makeDue();
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
    expect(mails).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ notification_status: 'AMBIGUOUS', notification_attempts: 1 });
  });

  it('a claim left by a stopped instance (> 10 min) → AMBIGUOUS, not resent; a recent claim is left alone', async () => {
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    await post(it_());
    await post(en_());
    delete process.env.INTERNAL_NOTIFICATIONS_DISABLED;
    Object.assign(rows()[0]!, {
      notification_status: 'CLAIMED',
      notification_claimed_at: new Date(Date.now() - 11 * 60_000).toISOString(),
    });
    Object.assign(rows()[1]!, { notification_status: 'CLAIMED', notification_claimed_at: new Date(Date.now() - 60_000).toISOString() });
    await reconcile.GET(reconcileReq());
    expect(rows().map((r) => r.notification_status)).toEqual(['AMBIGUOUS', 'CLAIMED']);
    expect(mails).toHaveLength(0);
  });

  it('two instances processing the same request at once → exactly one email (conditional claim)', async () => {
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    const body = it_();
    await post(body);
    delete process.env.INTERNAL_NOTIFICATIONS_DISABLED;
    // Back to a fresh, never-attempted row (as after a crash right after the insert).
    Object.assign(rows()[0]!, { notification_status: 'PENDING', notification_error: null });
    const outcomes = await Promise.all([
      notif.notifyPartnerRequestByRequestId(body.requestId),
      notif.notifyPartnerRequestByRequestId(body.requestId),
      reconcile.GET(reconcileReq()).then(() => 'reconcile'),
    ]);
    expect(mails).toHaveLength(1);
    // The other two found the row already claimed (or sent).
    expect(outcomes.filter((o) => o === 'sent').length).toBeLessThanOrEqual(1);
    expect(rows()[0]).toMatchObject({ notification_status: 'SENT', notification_attempts: 1 });
  });

  it('the per-instance abuse cap (30 / 10 min) → RETRY (certainly not sent), sent later by the reconciliation', async () => {
    for (let i = 0; i < 30; i++) await internal.notifyInternal({ kind: 'partner', email: `cap${i}@example.com`, locale: 'it' });
    mails.length = 0;
    await post(it_());
    expect(rows()[0]).toMatchObject({ notification_status: 'RETRY' });
    expect(String(rows()[0]!.notification_error)).toMatch(/^capped/);
    internal.resetNotificationCapForTests();
    makeDue();
    await reconcile.GET(reconcileReq());
    expect(mails).toHaveLength(1);
  });

  it('retries stop after 10 attempts', async () => {
    smtpPlan.push({ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' });
    await post(it_());
    rows()[0]!.notification_attempts = 10;
    makeDue();
    await reconcile.GET(reconcileReq());
    expect(mails).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ notification_status: 'RETRY', notification_attempts: 10 });
  });

  it('logs carry status and codes only: never an email address or a value of the request', async () => {
    smtpPlan.push({ code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT', command: 'CONN' });
    ext.airtable.fail = 2;
    await post(it_());
    const logged = errorLog.mock.calls.flat().map(String).join('\n');
    expect(logged).not.toMatch(/@/);
    expect(logged).not.toMatch(/Giulia|Verdi|Acme|Vorremmo|333 1234567/);
  });
});

describe('protections: kill switches, Preview, QA records, rollback', () => {
  it('INTERNAL_NOTIFICATIONS_DISABLED=true → no email, SKIPPED; request stored and synced to Airtable', async () => {
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    expect((await post(it_())).status).toBe(200);
    expect(mails).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ notification_status: 'SKIPPED', notification_error: 'disabled', airtable_sync_status: 'SYNCED' });
    // Switching notifications back on never sends the old ones.
    delete process.env.INTERNAL_NOTIFICATIONS_DISABLED;
    await reconcile.GET(reconcileReq());
    expect(mails).toHaveLength(0);
  });

  it('INTEGRATIONS_DISABLED=all → no Airtable request at all, row PENDING and kept; the reconciliation does nothing; synced once reopened', async () => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    expect((await post(it_())).status).toBe(200);
    expect(ext.airtable.requests).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'PENDING' });
    const r = await reconcile.GET(reconcileReq());
    expect(await r.json()).toMatchObject({ disabled: 'all' });
    expect(ext.airtable.requests).toHaveLength(0);
    delete process.env.INTEGRATIONS_DISABLED;
    await reconcile.GET(reconcileReq());
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'SYNCED' });
    expect(records()).toHaveLength(1);
  });

  it('INTEGRATIONS_DISABLED=airtable → Airtable held (PENDING), the notification still leaves', async () => {
    process.env.INTEGRATIONS_DISABLED = 'airtable';
    await post(it_());
    expect(ext.airtable.requests).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'PENDING', notification_status: 'SENT' });
  });

  it('Preview without a test allowlist: nothing leaves, and both flows are SKIPPED for good', async () => {
    process.env.VERCEL_ENV = 'preview';
    await post(it_());
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
    expect(rows()[0]).toMatchObject({
      airtable_sync_status: 'SKIPPED',
      airtable_sync_error: 'preview submission: not allowed',
      notification_status: 'SKIPPED',
      notification_error: 'not_allowlisted',
    });
  });

  it('shared Supabase: a later Production reconciliation never syncs or notifies a Preview submission', async () => {
    // Preview: kill switch on, notifications off (the safe Preview configuration).
    process.env.VERCEL_ENV = 'preview';
    process.env.INTEGRATIONS_DISABLED = 'all';
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    await post(it_());
    await post(en_());
    // Preview, Airtable not configured at all.
    process.env.INTEGRATIONS_DISABLED = 'none';
    delete process.env.AIRTABLE_USER_REQUESTS_TABLE_ID;
    await post(it_({ email: 'other.preview@example.com' }));
    expect(rows().map((r) => r.airtable_sync_status)).toEqual(['SKIPPED', 'SKIPPED', 'SKIPPED']);
    expect(rows().map((r) => r.notification_status)).toEqual(['SKIPPED', 'SKIPPED', 'SKIPPED']);
    // Now Production (everything open) runs the reconciliation on the same database.
    Object.assign(process.env, ENV);
    process.env.VERCEL_ENV = 'production';
    for (const k of ['INTEGRATIONS_DISABLED', 'INTERNAL_NOTIFICATIONS_DISABLED']) delete process.env[k];
    makeDue();
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
    expect(ext.airtable.requests).toHaveLength(0);
    expect(records()).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('Production kill switch: held rows stay PENDING (not SKIPPED) and are synced once reopened', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.INTEGRATIONS_DISABLED = 'airtable';
    await post(it_());
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'PENDING' });
    delete process.env.INTEGRATIONS_DISABLED;
    await reconcile.GET(reconcileReq());
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'SYNCED' });
  });

  it('Preview with the test allowlist: only the allowlisted test address leaves', async () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = 'john.smith@example.com';
    await post(it_());
    await post(en_());
    expect(records().map((r) => r.fields.EMAIL)).toEqual(['john.smith@example.com']);
    expect(mails.map((m) => m.replyTo)).toEqual(['john.smith@example.com']);
  });

  it('the Preview reconciliation never marks or sends rows of another environment (shared Supabase)', async () => {
    smtpPlan.push({ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' });
    await post(it_()); // stored by "Production", SMTP refused → RETRY
    makeDue();
    process.env.VERCEL_ENV = 'preview';
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    await reconcile.GET(reconcileReq());
    expect(rows()[0]).toMatchObject({ notification_status: 'RETRY', notification_attempts: 1 });
    expect(mails).toHaveLength(0);
  });

  it('INTEGRATIONS_SYNC_NOT_BEFORE: rows created before it never reach Airtable', async () => {
    process.env.INTEGRATIONS_SYNC_NOT_BEFORE = new Date(Date.now() + 60_000).toISOString();
    await post(it_());
    expect(ext.airtable.requests).toHaveLength(0);
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'PENDING' });
  });

  it('QA test records (test-irf-qa+…@example.com) never leave: Airtable and notification SKIPPED', async () => {
    await post(it_({ email: 'test-irf-qa+partner@example.com' }));
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'SKIPPED', notification_status: 'SKIPPED' });
    await reconcile.GET(reconcileReq());
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('rollback: with every integration off, requests are still stored and nothing is ever deleted', async () => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    for (let i = 0; i < 3; i++) expect((await post(i % 2 ? en_() : it_())).status).toBe(200);
    await reconcile.GET(reconcileReq());
    expect(rows()).toHaveLength(3);
    expect(db.calls.filter((c) => c.table === 'partner_requests' && c.method === 'DELETE')).toHaveLength(0);
  });
});

describe('environment separation on the shared Supabase (supabase/sql/14)', () => {
  /** A stored request of `environment` (NULL = before 14, uncertain origin) in the given states. */
  const seed = async (environment: string | null, states: Record<string, unknown>[], email = INBOX) => {
    process.env.INTEGRATIONS_DISABLED = 'all';
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    await post(it_());
    const template = { ...rows()[0]! };
    db.reset();
    for (const k of EXTRA) delete process.env[k];
    Object.assign(process.env, ENV);
    states.forEach((st, i) =>
      rows().push({
        ...template,
        id: 900 + i,
        request_id: id(),
        email,
        environment,
        airtable_sync_status: 'PENDING',
        airtable_sync_attempts: 0,
        airtable_next_attempt_at: null,
        notification_status: 'PENDING',
        notification_attempts: 0,
        notification_next_attempt_at: null,
        notification_error: null,
        ...st,
      }),
    );
  };
  const OPEN_STATES = [
    { airtable_sync_status: 'PENDING', notification_status: 'PENDING' },
    { airtable_sync_status: 'ERROR', airtable_sync_attempts: 1, notification_status: 'RETRY', notification_attempts: 1 },
    { notification_status: 'CLAIMED', notification_attempts: 1, notification_claimed_at: new Date(Date.now() - 3_600_000).toISOString() },
    { notification_status: 'AMBIGUOUS', notification_attempts: 1 },
  ];
  const snapshot = () => JSON.stringify(rows());
  const runAs = async (environment: 'production' | 'preview' | undefined, allowlist?: string) => {
    if (environment) process.env.VERCEL_ENV = environment;
    else delete process.env.VERCEL_ENV;
    if (allowlist) process.env.INTEGRATIONS_EMAIL_ALLOWLIST = allowlist;
    makeDue();
    await reconcile.GET(reconcileReq());
    await reconcile.GET(reconcileReq());
  };

  it('the environment is decided by the server only: development locally, preview, production', async () => {
    await post(it_());
    process.env.VERCEL_ENV = 'preview';
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = INBOX;
    await post(it_());
    process.env.VERCEL_ENV = 'production';
    await post(en_());
    expect(rows().map((r) => r.environment)).toEqual(['development', 'preview', 'production']);
  });

  it('a client-sent environment is refused (strict schema): 400, nothing stored', async () => {
    for (const environment of ['production', 'preview', null]) {
      const res = await post(it_({ environment }));
      expect(res.status).toBe(400);
    }
    expect(rows()).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('Production never claims, syncs, retries, marks or notifies Preview rows (PENDING, ERROR / RETRY, CLAIMED, AMBIGUOUS)', async () => {
    await seed('preview', OPEN_STATES);
    const before = snapshot();
    await runAs('production');
    expect(snapshot()).toBe(before); // not even the stale claim → AMBIGUOUS
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('the Preview never touches Production rows, even when their address is in the Preview test allowlist', async () => {
    await seed('production', OPEN_STATES, INBOX);
    const before = snapshot();
    await runAs('preview', INBOX);
    expect(snapshot()).toBe(before);
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('rows of uncertain origin (environment NULL, before 14) are never processed by any environment', async () => {
    await seed(null, OPEN_STATES);
    const before = snapshot();
    await runAs('production');
    await runAs('preview', INBOX);
    await runAs(undefined);
    expect(snapshot()).toBe(before);
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('each environment still processes its OWN rows: retry, sync and stale claim → AMBIGUOUS', async () => {
    await seed('preview', OPEN_STATES, INBOX);
    await runAs('preview', INBOX);
    const st = Object.fromEntries(rows().map((r) => [r.id, [r.airtable_sync_status, r.notification_status]]));
    expect(st).toEqual({
      900: ['SYNCED', 'SENT'],
      901: ['SYNCED', 'SENT'],
      902: ['SYNCED', 'AMBIGUOUS'],
      903: ['SYNCED', 'AMBIGUOUS'],
    });
    expect(mails).toHaveLength(2);
    expect(records()).toHaveLength(4);
  });

  it("the after-submission steps, called with another environment's request id, do nothing", async () => {
    await seed('preview', [{}]);
    const requestId = String(rows()[0]!.request_id);
    process.env.VERCEL_ENV = 'production';
    expect(await notif.notifyPartnerRequestByRequestId(requestId)).toBe('not_claimed');
    const sync = await import('@/lib/supabase/user-requests-sync');
    expect(await sync.syncPartnerRequestAfterSubmission(requestId)).toBe('skipped');
    expect(rows()[0]).toMatchObject({ airtable_sync_status: 'PENDING', notification_status: 'PENDING', environment: 'preview' });
    expect(ext.airtable.requests).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('no update ever rewrites the environment, and every partner query is scoped to it', async () => {
    smtpPlan.push({ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' });
    await post(it_());
    await post(en_());
    makeDue();
    await reconcile.GET(reconcileReq());
    const writes = db.calls.filter((c) => c.table === 'partner_requests' && c.method === 'PATCH');
    expect(writes.length).toBeGreaterThan(0);
    for (const w of writes) expect(Object.keys(w.body as object)).not.toContain('environment');
  });

  it('the simulated schema enforces 14: environment required on insert, immutable once set', async () => {
    const base = 'http://127.0.0.1:54361/rest/v1/partner_requests';
    const h = { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json' };
    await post(it_());
    const row = rows()[0]!;
    const { id: _id, environment: _env, ...noEnv } = row;
    const ins = await db.handle(new Request(base, { method: 'POST', headers: h, body: JSON.stringify({ ...noEnv, request_id: id() }) }));
    expect(ins.status).toBe(400);
    const upd = await db.handle(
      new Request(`${base}?id=eq.${row.id}`, { method: 'PATCH', headers: h, body: JSON.stringify({ environment: 'production' }) }),
    );
    expect(upd.status).toBe(400);
    expect(rows()[0]!.environment).toBe('development');
  });
});

describe('SMTP outcome classification (smtpDelivery)', () => {
  it.each([
    [{ code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' }, 'not_sent'],
    [{ code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' }, 'not_sent'],
    [{ code: 'EMESSAGE', responseCode: 552, command: 'DATA' }, 'not_sent'],
    [{ code: 'ETLS' }, 'not_sent'],
    [{ code: 'EDNS' }, 'not_sent'],
    [{ code: 'ESOCKET', originalCode: 'ECONNREFUSED', command: 'CONN' }, 'not_sent'],
    [{ code: 'ESOCKET', originalCode: 'ENOTFOUND', command: 'CONN' }, 'not_sent'],
    [{ code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT', command: 'CONN' }, 'not_sent'],
    [{ code: 'ETIMEDOUT', timeoutType: 'GREETING_TIMEOUT', command: 'CONN' }, 'not_sent'],
    [{ code: 'ECONNECTION', responseCode: 421, command: 'EHLO' }, 'not_sent'],
    [{ code: 'ECONNECTION', command: 'CONN' }, 'unknown'],
    [{ code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT', command: 'CONN' }, 'unknown'],
    [{ code: 'ESOCKET', originalCode: 'ECONNRESET', command: 'CONN' }, 'unknown'],
    [{ code: 'EPROTOCOL', command: 'CONN' }, 'unknown'],
    [{ code: 'ETIMEOUT' }, 'unknown'],
    [{}, 'unknown'],
  ])('%j → %s', (err, expected) => {
    expect(internal.smtpDelivery(err as never)).toBe(expected);
  });
});

describe('schema of the form (unit)', () => {
  it('accepts a complete IT request and an EN one without optional fields', () => {
    expect(leads.PartnerRequestSchema.safeParse(it_()).success).toBe(true);
    expect(leads.PartnerRequestSchema.safeParse(en_()).success).toBe(true);
  });
});
