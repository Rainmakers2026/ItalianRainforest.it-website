/**
 * STEP 1 integrations: Supabase → Brevo "LISTA SIGNUP CONTACTS ITALIAN RAINFOREST", its
 * independence from the Airtable sync (IRF - USERS REQUESTS), retries, and the outbound gate
 * (kill switch, Preview test allowlist, activation date). The real route handlers run against
 * SIMULATED Supabase, Brevo and Airtable (tests/support/*-mock.ts). Nothing leaves the process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIntegrationsMock } from './support/integrations-mock';
import { createSupabaseMock } from './support/supabase-mock';

vi.mock('server-only', () => ({}));

const SUPABASE_URL = 'http://127.0.0.1:54341';
const MOCK = 'http://127.0.0.1:54342';
const KEY = 'test-service-role-key-not-real-0123456789';
const BREVO_KEY = 'xkeysib-step1-not-real';
const PAT = 'patTEST.step1-not-real';
const BASE = 'appSTEP1TEST00001';
const UR = 'tblSTEP1USERREQ01';
const CRON = 'test-cron-secret-0123456789abcdef';
const RADAR = 7;
const SIGNUP = 9;
const db = createSupabaseMock(KEY);
const ext = createIntegrationsMock({
  brevoKey: BREVO_KEY,
  listId: RADAR,
  attributes: ['FIRSTNAME', 'LASTNAME', 'LANGUAGE', 'SUPABASE_ID', 'SOURCE', 'SOURCE_FORM', 'IRF_UNSUBSCRIBE_URL'],
  airtablePat: PAT,
  baseId: BASE,
  subscribersTable: 'tblSTEP1SUBSCRI01',
  unsubscribersTable: 'tblSTEP1UNSUBSC01',
  userRequestsTable: UR,
});

const ENV = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: KEY,
  PRIVACY_POLICY_VERSION: 'draft-2026-11',
  BREVO_API_KEY: BREVO_KEY,
  BREVO_API_BASE: `${MOCK}/brevo`,
  BREVO_LIST_ID: String(RADAR),
  BREVO_SIGNUP_LIST_ID: String(SIGNUP),
  BREVO_SIGNUP_TEMPLATE_ID: '31',
  BREVO_DOI_TEMPLATE_ID: '11',
  BREVO_CONTACT_ATTRIBUTES: 'FIRSTNAME,LASTNAME,LANGUAGE,SUPABASE_ID,SOURCE,SOURCE_FORM',
  NEWSLETTER_TOKEN_SECRET: 'test-token-secret-0123456789abcdef0123456789',
  AIRTABLE_SYNC_PAT: PAT,
  AIRTABLE_SYNC_BASE_ID: BASE,
  AIRTABLE_USER_REQUESTS_TABLE_ID: UR,
  AIRTABLE_API_BASE: `${MOCK}/airtable`,
  NEWSLETTER_CRON_SECRET: CRON,
};
const GATE = [
  'VERCEL_ENV',
  'INTEGRATIONS_DISABLED',
  'INTEGRATIONS_EMAIL_ALLOWLIST',
  'INTEGRATIONS_SYNC_NOT_BEFORE',
  'NEWSLETTER_WELCOME_ENABLED',
  'SIGNUP_WELCOME_ENABLED',
  'NEWSLETTER_WELCOME_ACTIVE_FROM',
  'SIGNUP_WELCOME_ACTIVE_FROM',
];

const ORIGIN = 'http://localhost:3000';
let ip = 0;
const post = (route: { POST: (r: Request) => Promise<Response> }, path: string, body: unknown) =>
  route.POST(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3000',
        origin: ORIGIN,
        'x-forwarded-for': `10.9.${Math.floor(++ip / 250)}.${ip % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
const id = () => crypto.randomUUID();
const EMAIL = 'qa+step1@example.com';
const person = {
  firstName: 'Ada',
  lastName: 'Rossi',
  email: EMAIL,
  company: '',
  consent: true,
  locale: 'it',
  elapsed: 4000,
  company_url: '',
};
const reg = (extra: object = {}) => ({
  ...person,
  marketing: false,
  reason: 'download_csv',
  entry: 'registration',
  requestId: id(),
  origin: { page: '/it', section: 'database', cta: 'dialog_all_csv' },
  ...extra,
});
const upd = (extra: object = {}) => ({
  email: EMAIL,
  consent: true,
  marketing: false,
  locale: 'it',
  elapsed: 4000,
  company_url: '',
  type: 'new',
  firstName: 'Ada',
  lastName: 'Rossi',
  phone: '+39 333 1234567',
  organization: 'Acme Ventures',
  website: '',
  details: 'A new venture capital fund in Milan.',
  requestId: id(),
  origin: { page: '/it', section: 'update', cta: 'submit' },
  ...extra,
});
const reconcileReq = () => new Request(`${ORIGIN}/api/newsletter/reconcile`, { headers: { authorization: `Bearer ${CRON}` } });
const signupWrites = () => ext.brevo.contactWrites.filter((w) => w.listIds.includes(SIGNUP));

let signup: typeof import('@/app/api/signup/route');
let suggest: typeof import('@/app/api/suggest/route');
let download: typeof import('@/app/api/download/route');
let reconcile: typeof import('@/app/api/newsletter/reconcile/route');

beforeAll(async () => {
  for (const k of ['LEAD_WEBHOOK_URL', 'AIRTABLE_LEADS_TOKEN', 'AIRTABLE_TOKEN', 'AIRTABLE_BASE_ID', ...GATE]) delete process.env[k];
  Object.assign(process.env, ENV);
  for (const level of ['info', 'error', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(SUPABASE_URL)) return db.handle(new Request(input, init));
    if (url.startsWith(MOCK)) return ext.handle(new Request(input, init));
    throw new Error(`unexpected outbound request: ${url}`);
  });
  vi.resetModules();
  signup = await import('@/app/api/signup/route');
  suggest = await import('@/app/api/suggest/route');
  download = await import('@/app/api/download/route');
  reconcile = await import('@/app/api/newsletter/reconcile/route');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of [...Object.keys(ENV), ...GATE]) delete process.env[k];
});
beforeEach(() => {
  db.reset();
  ext.reset();
  for (const k of GATE) delete process.env[k];
  // Welcome activation date (mandatory) in the past: the welcome tests below enable the flag.
  process.env.SIGNUP_WELCOME_ACTIVE_FROM = '2026-01-01T00:00:00Z';
  Object.assign(process.env, ENV);
});

describe('Supabase → Brevo SIGNUP list', () => {
  it('a download sign-up → one contact in the SIGNUP list only, with first and last name; Airtable too', async () => {
    expect((await post(signup, '/api/signup', reg())).status).toBe(200);
    const row = db.tables.download_registrations[0]!;
    expect(row).toMatchObject({ brevo_sync_status: 'SYNCED', brevo_contact_id: '1000', airtable_sync_status: 'SYNCED' });
    expect(signupWrites()).toEqual([{ email: EMAIL, listIds: [SIGNUP], attributes: { FIRSTNAME: 'Ada', LASTNAME: 'Rossi' } }]);
    expect(ext.brevo.contacts.get(EMAIL)!.listIds).toEqual([SIGNUP]); // never the RADAR list
    expect(ext.brevo.doiRequests).toHaveLength(0); // no newsletter without consent
    expect(ext.brevo.emails).toHaveLength(0); // no email at all (welcome: STEP 2)
    expect(db.tables.newsletter_subscribers).toHaveLength(0);
  });

  it('later EVENT rows (downloads, map files, embed copies) never create or update a contact', async () => {
    const r = reg();
    await post(signup, '/api/signup', r);
    await post(
      signup,
      '/api/signup',
      reg({ entry: 'event', registrationId: r.requestId, reason: 'map_png', rowCount: 10, filterQuery: 'scope=filtered' }),
    );
    await post(download, '/api/download', {
      ...person,
      format: 'csv',
      query: 'scope=all',
      requestId: id(),
      origin: { page: '/it', section: 'database', cta: 'dialog_all_csv' },
    });
    const events = db.tables.download_registrations.filter((x) => x.entry_type === 'EVENT');
    expect(events).toHaveLength(2);
    for (const e of events) expect(e).toMatchObject({ brevo_sync_status: 'SKIPPED', airtable_sync_status: 'SKIPPED' });
    expect(signupWrites()).toHaveLength(1);
    await reconcile.GET(reconcileReq());
    expect(signupWrites()).toHaveLength(1);
  });

  it('one contact per email across the three tables: repeated sign-ups and requests reuse it', async () => {
    await post(signup, '/api/signup', reg());
    await post(
      signup,
      '/api/signup',
      reg({ reason: 'embed', embedKind: 'map', origin: { page: '/it', section: 'share_map', cta: 'unlock_button' } }),
    );
    await post(suggest, '/api/suggest', upd());
    await post(suggest, '/api/suggest', upd({ type: 'correction', details: 'The address of the office has changed.' }));
    expect(signupWrites()).toHaveLength(1);
    const all = [...db.tables.download_registrations, ...db.tables.sharing_is_caring_registrations, ...db.tables.database_update_requests];
    expect(all).toHaveLength(4);
    for (const r of all) expect(r).toMatchObject({ brevo_sync_status: 'SYNCED', brevo_contact_id: '1000' });
    // Each request stays a distinct record in Airtable.
    expect(ext.airtable.records[UR]).toHaveLength(4);
    expect(ext.brevo.contacts.size).toBe(1);
  });

  it('an update request carries the referent name: the contact is created with it; a later sign-up is deduplicated', async () => {
    await post(suggest, '/api/suggest', upd());
    expect(signupWrites()).toEqual([{ email: EMAIL, listIds: [SIGNUP], attributes: { FIRSTNAME: 'Ada', LASTNAME: 'Rossi' } }]);
    await post(signup, '/api/signup', reg());
    expect(signupWrites()).toHaveLength(1);
    expect(ext.brevo.contacts.size).toBe(1);
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'SYNCED', brevo_contact_id: '1000' });
  });

  it('newsletter consent from a sign-up: RADAR double opt-in on the RADAR list, SIGNUP list separately', async () => {
    await post(signup, '/api/signup', reg({ marketing: true }));
    expect(db.tables.newsletter_subscribers[0]).toMatchObject({ subscription_status: 'PENDING', source_form: 'DOWNLOAD_REGISTRATION' });
    expect(ext.brevo.doiRequests.map((d) => d.includeListIds)).toEqual([[RADAR]]);
    expect(signupWrites().map((w) => w.listIds)).toEqual([[SIGNUP]]);
    // PENDING: not a member of the RADAR list until the confirmation click.
    expect(ext.brevo.contacts.get(EMAIL)!.listIds).toEqual([SIGNUP]);
  });

  it('Brevo failure does not block Airtable; the reconciliation retries once due', async () => {
    ext.brevo.fail.contacts = 1;
    await post(signup, '/api/signup', reg());
    const row = db.tables.download_registrations[0]!;
    expect(row).toMatchObject({ brevo_sync_status: 'ERROR', brevo_sync_attempts: 1, airtable_sync_status: 'SYNCED' });
    expect(String(row.brevo_sync_error)).toMatch(/^400/);
    // Not due yet: nothing happens.
    await reconcile.GET(reconcileReq());
    expect(row.brevo_sync_status).toBe('ERROR');
    row.brevo_next_attempt_at = new Date(Date.now() - 1000).toISOString();
    const res = await reconcile.GET(reconcileReq());
    const body = await res.json();
    expect(body.report).toMatchObject({ signupSynced: 1, signupErrors: 0 });
    expect(row).toMatchObject({ brevo_sync_status: 'SYNCED', brevo_contact_id: '1000', brevo_sync_error: null });
    expect(JSON.stringify(body)).not.toContain(EMAIL);
  });

  it('Airtable failure does not block Brevo', async () => {
    ext.airtable.fail = 2; // the client retries a 5xx once in-request
    await post(signup, '/api/signup', reg());
    expect(db.tables.download_registrations[0]).toMatchObject({ airtable_sync_status: 'ERROR', brevo_sync_status: 'SYNCED' });
  });

  it('the SIGNUP list can never be the RAINFOREST RADAR list', async () => {
    process.env.BREVO_SIGNUP_LIST_ID = String(RADAR);
    await post(signup, '/api/signup', reg());
    expect(signupWrites()).toHaveLength(0);
    expect(ext.brevo.contactWrites).toHaveLength(0);
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'PENDING' });
  });
});

describe('WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST', () => {
  const welcomes = () => ext.brevo.emails.filter((e) => e.templateId === 31);

  it('off by default: contact synced, no email, no claim', async () => {
    await post(signup, '/api/signup', reg());
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'SYNCED' });
    expect(welcomes()).toHaveLength(0);
    expect(db.tables.signup_welcome_emails).toHaveLength(0);
  });

  it('enabled: one welcome per email, whatever the entry points and requests', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    const r = reg();
    await post(signup, '/api/signup', r);
    expect(welcomes()).toEqual([{ templateId: 31, to: EMAIL, params: { FIRSTNAME: 'Ada' } }]);
    expect(db.tables.signup_welcome_emails).toHaveLength(1);
    expect(db.tables.signup_welcome_emails[0]).toMatchObject({
      email: EMAIL,
      status: 'SENT',
      template_id: 31,
      source_table: 'download_registrations',
      attempts: 1,
    });
    expect(db.tables.signup_welcome_emails[0]!.brevo_message_id).toBeTruthy();
    // Same sign-up again, later events, another entry point, update requests: no second welcome.
    await post(signup, '/api/signup', r);
    await post(
      signup,
      '/api/signup',
      reg({ entry: 'event', registrationId: r.requestId, reason: 'map_png', rowCount: 3, filterQuery: 'scope=filtered' }),
    );
    await post(
      signup,
      '/api/signup',
      reg({ reason: 'embed', embedKind: 'map', origin: { page: '/it', section: 'share_map', cta: 'unlock_button' } }),
    );
    await post(suggest, '/api/suggest', upd());
    await reconcile.GET(reconcileReq());
    expect(welcomes()).toHaveLength(1);
    // Never the RADAR welcome / double opt-in without a newsletter consent.
    expect(ext.brevo.doiRequests).toHaveLength(0);
  });

  it('a refused send (4xx) is retried by the reconciliation once due, still one email', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    ext.brevo.fail.smtp = 3; // 429 three times: the client retries twice in-request
    await post(signup, '/api/signup', reg());
    const w = db.tables.signup_welcome_emails[0]!;
    expect(w).toMatchObject({ status: 'RETRY', attempts: 1 });
    expect(welcomes()).toHaveLength(0);
    w.next_attempt_at = new Date(Date.now() - 1000).toISOString();
    const body = await (await reconcile.GET(reconcileReq())).json();
    expect(body.report).toMatchObject({ signupWelcomeSent: 1 });
    expect(w).toMatchObject({ status: 'SENT', attempts: 2 });
    expect(welcomes()).toHaveLength(1);
  });

  it('a lost answer (possibly sent) is AMBIGUOUS and never resent automatically', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    ext.brevo.fail.smtpLost = 1;
    await post(signup, '/api/signup', reg());
    expect(db.tables.signup_welcome_emails[0]).toMatchObject({ status: 'AMBIGUOUS' });
    await reconcile.GET(reconcileReq());
    await post(suggest, '/api/suggest', upd());
    expect(welcomes()).toHaveLength(1); // the one Brevo accepted before the answer was lost
  });

  it('no valid activation date: no welcome at all (missing or malformed)', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    for (const bad of [undefined, '', 'tomorrow', '01/12/2026']) {
      db.reset();
      ext.reset();
      if (bad === undefined) delete process.env.SIGNUP_WELCOME_ACTIVE_FROM;
      else process.env.SIGNUP_WELCOME_ACTIVE_FROM = bad;
      await post(signup, '/api/signup', reg());
      expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'SYNCED' });
      expect(welcomes()).toHaveLength(0);
      expect(db.tables.signup_welcome_emails).toHaveLength(0);
    }
  });

  it('never retroactive: a registration made before the activation date is not welcomed later', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    process.env.SIGNUP_WELCOME_ACTIVE_FROM = new Date(Date.now() + 3_600_000).toISOString(); // activates in 1 h
    await post(signup, '/api/signup', reg());
    expect(welcomes()).toHaveLength(0);
    // The registration is older than the activation: still no welcome once it is active,
    // neither from the reconciliation nor from a later request of the same person.
    const row = db.tables.download_registrations[0]!;
    row.brevo_sync_status = 'PENDING';
    process.env.SIGNUP_WELCOME_ACTIVE_FROM = new Date(Date.parse(String(row.created_at)) + 1).toISOString();
    await reconcile.GET(reconcileReq());
    expect(welcomes()).toHaveLength(0);
    expect(db.tables.signup_welcome_emails).toHaveLength(0);
    // A NEW registration after the activation date is welcomed (once).
    await post(signup, '/api/signup', reg({ email: 'new.person@example.com' }));
    expect(welcomes().map((w) => w.to)).toEqual(['new.person@example.com']);
  });

  it('Preview without the test allowlist: no welcome', async () => {
    process.env.SIGNUP_WELCOME_ENABLED = 'true';
    process.env.VERCEL_ENV = 'preview';
    await post(signup, '/api/signup', reg());
    expect(welcomes()).toHaveLength(0);
    expect(db.tables.signup_welcome_emails).toHaveLength(0);
  });
});

describe('outbound gate', () => {
  it('Preview without a test allowlist: stored in Supabase, nothing leaves (fail closed)', async () => {
    process.env.VERCEL_ENV = 'preview';
    expect((await post(signup, '/api/signup', reg({ marketing: true }))).status).toBe(200);
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'PENDING', airtable_sync_status: 'PENDING' });
    expect(db.tables.newsletter_subscribers[0]).toMatchObject({ subscription_status: 'PENDING' });
    expect(ext.brevo.contactWrites).toHaveLength(0);
    expect(ext.brevo.doiRequests).toHaveLength(0);
    expect(ext.airtable.records[UR]).toHaveLength(0);
    const body = await (await reconcile.GET(reconcileReq())).json();
    expect(body.guard).toMatchObject({ allowlist: 'missing (preview: closed)', welcome: false });
    expect(body.report).toMatchObject({ signupHeld: 1 });
    expect(ext.brevo.contactWrites).toHaveLength(0);
  });

  it('Preview with the allowlist: only matching test recipients go out', async () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = 'qa+*@example.com';
    await post(signup, '/api/signup', reg());
    await post(signup, '/api/signup', reg({ email: 'someone.real@example.org' }));
    expect(signupWrites().map((w) => w.email)).toEqual([EMAIL]);
    expect(ext.airtable.records[UR]!.map((r) => r.fields.EMAIL)).toEqual([EMAIL]);
    expect(db.tables.download_registrations.find((r) => r.email === 'someone.real@example.org')).toMatchObject({
      brevo_sync_status: 'PENDING',
      airtable_sync_status: 'PENDING',
    });
  });

  it('kill switch per flow: Brevo SIGNUP off, Airtable still on; "all" stops everything', async () => {
    process.env.INTEGRATIONS_DISABLED = 'brevo_signup';
    await post(signup, '/api/signup', reg());
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'PENDING', airtable_sync_status: 'SYNCED' });
    process.env.INTEGRATIONS_DISABLED = 'all';
    await post(suggest, '/api/suggest', upd({ marketing: true }));
    expect(db.tables.database_update_requests[0]).toMatchObject({ brevo_sync_status: 'PENDING', airtable_sync_status: 'PENDING' });
    expect(ext.brevo.doiRequests).toHaveLength(0);
    expect(signupWrites()).toHaveLength(0);
    // Switched back on: the reconciliation catches up.
    delete process.env.INTEGRATIONS_DISABLED;
    await reconcile.GET(reconcileReq());
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'SYNCED' });
    expect(db.tables.database_update_requests[0]).toMatchObject({ brevo_sync_status: 'SYNCED', airtable_sync_status: 'SYNCED' });
  });

  it('rows created before INTEGRATIONS_SYNC_NOT_BEFORE are never processed', async () => {
    await post(signup, '/api/signup', reg());
    expect(signupWrites()).toHaveLength(1);
    db.reset();
    ext.reset();
    process.env.INTEGRATIONS_SYNC_NOT_BEFORE = new Date(Date.now() + 60_000).toISOString();
    await post(signup, '/api/signup', reg());
    await reconcile.GET(reconcileReq());
    expect(signupWrites()).toHaveLength(0);
    expect(db.tables.download_registrations[0]).toMatchObject({ brevo_sync_status: 'PENDING', airtable_sync_status: 'PENDING' });
  });

  it('the reconciliation needs the bearer token and reports counts only', async () => {
    expect((await reconcile.GET(new Request(`${ORIGIN}/api/newsletter/reconcile`))).status).toBe(401);
    expect(
      (
        await reconcile.GET(
          new Request(`${ORIGIN}/api/newsletter/reconcile`, { headers: { authorization: 'Bearer wrong-secret-0123456789abcdef' } }),
        )
      ).status,
    ).toBe(401);
    const body = await (await reconcile.GET(reconcileReq())).json();
    expect(body).toMatchObject({ ok: true, failed: [] });
    expect(Object.values(body.report).every((v) => typeof v === 'number')).toBe(true);
  });
});
