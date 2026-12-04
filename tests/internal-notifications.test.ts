/**
 * Internal SMTP notifications (5 triggers) through the REAL route handlers, against simulated
 * Supabase / Brevo / Airtable and a fake SMTP transport. Nothing leaves the process.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIntegrationsMock } from './support/integrations-mock';
import { createSupabaseMock } from './support/supabase-mock';

vi.mock('server-only', () => ({}));

const SUPABASE_URL = 'http://127.0.0.1:54351';
const MOCK = 'http://127.0.0.1:54352';
const KEY = 'test-service-role-key-not-real-0123456789';
const BREVO_KEY = 'xkeysib-notify-not-real';
const INBOX = 'info@italianrainforest.org';
const db = createSupabaseMock(KEY);
const ext = createIntegrationsMock({
  brevoKey: BREVO_KEY,
  listId: 7,
  attributes: ['FIRSTNAME', 'LASTNAME', 'LANGUAGE', 'SUPABASE_ID', 'SOURCE', 'SOURCE_FORM', 'IRF_UNSUBSCRIBE_URL'],
  airtablePat: 'patNOTUSED',
  baseId: 'appNOTUSED0000001',
  subscribersTable: 'tblNOTUSEDSUBS001',
  unsubscribersTable: 'tblNOTUSEDUNSU001',
});

const ENV = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: KEY,
  PRIVACY_POLICY_VERSION: 'draft-2026-11',
  NEWSLETTER_CONSENT_VERSION: 'radar-draft-2026-11',
  BREVO_API_KEY: BREVO_KEY,
  BREVO_API_BASE: `${MOCK}/brevo`,
  BREVO_LIST_ID: '7',
  BREVO_DOI_TEMPLATE_ID: '11',
  BREVO_CONTACT_ATTRIBUTES: 'FIRSTNAME,LASTNAME,LANGUAGE,SUPABASE_ID,SOURCE,SOURCE_FORM',
  NEWSLETTER_TOKEN_SECRET: 'test-token-secret-0123456789abcdef0123456789',
  // SMTP: dummy values (the transport is replaced by a fake one below).
  BREVO_SMTP_HOST: 'smtp.example.invalid',
  BREVO_SMTP_PORT: '587',
  BREVO_SMTP_USER: 'not-a-real-user',
  BREVO_SMTP_PASSWORD: 'not-a-real-password',
  BREVO_SMTP_FROM: INBOX,
  INTERNAL_NOTIFICATION_EMAIL: INBOX,
};
const EXTRA = ['VERCEL_ENV', 'INTERNAL_NOTIFICATIONS_DISABLED', 'INTEGRATIONS_EMAIL_ALLOWLIST'];

type Mail = { from: { name: string; address: string }; to: string; replyTo: string; subject: string; text: string; html: string };
const mails: Mail[] = [];
const smtp = { fail: 0 };
const fakeTransport = {
  sendMail: async (m: Mail) => {
    if (smtp.fail > 0) {
      smtp.fail--;
      throw Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
    }
    mails.push(m);
    return { messageId: `<fake-${mails.length}@smtp>`, rejected: [] };
  },
};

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
        'x-forwarded-for': `10.7.${Math.floor(++ip / 250)}.${ip % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
const id = () => crypto.randomUUID();
const person = {
  firstName: 'Ada',
  lastName: 'Rossi',
  email: 'qa+notify@example.com',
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
  origin: { page: '/it', section: 'database', cta: 'dialog_filtered_csv' },
  ...extra,
});
const upd = (extra: object = {}) => ({
  email: 'qa+notify@example.com',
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
  website: 'https://acme.example',
  details: 'A new venture capital fund in Milan.',
  requestId: id(),
  origin: { page: '/it', section: 'update', cta: 'submit' },
  ...extra,
});
const radar = (extra: object = {}) => ({
  firstName: 'Ada',
  lastName: 'Rossi',
  email: 'qa+radar@example.com',
  privacy: true,
  newsletter: true,
  locale: 'it',
  requestId: id(),
  origin: { page: '/it', section: 'newsletter', cta: 'newsletter_form' },
  company_url: '',
  elapsed: 4000,
  ...extra,
});

let signup: typeof import('@/app/api/signup/route');
let suggest: typeof import('@/app/api/suggest/route');
let download: typeof import('@/app/api/download/route');
let newsletter: typeof import('@/app/api/newsletter/route');

beforeAll(async () => {
  for (const k of [
    'LEAD_WEBHOOK_URL',
    'AIRTABLE_LEADS_TOKEN',
    'AIRTABLE_TOKEN',
    'AIRTABLE_BASE_ID',
    'AIRTABLE_SYNC_PAT',
    'BREVO_SIGNUP_LIST_ID',
    ...EXTRA,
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
  (await import('@/lib/notifications/internal')).setNotificationTransportForTests(fakeTransport as never);
  signup = await import('@/app/api/signup/route');
  suggest = await import('@/app/api/suggest/route');
  download = await import('@/app/api/download/route');
  newsletter = await import('@/app/api/newsletter/route');
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of [...Object.keys(ENV), ...EXTRA]) delete process.env[k];
});
beforeEach(() => {
  db.reset();
  ext.reset();
  mails.length = 0;
  smtp.fail = 0;
  for (const k of EXTRA) delete process.env[k];
  Object.assign(process.env, ENV);
});

describe('the five triggers', () => {
  it('1 · download filtered: fixed sender / recipient, Reply-To = visitor, Italian, Rome time, environment', async () => {
    expect((await post(signup, '/api/signup', reg())).status).toBe(200);
    expect(mails).toHaveLength(1);
    const m = mails[0]!;
    expect(m.subject).toBe('[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova registrazione – Download Filtered Database');
    expect(m.from).toEqual({ name: 'Italian Rainforest Website', address: INBOX });
    expect(m.to).toBe(INBOX);
    expect(m.replyTo).toBe('qa+notify@example.com');
    expect(m.text).toContain('Un nuovo utente si è registrato a Italian Rainforest per scaricare una selezione filtrata del database');
    expect(m.text).toMatch(/Data e ora: \d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}:\d{2} \(Europe\/Rome\)/);
    expect(m.text).toContain('Nome e cognome: Ada Rossi');
    expect(m.text).toContain('Formato: CSV');
    expect(m.text).toContain('Lingua del sito: Italiano (IT)');
    expect(m.text).toContain('Provenienza: /it · database · dialog_filtered_csv');
    expect(m.text).toContain('Ambiente: Locale (sviluppo)');
    expect(m.html).toContain('/brand/irf-logo-blue.png');
  });

  it('2 · download full (EN page): full-database subject, format from the button', async () => {
    await post(
      signup,
      '/api/signup',
      reg({ reason: 'download_bulk', locale: 'en', origin: { page: '/en', section: 'database', cta: 'dialog_all_xlsx' } }),
    );
    expect(mails.map((m) => m.subject)).toEqual(['[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova registrazione – Download Full Database']);
    expect(mails[0]!.text).toContain('Formato: Excel (XLSX)');
    expect(mails[0]!.text).toContain('Lingua del sito: Inglese (EN)');
  });

  it('3 · Sharing is Caring: embed type', async () => {
    await post(
      signup,
      '/api/signup',
      reg({
        reason: 'embed',
        embedKind: 'database',
        embedLocale: 'en',
        origin: { page: '/it', section: 'share_database', cta: 'unlock_button' },
      }),
    );
    expect(mails.map((m) => m.subject)).toEqual(['[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova registrazione – Sharing is Caring']);
    expect(mails[0]!.text).toContain('Tipologia di embed: Database');
  });

  it('4 · update request: one notification per request, also from the same person', async () => {
    await post(suggest, '/api/suggest', upd());
    await post(suggest, '/api/suggest', upd({ type: 'correction', details: 'The address of the office has changed.' }));
    expect(mails.map((m) => m.subject)).toEqual([
      '[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova richiesta – Aggiornamento database',
      '[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova richiesta – Aggiornamento database',
    ]);
    expect(mails[0]!.text).toContain('Tipologia di aggiornamento: Nuovo player');
    expect(mails[0]!.text).toContain('Organizzazione interessata: Acme Ventures');
    expect(mails[0]!.text).toContain('Sito web dell’organizzazione: https://acme.example');
    expect(mails[1]!.text).toContain('Tipologia di aggiornamento: Correzione di un dato');
    // The referent (all four fields mandatory in the form) is in the notification.
    for (const line of ['Nome referente: Ada', 'Cognome referente: Rossi', 'Telefono referente: +39 333 1234567'])
      expect(mails[0]!.text).toContain(line);
    expect(mails[0]!.text).toMatch(/Email referente: \S+@/);
  });

  it('5 · RAINFOREST RADAR: a new request is announced as pending, never as a confirmed subscriber', async () => {
    expect((await post(newsletter, '/api/newsletter', radar())).status).toBe(200);
    expect(mails.map((m) => m.subject)).toEqual(['[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova richiesta di iscrizione – Rainforest Radar']);
    expect(mails[0]!.text).toContain('In attesa di conferma (double opt-in): non ancora iscritto');
    expect(mails[0]!.text).not.toContain('Nuovo iscritto');
  });
});

describe('one-time registrations and duplicates', () => {
  it('the same sign-up sent twice (retry, double click) → one notification', async () => {
    const r = reg();
    await post(signup, '/api/signup', r);
    await post(signup, '/api/signup', r);
    expect(mails).toHaveLength(1);
  });

  it('later downloads, map files and embed copies → no notification', async () => {
    const r = reg();
    await post(signup, '/api/signup', r);
    await post(
      signup,
      '/api/signup',
      reg({ entry: 'event', registrationId: r.requestId, reason: 'map_png', rowCount: 10, filterQuery: 'scope=filtered' }),
    );
    await post(signup, '/api/signup', reg({ entry: 'event', registrationId: r.requestId, reason: 'embed', embedKind: 'map' }));
    await post(download, '/api/download', {
      ...person,
      format: 'csv',
      query: 'scope=all',
      requestId: id(),
      origin: { page: '/it', section: 'database', cta: 'dialog_all_csv' },
    });
    expect(mails).toHaveLength(1);
  });

  it('a known pending / repeated RADAR request → no second notification', async () => {
    await post(newsletter, '/api/newsletter', radar());
    await post(newsletter, '/api/newsletter', radar());
    expect(mails).toHaveLength(1);
  });

  it('newsletter consent from another form → the registration and the RADAR request (two notifications)', async () => {
    await post(signup, '/api/signup', reg({ marketing: true }));
    expect(mails.map((m) => m.subject)).toEqual([
      '[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova registrazione – Download Filtered Database',
      '[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova richiesta di iscrizione – Rainforest Radar',
    ]);
    expect(mails[0]!.text).toContain('Consenso newsletter Rainforest Radar: Sì (in attesa di conferma double opt-in)');
    // Same address already pending: a later update request with consent is not a new RADAR request.
    await post(suggest, '/api/suggest', upd({ marketing: true }));
    expect(mails.map((m) => m.subject).slice(2)).toEqual(['[TEST PREVIEW] [ITALIAN RAINFOREST] Nuova richiesta – Aggiornamento database']);
  });

  it('invalid or automated submissions → no notification', async () => {
    await post(signup, '/api/signup', reg({ email: 'not-an-email' }));
    await post(signup, '/api/signup', reg({ company_url: 'https://spam.example' })); // honeypot
    await post(suggest, '/api/suggest', upd({ elapsed: 100 })); // too fast
    expect(mails).toHaveLength(0);
  });
});

describe('safety', () => {
  it('SMTP failure: the visitor still gets the success answer, the record and CRM flows are kept', async () => {
    smtp.fail = 1;
    expect((await post(signup, '/api/signup', reg())).status).toBe(200);
    expect(db.tables.download_registrations).toHaveLength(1);
    expect(mails).toHaveLength(0);
  });

  it('values are escaped in the HTML (no injection) and control characters removed', async () => {
    await post(
      suggest,
      '/api/suggest',
      upd({ organization: '<img src=x onerror=alert(1)> Acme', details: 'Line one <script>alert(1)</script>\nline two' }),
    );
    const m = mails[0]!;
    expect(m.html).not.toContain('<script>');
    expect(m.html).not.toContain('<img src=x');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it('Production: no [TEST PREVIEW] prefix; kill switch stops everything', async () => {
    process.env.VERCEL_ENV = 'production';
    await post(suggest, '/api/suggest', upd());
    expect(mails[0]!.subject).toBe('[ITALIAN RAINFOREST] Nuova richiesta – Aggiornamento database');
    expect(mails[0]!.text).toContain('Ambiente: Production');
    process.env.INTERNAL_NOTIFICATIONS_DISABLED = 'true';
    await post(suggest, '/api/suggest', upd());
    expect(mails).toHaveLength(1);
  });

  it('Preview: only submissions from the allowlisted test address are notified (a real visitor never is)', async () => {
    process.env.VERCEL_ENV = 'preview';
    // No allowlist on Preview: closed.
    await post(suggest, '/api/suggest', upd());
    expect(mails).toHaveLength(0);
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = 'info@italianrainforest.org';
    await post(suggest, '/api/suggest', upd()); // the default test visitor is not the allowlisted address
    expect(mails).toHaveLength(0);
    expect(db.tables.database_update_requests).toHaveLength(2); // still stored
    await post(suggest, '/api/suggest', upd({ email: 'INFO@italianrainforest.org' }));
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject.startsWith('[TEST PREVIEW] ')).toBe(true);
    // QA records never, whatever the allowlist.
    process.env.INTEGRATIONS_EMAIL_ALLOWLIST = '@example.com';
    await post(suggest, '/api/suggest', upd({ email: 'test-irf-qa+n1@example.com' }));
    expect(mails).toHaveLength(1);
  });

  it('sender and recipient can never come from the request', async () => {
    await post(signup, '/api/signup', reg({ to: 'attacker@example.com', from: 'attacker@example.com' }));
    for (const m of mails) {
      expect(m.to).toBe(INBOX);
      expect(m.from.address).toBe(INBOX);
    }
  });
});
