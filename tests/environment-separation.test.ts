/**
 * Preview / Production separation on the SHARED Supabase project, Brevo account and Airtable base
 * (supabase/sql/14 and 15, src/lib/integrations/targets.ts, docs/environment-separation.md).
 *
 * SIMULATED only: the real route handlers run against the in-memory Supabase (tests/support/supabase-mock.ts,
 * which enforces the 15 schema) and the Brevo / Airtable mocks. VERCEL_ENV is switched between "production"
 * and "preview" on the SAME database, as the two deployments share it. Nothing leaves the process, no email.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIntegrationsMock } from './support/integrations-mock';
import { createSupabaseMock } from './support/supabase-mock';

vi.mock('server-only', () => ({}));

const SUPABASE_URL = 'http://127.0.0.1:54361';
const MOCK = 'http://127.0.0.1:54362';
const KEY = 'test-service-role-key-not-real-0123456789';
const BREVO_KEY = 'xkeysib-test-env-not-real';
const PAT = 'patTEST.env-separation-not-real';
const BASE = 'appENVSEPTEST0001';
const SUBS = 'tblENVSEPSUBSCR01';
const UNSUBS = 'tblENVSEPUNSUBS01';
const UR = 'tblENVSEPUSERREQ1';
const WEBHOOK = 'test-webhook-secret-0123456789abcdef';
const CRON = 'test-cron-secret-0123456789abcdef';
/** Production lists (7 RADAR, 14 SIGNUP) and the Preview's own TEST lists (created by hand in Brevo). */
const PROD = { VERCEL_ENV: 'production', BREVO_LIST_ID: '7', BREVO_SIGNUP_LIST_ID: '14', INTEGRATIONS_EMAIL_ALLOWLIST: '' };
const PREV = { VERCEL_ENV: 'preview', BREVO_LIST_ID: '107', BREVO_SIGNUP_LIST_ID: '114', INTEGRATIONS_EMAIL_ALLOWLIST: '@example.com' };
const GOCCE = 6;

const db = createSupabaseMock(KEY);
const ext = createIntegrationsMock({
  brevoKey: BREVO_KEY,
  listId: 7,
  attributes: ['FIRSTNAME', 'LASTNAME', 'LANGUAGE', 'SUPABASE_ID', 'SOURCE', 'SOURCE_FORM', 'IRF_UNSUBSCRIBE_URL'],
  airtablePat: PAT,
  baseId: BASE,
  subscribersTable: SUBS,
  unsubscribersTable: UNSUBS,
  userRequestsTable: UR,
});

const ENV = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: KEY,
  PRIVACY_POLICY_VERSION: 'draft-2026-11',
  NEWSLETTER_CONSENT_VERSION: 'radar-draft-2026-11',
  BREVO_API_KEY: BREVO_KEY,
  BREVO_API_BASE: `${MOCK}/brevo`,
  BREVO_DOI_TEMPLATE_ID: '11',
  BREVO_RADAR_WELCOME_TEMPLATE_ID: '21',
  BREVO_SIGNUP_TEMPLATE_ID: '31',
  NEWSLETTER_WELCOME_ENABLED: 'true',
  NEWSLETTER_WELCOME_ACTIVE_FROM: '2026-01-01T00:00:00Z',
  SIGNUP_WELCOME_ENABLED: 'true',
  SIGNUP_WELCOME_ACTIVE_FROM: '2026-01-01T00:00:00Z',
  BREVO_WEBHOOK_SECRET: WEBHOOK,
  BREVO_CONTACT_ATTRIBUTES: 'FIRSTNAME,LASTNAME,LANGUAGE,SUPABASE_ID,SOURCE,SOURCE_FORM',
  AIRTABLE_SYNC_PAT: PAT,
  AIRTABLE_SYNC_BASE_ID: BASE,
  AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID: SUBS,
  AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID: UNSUBS,
  AIRTABLE_USER_REQUESTS_TABLE_ID: UR,
  AIRTABLE_API_BASE: `${MOCK}/airtable`,
  NEWSLETTER_TOKEN_SECRET: 'test-token-secret-0123456789abcdef-xyz',
  NEWSLETTER_CRON_SECRET: CRON,
  NEWSLETTER_PUBLIC_URL: 'http://localhost:3000',
  INTERNAL_NOTIFICATIONS_DISABLED: 'true',
};

const ORIGIN = 'http://localhost:3000';
let ip = 0;
const post = (route: { POST: (r: Request) => Promise<Response> }, path: string, body: unknown, headers: Record<string, string> = {}) =>
  route.POST(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3000',
        origin: ORIGIN,
        'x-forwarded-for': `10.7.${Math.floor(++ip / 250)}.${ip % 250}`,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
const id = () => crypto.randomUUID();
const EMAIL = 'same.person@example.com';
const radarForm = () => ({
  firstName: 'Ada',
  lastName: 'Radar',
  email: EMAIL,
  privacy: true,
  newsletter: true,
  locale: 'it',
  requestId: id(),
  origin: { page: '/it', section: 'newsletter', cta: 'newsletter_form' },
  company_url: '',
  elapsed: 4000,
});
const registration = (extra: object = {}) => ({
  firstName: 'Ada',
  lastName: 'Rossi',
  email: EMAIL,
  company: '',
  consent: true,
  marketing: false,
  locale: 'it',
  elapsed: 4000,
  company_url: '',
  reason: 'download_csv',
  entry: 'registration',
  requestId: id(),
  origin: { page: '/it', section: 'database', cta: 'dialog_all_csv' },
  ...extra,
});
const reconcileReq = () => new Request(`${ORIGIN}/api/newsletter/reconcile`, { headers: { authorization: `Bearer ${CRON}` } });
const as = (e: Record<string, string>) => Object.assign(process.env, e);
const subOf = (env: string) => db.tables.newsletter_subscribers.find((r) => r.email === EMAIL && r.environment === env);
const eventsOf = (env: string) =>
  db.tables.newsletter_consent_events.filter((e) => e.subscriber_id === subOf(env)?.id).map((e) => e.event_type);
const tokenOf = (url: string) => new URL(url).searchParams.get('t')!;
/** Every list id any Brevo write of this test file targeted. */
const listsTouched = () => [
  ...ext.brevo.doiRequests.flatMap((r) => r.includeListIds),
  ...ext.brevo.contactWrites.flatMap((r) => r.listIds),
  ...ext.brevo.listRemovals.map((r) => r.listId),
];

let newsletter: typeof import('@/app/api/newsletter/route');
let confirmRoute: typeof import('@/app/api/newsletter/confirm/route');
let webhook: typeof import('@/app/api/newsletter/brevo-webhook/route');
let reconcile: typeof import('@/app/api/newsletter/reconcile/route');
let signup: typeof import('@/app/api/signup/route');
let suggest: typeof import('@/app/api/suggest/route');
let service: typeof import('@/lib/newsletter/service');
let targets: typeof import('@/lib/integrations/targets');
let airtable: typeof import('@/lib/newsletter/airtable');
let brevo: typeof import('@/lib/newsletter/brevo');

beforeAll(async () => {
  for (const k of [
    'LEAD_WEBHOOK_URL',
    'AIRTABLE_LEADS_TOKEN',
    'AIRTABLE_TOKEN',
    'AIRTABLE_BASE_ID',
    'AIRTABLE_TABLE',
    'INTEGRATIONS_DISABLED',
    'INTEGRATIONS_SYNC_NOT_BEFORE',
  ])
    delete process.env[k];
  Object.assign(process.env, ENV);
  for (const level of ['info', 'error', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(SUPABASE_URL)) return db.handle(new Request(input, init));
    if (url.startsWith(MOCK)) return ext.handle(new Request(input, init));
    throw new Error(`unexpected outbound request: ${url}`);
  });
  vi.resetModules();
  newsletter = await import('@/app/api/newsletter/route');
  confirmRoute = await import('@/app/api/newsletter/confirm/route');
  webhook = await import('@/app/api/newsletter/brevo-webhook/route');
  reconcile = await import('@/app/api/newsletter/reconcile/route');
  signup = await import('@/app/api/signup/route');
  suggest = await import('@/app/api/suggest/route');
  service = await import('@/lib/newsletter/service');
  targets = await import('@/lib/integrations/targets');
  airtable = await import('@/lib/newsletter/airtable');
  brevo = await import('@/lib/newsletter/brevo');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of [...Object.keys(ENV), ...Object.keys(PREV)]) delete process.env[k];
});
beforeEach(() => {
  db.reset();
  ext.reset();
  as(PROD);
});
afterEach(() => {
  // GOCCE (Rainmakers) is never a target, whatever the test did.
  expect(listsTouched()).not.toContain(GOCCE);
});

async function subscribeAndConfirm() {
  expect((await post(newsletter, '/api/newsletter', radarForm())).status).toBe(200);
  const redirect = ext.clickConfirmation(EMAIL);
  const res = await confirmRoute.GET(new Request(redirect, { headers: { 'x-forwarded-for': `10.6.0.${++ip % 250}` } }));
  expect(res.status).toBe(303);
  return redirect;
}

describe('RAINFOREST RADAR: the same address in Preview and Production', () => {
  it('a Preview subscription and confirmation never alter the Production consent of the same address', async () => {
    await subscribeAndConfirm();
    const prod = { ...subOf('production')! };
    expect(prod).toMatchObject({ subscription_status: 'SUBSCRIBED', double_opt_in_confirmed: true });
    const prodEvents = eventsOf('production');

    as(PREV);
    await subscribeAndConfirm();
    // Two rows, one per environment; the Production one is byte-identical.
    expect(db.tables.newsletter_subscribers).toHaveLength(2);
    expect(subOf('preview')).toMatchObject({ subscription_status: 'SUBSCRIBED', environment: 'preview' });
    expect(subOf('production')).toEqual(prod);
    expect(eventsOf('production')).toEqual(prodEvents);
    // Preview targets: its own test list only, and NO shared contact attribute (the Brevo contact is global).
    const previewDoi = ext.brevo.doiRequests.at(-1)!;
    expect(previewDoi.includeListIds).toEqual([107]);
    expect(previewDoi.attributes).toEqual({});
    // Production: list 7 with its attributes (incl. the Production unsubscribe link).
    expect(ext.brevo.doiRequests[0]!.includeListIds).toEqual([7]);
    expect(ext.brevo.doiRequests[0]!.attributes).toHaveProperty('IRF_UNSUBSCRIBE_URL');
  });

  it('a signed link of one environment is invalid in the other (confirmation and unsubscription)', async () => {
    const prodConfirm = await subscribeAndConfirm();
    const prodUnsub = tokenOf(service.unsubscribeUrl(subOf('production') as never));
    as(PREV);
    expect(await service.confirmationState(tokenOf(prodConfirm))).toBe('invalid');
    expect(await service.unsubscribeState(prodUnsub)).toBe('invalid');
    expect(await service.unsubscribeFromWebsite(prodUnsub)).toBe('invalid');
    expect(subOf('production')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
    expect(db.tables.newsletter_subscribers).toHaveLength(1); // nothing created by a foreign link

    const prevConfirm = await subscribeAndConfirm();
    const prevUnsub = tokenOf(service.unsubscribeUrl(subOf('preview') as never));
    as(PROD);
    expect(await service.confirmationState(tokenOf(prevConfirm))).toBe('invalid');
    expect(await service.unsubscribeFromWebsite(prevUnsub)).toBe('invalid');
    expect(subOf('preview')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
  });

  it('a Preview unsubscription leaves the Production subscription (and the production list) untouched', async () => {
    await subscribeAndConfirm();
    as(PREV);
    await subscribeAndConfirm();
    const prod = { ...subOf('production')! };
    expect(await service.unsubscribeFromWebsite(tokenOf(service.unsubscribeUrl(subOf('preview') as never)))).toBe('unsubscribed');
    expect(subOf('preview')).toMatchObject({ subscription_status: 'UNSUBSCRIBED', unsubscribe_channel: 'WEBSITE' });
    expect(subOf('production')).toEqual(prod);
    expect(ext.brevo.listRemovals.map((r) => r.listId)).toEqual([107]);
    expect(ext.brevo.contacts.get(EMAIL)!.listIds).toContain(7);
  });

  it('Brevo webhook: a production-list event changes only the Production row; on the Preview it is ignored', async () => {
    await subscribeAndConfirm();
    as(PREV);
    await subscribeAndConfirm();
    const event = { event: 'unsubscribe', email: EMAIL, list_id: [7], id: 991, ts_event: Math.floor(Date.now() / 1000) + 5 };
    const hook = () => post(webhook, '/api/newsletter/brevo-webhook', event, { authorization: `Bearer ${WEBHOOK}` });
    // Received by the Preview deployment: list 7 is not its list â†’ ignored, nothing written.
    expect((await hook()).status).toBe(200);
    expect(subOf('preview')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
    expect(subOf('production')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
    // Received by Production: only the Production row is unsubscribed.
    as(PROD);
    expect((await hook()).status).toBe(200);
    expect(subOf('production')).toMatchObject({ subscription_status: 'UNSUBSCRIBED', unsubscribe_channel: 'BREVO' });
    expect(subOf('preview')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
  });

  it('the reconciliation of one environment never processes the other environment (nor legacy NULL rows)', async () => {
    // A Production row whose double opt-in is still to be requested, and a legacy row of uncertain origin.
    const pending = (email: string, environment: string | null) => ({
      id: id(),
      email,
      locale: 'it',
      source_form: 'NEWSLETTER_SIGNUP',
      newsletter_consent: true,
      newsletter_consent_version: 'v',
      privacy_notice_version: 'v',
      subscription_status: 'PENDING',
      double_opt_in_confirmed: false,
      brevo_sync_status: 'PENDING',
      brevo_sync_attempts: 0,
      doi_cycle_id: id(),
      doi_requested_at: null,
      status_changed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      airtable_sync_status: 'PENDING',
      environment,
    });
    db.tables.newsletter_subscribers.push(pending(EMAIL, 'production') as never, pending('legacy.person@example.com', null) as never);
    as(PREV);
    const r = await (await reconcile.GET(reconcileReq())).json();
    expect(r.skipped).toBeUndefined();
    expect(ext.brevo.doiRequests).toHaveLength(0);
    expect(subOf('production')).toMatchObject({ brevo_sync_status: 'PENDING', doi_requested_at: null });
    // Production reconciles its own row only; the legacy row is never touched.
    as(PROD);
    await reconcile.GET(reconcileReq());
    expect(ext.brevo.doiRequests.map((d) => d.email)).toEqual([EMAIL]);
    expect(ext.brevo.doiRequests[0]!.includeListIds).toEqual([7]);
    expect(db.tables.newsletter_subscribers.find((x) => x.environment === null)).toMatchObject({ brevo_sync_status: 'PENDING' });
  });

  it('a legacy row (environment NULL) of the same address stays in quarantine: a new consent creates a new row', async () => {
    db.tables.newsletter_subscribers.push({
      id: id(),
      email: EMAIL,
      source_form: 'NEWSLETTER_SIGNUP',
      subscription_status: 'PENDING',
      status_changed_at: '2026-11-26T00:00:00.000Z',
      brevo_sync_status: 'PENDING',
      environment: null,
    } as never);
    const legacy = { ...db.tables.newsletter_subscribers[0]! };
    await subscribeAndConfirm();
    expect(db.tables.newsletter_subscribers).toHaveLength(2);
    expect(db.tables.newsletter_subscribers[0]).toEqual(legacy);
    expect(subOf('production')).toMatchObject({ subscription_status: 'SUBSCRIBED' });
  });
});

describe('Preview targets: fail closed with the production lists / tables, GOCCE never', () => {
  it('Preview configured with the production RADAR list: the row is stored, nothing leaves (stays PENDING)', async () => {
    as({ ...PREV, BREVO_LIST_ID: '7' });
    const res = await post(newsletter, '/api/newsletter', radarForm());
    expect([200, 503]).toContain(res.status);
    expect(ext.brevo.doiRequests).toHaveLength(0);
    expect(subOf('preview')).toMatchObject({ subscription_status: 'PENDING', brevo_sync_status: 'PENDING' });
  });

  it('Preview configured with the production SIGNUP list / CRM tables: no Brevo contact, no Airtable record, no welcome', async () => {
    as({ ...PREV, BREVO_SIGNUP_LIST_ID: '14', AIRTABLE_USER_REQUESTS_TABLE_ID: 'tblFGREkyT3gpoW6p' });
    expect((await post(signup, '/api/signup', registration())).status).toBe(200);
    expect(ext.brevo.contactWrites).toHaveLength(0);
    expect(ext.brevo.emails).toHaveLength(0);
    expect(ext.airtable.requests).toEqual([]);
    expect(db.tables.download_registrations[0]).toMatchObject({
      environment: 'preview',
      airtable_sync_status: 'PENDING',
      brevo_sync_status: 'PENDING',
    });
    as({ AIRTABLE_USER_REQUESTS_TABLE_ID: UR });
  });

  it('target rules: GOCCE never; production targets only from Production (or local development on a local mock)', () => {
    for (const env of ['production', 'preview', 'development']) {
      as({ VERCEL_ENV: env === 'development' ? '' : env });
      expect(targets.brevoListAllowed(GOCCE, `${MOCK}/brevo`)).toBe(false);
      expect(targets.brevoListAllowed(107, 'https://api.brevo.com')).toBe(true);
    }
    as({ VERCEL_ENV: 'production' });
    expect(targets.brevoListAllowed(7, 'https://api.brevo.com')).toBe(true);
    expect(targets.airtableTableAllowed('tblMRZyQpeLFVW7ee', 'https://api.airtable.com')).toBe(true);
    as({ VERCEL_ENV: 'preview' });
    expect(targets.brevoListAllowed(7, `${MOCK}/brevo`)).toBe(false); // a Preview, even towards a mock
    expect(targets.brevoListAllowed(14, 'https://api.brevo.com')).toBe(false);
    for (const t of targets.PRODUCTION_AIRTABLE_CRM_TABLES) expect(targets.airtableTableAllowed(t, 'https://api.airtable.com')).toBe(false);
    expect(targets.sharedContactAttributesAllowed('https://api.brevo.com')).toBe(false);
    as({ VERCEL_ENV: '' }); // local development
    expect(targets.brevoListAllowed(7, 'https://api.brevo.com')).toBe(false); // real host: refused
    expect(targets.brevoListAllowed(7, `${MOCK}/brevo`)).toBe(true); // local mock (tests, e2e)
    expect(targets.airtableTableAllowed('tblFGREkyT3gpoW6p', 'https://api.airtable.com')).toBe(false);
    as(PROD);
  });

  it('HTTP backstops: on the Preview a production list or CRM table is refused before any request', async () => {
    as({ ...PREV, AIRTABLE_USER_REQUESTS_TABLE_ID: 'tblFGREkyT3gpoW6p' });
    const before = ext.airtable.requests.length;
    const conn = { apiKey: BREVO_KEY, baseUrl: `${MOCK}/brevo` };
    await expect(brevo.removeFromList(conn, EMAIL, 7)).rejects.toMatchObject({ code: 'forbidden_list' });
    await expect(
      brevo.upsertContactInList({ ...conn, attributes: [] }, { email: EMAIL, listId: 14, attributes: {} }),
    ).rejects.toMatchObject({ code: 'forbidden_list' });
    await expect(brevo.removeFromList(conn, EMAIL, GOCCE)).rejects.toMatchObject({ code: 'forbidden_list' });
    await expect(
      airtable.upsertBySupabaseId({ pat: PAT, baseUrl: `${MOCK}/airtable`, baseId: BASE }, 'tblFGREkyT3gpoW6p', { 'SUPABASE ID': 'x' }),
    ).rejects.toMatchObject({ code: 'forbidden_production_table' });
    expect(ext.airtable.requests.length).toBe(before);
    expect(ext.brevo.listRemovals).toHaveLength(0);
    as({ AIRTABLE_USER_REQUESTS_TABLE_ID: UR });
  });
});

describe('download / Sharing is caring / update requests / SIGNUP welcome: one environment each', () => {
  it('every stored row carries the server environment; a client-supplied environment is refused', async () => {
    as(PREV);
    expect((await post(signup, '/api/signup', registration())).status).toBe(200);
    expect((await post(signup, '/api/signup', registration({ reason: 'embed', embedKind: 'map', embedLocale: 'it' }))).status).toBe(200);
    const upd = {
      email: EMAIL,
      consent: true,
      marketing: false,
      locale: 'it',
      elapsed: 4000,
      company_url: '',
      type: 'correction',
      firstName: 'Ada',
      lastName: 'Rossi',
      phone: '+39 333 1234567',
      organization: 'Acme Ventures',
      website: 'https://acme.example',
      details: 'The address of the office has changed.',
      requestId: id(),
      origin: { page: '/it', section: 'update', cta: 'contact_correction' },
    };
    expect((await post(suggest, '/api/suggest', upd)).status).toBe(200);
    expect(db.tables.download_registrations.map((r) => r.environment)).toEqual(['preview']);
    expect(db.tables.sharing_is_caring_registrations.map((r) => r.environment)).toEqual(['preview']);
    expect(db.tables.database_update_requests.map((r) => r.environment)).toEqual(['preview']);
    // The browser cannot choose the environment: an "environment" key is dropped, the server decides.
    expect((await post(signup, '/api/signup', registration({ environment: 'production' }))).status).toBe(200);
    expect(db.tables.download_registrations.map((r) => r.environment)).toEqual(['preview', 'preview']);
  });

  it('SIGNUP welcome: one per address PER environment; a Preview test never consumes the Production welcome', async () => {
    as(PREV);
    expect((await post(signup, '/api/signup', registration())).status).toBe(200);
    expect(ext.brevo.contactWrites.map((w) => w.listIds)).toEqual([[114]]);
    expect(ext.brevo.contactWrites[0]!.attributes).toEqual({}); // shared contact attributes: Production only
    expect(ext.brevo.emails.filter((e) => e.templateId === 31)).toHaveLength(1);
    // A second Preview registration: already welcomed in this environment.
    expect((await post(signup, '/api/signup', registration())).status).toBe(200);
    expect(ext.brevo.emails.filter((e) => e.templateId === 31)).toHaveLength(1);
    // Production: its own register, its own list, its own welcome.
    as(PROD);
    expect((await post(signup, '/api/signup', registration())).status).toBe(200);
    expect(ext.brevo.emails.filter((e) => e.templateId === 31)).toHaveLength(2);
    expect(db.tables.signup_welcome_emails.map((w) => w.environment).sort()).toEqual(['preview', 'production']);
    expect(ext.brevo.contactWrites.at(-1)).toMatchObject({ listIds: [14] });
    expect(ext.brevo.contactWrites.at(-1)!.attributes).toMatchObject({ FIRSTNAME: 'Ada' });
  });

  it('Airtable / Brevo SIGNUP reconciliation: each environment syncs only its own rows', async () => {
    // Stored while the integrations were off in both environments.
    as({ ...PROD, INTEGRATIONS_DISABLED: 'airtable,brevo_signup' });
    await post(signup, '/api/signup', registration({ email: 'prod.only@example.com' }));
    as({ ...PREV, INTEGRATIONS_DISABLED: 'airtable,brevo_signup' });
    await post(signup, '/api/signup', registration({ email: 'preview.only@example.com' }));
    as({ INTEGRATIONS_DISABLED: '' });
    // Preview run: only the Preview row leaves.
    await reconcile.GET(reconcileReq());
    const emails = () => ext.airtable.records[UR]!.map((x) => x.fields.EMAIL);
    expect(emails()).toEqual(['preview.only@example.com']);
    expect(ext.brevo.contactWrites.map((w) => w.email)).toEqual(['preview.only@example.com']);
    const prodRow = db.tables.download_registrations.find((r) => r.environment === 'production')!;
    expect(prodRow).toMatchObject({ airtable_sync_status: 'PENDING', brevo_sync_status: 'PENDING' });
    // Production run: its own row.
    as(PROD);
    await reconcile.GET(reconcileReq());
    expect(emails().sort()).toEqual(['preview.only@example.com', 'prod.only@example.com']);
    expect(prodRow).toMatchObject({ airtable_sync_status: 'SYNCED', brevo_sync_status: 'SYNCED' });
  });

  it('legacy rows (environment NULL) are never synced, deduplicated against or marked by any environment', async () => {
    const legacy = {
      id: id(),
      created_at: '2026-11-26T19:48:00.000Z',
      request_id: id(),
      entry_type: 'REGISTRATION',
      source: 'ITALIAN RAINFOREST WEBSITE',
      first_name: 'Legacy',
      last_name: 'Row',
      email: EMAIL,
      request_type: 'DOWNLOAD_CSV',
      locale: 'it',
      page_path: '/it',
      page_section: 'database',
      cta: 'download',
      privacy_consent: true,
      privacy_policy_version: 'draft-2026-11',
      airtable_sync_status: 'PENDING',
      brevo_sync_status: 'SYNCED',
      brevo_contact_id: '4242',
      environment: null,
    };
    db.tables.download_registrations.push({ ...legacy });
    for (const e of [PROD, PREV]) {
      as(e);
      await reconcile.GET(reconcileReq());
      expect(await post(signup, '/api/signup', registration())).toHaveProperty('status', 200);
    }
    expect(db.tables.download_registrations.find((r) => r.environment === null)).toEqual(legacy);
    expect(ext.airtable.records[UR]!.map((x) => x.fields['SUPABASE ID'])).not.toContain(`download_registrations:${legacy.id}`);
    // The legacy SYNCED contact (4242) is not reused: each environment wrote its own list membership.
    expect(ext.brevo.contactWrites.map((w) => w.listIds[0]).sort()).toEqual([114, 14]);
  });
});

describe('reconciliation lock: one lease per environment (supabase/sql/15)', () => {
  it('a Preview run in progress never blocks Production (and the legacy shared lease blocks neither)', async () => {
    const held = (name: string) => ({
      name,
      locked_until: new Date(Date.now() + 60_000).toISOString(),
      holder: 'other',
      updated_at: new Date().toISOString(),
    });
    db.tables.integration_locks.push(held('irf-reconcile'), held('irf-reconcile-preview'));
    as(PREV);
    expect(await (await reconcile.GET(reconcileReq())).json()).toMatchObject({ skipped: 'another run in progress' });
    as(PROD);
    const r = await (await reconcile.GET(reconcileReq())).json();
    expect(r.skipped).toBeUndefined();
    expect(db.tables.integration_locks.map((l) => l.name).sort()).toEqual([
      'irf-reconcile',
      'irf-reconcile-preview',
      'irf-reconcile-production',
    ]);
    // The Production lease is released; the others are untouched.
    expect(db.tables.integration_locks.find((l) => l.name === 'irf-reconcile-production')!.holder).toBeNull();
    expect(db.tables.integration_locks.find((l) => l.name === 'irf-reconcile-preview')!.holder).toBe('other');
    // Two consecutive runs (same millisecond possible): the second is never mistaken for a concurrent one.
    expect((await (await reconcile.GET(reconcileReq())).json()).skipped).toBeUndefined();
  });
});
