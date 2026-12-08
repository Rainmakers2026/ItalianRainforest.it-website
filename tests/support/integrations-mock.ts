/**
 * In-memory stand-ins for Brevo (API v3) and Airtable (Web API) — tests and e2e only, so no
 * email is sent and no Airtable record is written. They enforce what the real services
 * enforce for RAINFOREST RADAR: the API key, the documented request shapes, the Brevo
 * contact attributes that exist, and the Airtable field TYPES of the CRM tables of base IRF
 * (typecast off), so a wrong mapping fails the tests.
 *
 *   /brevo/v3/contacts/doubleOptinConfirmation   POST
 *   /brevo/v3/contacts/{email}                   GET
 *   /brevo/v3/contacts                           POST (create, or update with updateEnabled)
 *   /brevo/v3/smtp/email                         POST
 *   /brevo/v3/contacts/lists/{id}/contacts/remove POST (website unsubscription)
 *   /airtable/v0/{base}/{table}                  PATCH (upsert) · GET (filterByFormula) · DELETE
 *   /airtable/v0/meta/bases/{base}/tables        GET
 */

type Contact = { id: number; email: string; listIds: number[]; listUnsubscribed: number[]; emailBlacklisted: boolean; attributes: Record<string, unknown> };
type Rec = { id: string; createdTime: string; fields: Record<string, unknown> };
type FieldType = 'singleLineText' | 'email' | 'dateTime' | 'singleSelect' | 'checkbox' | 'multilineText' | 'url' | 'phoneNumber';
type FieldDef = { type: FieldType; options?: string[] };

const T: Record<string, FieldDef> = {
  text: { type: 'singleLineText' },
  email: { type: 'email' },
  date: { type: 'dateTime' },
  check: { type: 'checkbox' },
  long: { type: 'multilineText' },
};
/**
 * The owner's CRM tables in base IRF (2026-12-04): existing fields + the technical ones added
 * on 2026-12-04 (SUPABASE ID, REQUEST DATE, REQUEST SOURCE, EMAIL, REGISTRATION DATE, SOURCE).
 * Team fields the sync never writes are included so a write to them would still type-check.
 */
export const AIRTABLE_TABLES = {
  userRequests: {
    Name: T.text!, 'REFERENCE NAME': T.text!, 'REFERENCE SURNAME': T.text!,
    'TYPE OF REQUEST': { type: 'singleSelect', options: ['NEW PLAYER', 'DATA CORRECTION', 'BECOME A PARTNER', 'OTHER'] },
    Notes: T.date!, EMAIL: T.email!, 'PHONE NUMBER': { type: 'phoneNumber' },
    Assignee: { type: 'singleSelect', options: ['MAP DOWNLOAD', 'DATABASE DOWNLOAD', 'EMBED CODE', 'DATABASE UPDATE REQUEST'] },
    Status: { type: 'singleSelect', options: ['Todo', 'In progress', 'Done'] },
    'ORGANIZATION CONCERNED': T.text!, WEBSITE: { type: 'url' },
    'REVIEW STATUS': { type: 'singleSelect', options: ['PENDING', 'IN_REVIEW', ' APPROVED', 'REJECTED', 'PUBLISHED'] },
    'UPDATE DETAILS': T.long!, 'PRIVACY ACKNOWLEDGMENT': T.check!, 'NEWSLETTER CONSENT': T.check!,
    'STATUS 2': { type: 'singleSelect', options: ['NEW', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED'] }, 'INTERNAL NOTES': T.text!,
    'SUPABASE ID': T.text!, 'REQUEST DATE': T.date!,
    'REQUEST SOURCE': { type: 'singleSelect', options: ['DATABASE DOWNLOAD - FULL', 'DATABASE DOWNLOAD - FILTERED', 'MAP DOWNLOAD', 'EMBED MAP', 'EMBED DATABASE', 'DATABASE UPDATE REQUEST', 'BECOME A PARTNER'] },
    // Added by hand by the owner on 2026-12-08 for BECOME A PARTNER (verified read-only on the live base).
    LANGUAGE: { type: 'singleSelect', options: ['IT', 'EN'] },
  } as Record<string, FieldDef>,
  subscribers: {
    Name: T.text!, Notes: T.text!, Assignee: T.text!, Status: { type: 'singleSelect', options: ['Todo', 'In progress', 'Done'] },
    'SOURCE FORM': { type: 'singleSelect', options: ['RAINFOREST RADAR'] }, LANGUAGE: { type: 'singleSelect', options: ['IT', 'EN'] },
    'NEWSLETTER CONSENT': T.check!, 'CONSENT DATE': T.date!, 'CONSENT VERSION': T.text!, 'PRIVACY VERSION': T.text!, 'DOUBLE OPT-IN': T.check!,
    'DOUBLE OPT-IN CONFIRMATION DATE': T.date!, 'STATUS 2': { type: 'singleSelect', options: [] }, 'BREVO CONTACT ID': T.text!, 'LAST BREVO SYNC': T.date!,
    'SUPABASE ID': T.text!, EMAIL: T.email!, 'REGISTRATION DATE': T.date!, SOURCE: T.text!,
  } as Record<string, FieldDef>,
  unsubscribers: {
    Name: T.text!, Notes: T.text!, Assignee: T.text!, Status: { type: 'singleSelect', options: ['Todo', 'In progress', 'Done'] },
    'SOURCE FORM': T.text!, LANGUAGE: { type: 'singleSelect', options: ['IT', 'EN'] }, 'ORIGINAL CONSENT DATE': T.date!,
    'CONSENT VERSION': T.text!, 'PRIVACY VERSION': T.text!, 'UNSUBSCRIBE DATE': T.date!,
    'UNSUBSCRIBE CHANNEL': { type: 'singleSelect', options: ['INTERNAL EMAIL LINK'] }, 'UNSUBSCRIBE REASON': { type: 'singleSelect', options: ['UNSUBSCRIBED'] },
    'STATUS 2': { type: 'singleSelect', options: ['UNSUBSCRIBED'] }, 'BREVO CONTACT ID': T.text!, 'LAST BREVO SYNC': T.text!,
    'SUPABASE ID': T.text!, EMAIL: T.email!, 'REGISTRATION DATE': T.date!,
  } as Record<string, FieldDef>,
};

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export function createIntegrationsMock(o: { brevoKey: string; listId: number; attributes: string[]; airtablePat: string; baseId: string; subscribersTable: string; unsubscribersTable: string; userRequestsTable?: string }) {
  const ur = o.userRequestsTable ?? 'tblNOUSERREQUEST1';
  let nextContactId = 1000;
  let nextRec = 0;
  const brevo = {
    contacts: new Map<string, Contact>(),
    doiRequests: [] as { email: string; includeListIds: number[]; templateId: number; redirectionUrl: string; attributes: Record<string, unknown> }[],
    emails: [] as { templateId: number; to: string; params: Record<string, unknown> }[],
    /** smtp: refusals (status smtpStatus, default 429 = refused); smtpLost: sent, then the response is lost. */
    fail: { doi: 0, smtp: 0, smtpStatus: 429, smtpLost: 0, contacts: 0, listRemove: 0 },
    /** POST /v3/contacts/lists/{id}/contacts/remove calls. */
    listRemovals: [] as { listId: number; emails: string[] }[],
    /** POST /v3/contacts calls (SIGNUP list). */
    contactWrites: [] as { email: string; listIds: number[]; attributes: Record<string, unknown> }[],
  };
  const airtable = {
    records: { [o.subscribersTable]: [] as Rec[], [o.unsubscribersTable]: [] as Rec[], [ur]: [] as Rec[] } as Record<string, Rec[]>,
    /** Field definitions per table id (tests can degrade a type to simulate the current base). */
    schema: { [o.subscribersTable]: { ...AIRTABLE_TABLES.subscribers }, [o.unsubscribersTable]: { ...AIRTABLE_TABLES.unsubscribers }, [ur]: { ...AIRTABLE_TABLES.userRequests } } as Record<string, Record<string, FieldDef>>,
    fail: 0,
    requests: [] as string[],
  };
  const brevoErr = (status: number, code: string) => Response.json({ code, message: code }, { status });
  const atErr = (status: number, type: string) => Response.json({ error: { type, message: type } }, { status });

  /** Simulates the recipient clicking the confirmation link: Brevo adds the contact to the list. */
  function clickConfirmation(email: string): string {
    const req = [...brevo.doiRequests].reverse().find((r) => r.email === email);
    if (!req) throw new Error('mock: no double opt-in request for this email');
    const c = brevo.contacts.get(email) ?? { id: nextContactId++, email, listIds: [], listUnsubscribed: [], emailBlacklisted: false, attributes: {} };
    c.listIds = [...new Set([...c.listIds, ...req.includeListIds])];
    c.listUnsubscribed = c.listUnsubscribed.filter((l) => !req.includeListIds.includes(l));
    c.emailBlacklisted = false;
    Object.assign(c.attributes, req.attributes);
    brevo.contacts.set(email, c);
    return req.redirectionUrl;
  }

  function checkValue(def: FieldDef | undefined, name: string, v: unknown): string | null {
    if (!def) return `UNKNOWN_FIELD_NAME ${name}`;
    if (v === null || v === undefined) return null;
    switch (def.type) {
      case 'checkbox':
        return typeof v === 'boolean' ? null : `INVALID_VALUE_FOR_COLUMN ${name}`;
      case 'dateTime':
        return typeof v === 'string' && ISO.test(v) ? null : `INVALID_VALUE_FOR_COLUMN ${name}`;
      case 'email':
        return typeof v === 'string' && /^[^\s@]+@[^\s@]+$/.test(v) ? null : `INVALID_VALUE_FOR_COLUMN ${name}`;
      case 'singleSelect':
        return typeof v === 'string' && def.options!.includes(v) ? null : `INVALID_MULTIPLE_CHOICE_OPTIONS ${name}`;
      default:
        return typeof v === 'string' ? null : `INVALID_VALUE_FOR_COLUMN ${name}`;
    }
  }

  async function handleBrevo(req: Request, path: string): Promise<Response> {
    if (req.headers.get('api-key') !== o.brevoKey) return brevoErr(401, 'unauthorized');
    if (req.method === 'POST' && path === '/v3/contacts/doubleOptinConfirmation') {
      if (brevo.fail.doi > 0) return brevo.fail.doi--, brevoErr(503, 'service_unavailable');
      const b = (await req.json()) as (typeof brevo.doiRequests)[number];
      if (typeof b.email !== 'string' || !Array.isArray(b.includeListIds) || !b.includeListIds.length || typeof b.templateId !== 'number' || typeof b.redirectionUrl !== 'string') return brevoErr(400, 'missing_parameter');
      const unknown = Object.keys(b.attributes ?? {}).filter((k) => !o.attributes.includes(k));
      if (unknown.length) return brevoErr(400, 'invalid_parameter');
      brevo.doiRequests.push({ ...b, attributes: b.attributes ?? {} });
      return Response.json({}, { status: 201 });
    }
    if (req.method === 'POST' && path === '/v3/contacts') {
      if (brevo.fail.contacts > 0) return brevo.fail.contacts--, brevoErr(400, 'invalid_parameter');
      const b = (await req.json()) as { email?: string; attributes?: Record<string, unknown>; listIds?: number[]; updateEnabled?: boolean; emailBlacklisted?: boolean };
      if (typeof b.email !== 'string' || !Array.isArray(b.listIds)) return brevoErr(400, 'missing_parameter');
      // The site must never touch the blocklist.
      if ('emailBlacklisted' in b) return brevoErr(400, 'invalid_parameter');
      const unknown = Object.keys(b.attributes ?? {}).filter((k) => !o.attributes.includes(k));
      if (unknown.length) return brevoErr(400, 'invalid_parameter');
      brevo.contactWrites.push({ email: b.email, listIds: b.listIds, attributes: b.attributes ?? {} });
      const existing = brevo.contacts.get(b.email);
      if (existing && !b.updateEnabled) return brevoErr(400, 'duplicate_parameter');
      const c = existing ?? { id: nextContactId++, email: b.email, listIds: [], listUnsubscribed: [], emailBlacklisted: false, attributes: {} };
      c.listIds = [...new Set([...c.listIds, ...b.listIds])];
      Object.assign(c.attributes, b.attributes ?? {});
      brevo.contacts.set(b.email, c);
      return existing ? new Response(null, { status: 204 }) : Response.json({ id: c.id }, { status: 201 });
    }
    const lr = /^\/v3\/contacts\/lists\/(\d+)\/contacts\/remove$/.exec(path);
    if (req.method === 'POST' && lr) {
      if (brevo.fail.listRemove > 0) return brevo.fail.listRemove--, brevoErr(503, 'service_unavailable');
      const b = (await req.json()) as { emails?: string[] };
      if (!Array.isArray(b.emails) || !b.emails.length) return brevoErr(400, 'missing_parameter');
      const listId = Number(lr[1]);
      brevo.listRemovals.push({ listId, emails: b.emails });
      const members = b.emails.map((em) => brevo.contacts.get(em)).filter((c) => c && c.listIds.includes(listId));
      // Real Brevo: 400 when no given contact is in the list.
      if (!members.length) return brevoErr(400, 'invalid_parameter');
      for (const c of members) c!.listIds = c!.listIds.filter((l) => l !== listId);
      return Response.json({ contacts: { success: b.emails, failure: [] } }, { status: 201 });
    }
    const m = /^\/v3\/contacts\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && m) {
      const c = brevo.contacts.get(decodeURIComponent(m[1]!));
      return c ? Response.json({ ...c, createdAt: new Date().toISOString(), modifiedAt: new Date().toISOString(), statistics: {} }) : brevoErr(404, 'document_not_found');
    }
    if (req.method === 'POST' && path === '/v3/smtp/email') {
      if (brevo.fail.smtp > 0) return brevo.fail.smtp--, brevoErr(brevo.fail.smtpStatus, brevo.fail.smtpStatus === 429 ? 'too_many_requests' : 'service_unavailable');
      const b = (await req.json()) as { templateId?: number; to?: { email: string }[]; params?: Record<string, unknown> };
      if (typeof b.templateId !== 'number' || !b.to?.[0]?.email) return brevoErr(400, 'missing_parameter');
      brevo.emails.push({ templateId: b.templateId, to: b.to[0].email, params: b.params ?? {} });
      // Accepted and sent, but the answer never reaches the caller.
      if (brevo.fail.smtpLost > 0) {
        brevo.fail.smtpLost--;
        throw new TypeError('fetch failed');
      }
      return Response.json({ messageId: `<mock-${brevo.emails.length}@relay.mock>` }, { status: 201 });
    }
    return brevoErr(404, 'not_found');
  }

  async function handleAirtable(req: Request, url: URL, path: string): Promise<Response> {
    airtable.requests.push(`${req.method} ${path}`);
    if (req.headers.get('authorization') !== `Bearer ${o.airtablePat}`) return atErr(401, 'AUTHENTICATION_REQUIRED');
    if (req.method === 'GET' && path === `/v0/meta/bases/${o.baseId}/tables`) {
      return Response.json({
        tables: Object.entries(airtable.schema).map(([id, fields]) => ({
          id,
          name: id === o.subscribersTable ? 'NEWSLETTER IRF SUBSCRIBED USERS' : id === ur ? 'IRF - USERS REQUESTS' : 'NEWSLETTER IRF UNSUBSCRIBED USERS',
          primaryFieldId: `fld${Object.keys(fields).indexOf('Name')}`,
          fields: Object.entries(fields).map(([name, d], i) => ({
            id: `fld${i}`,
            name,
            type: d.type,
            options: d.type === 'singleSelect' ? { choices: d.options!.map((c) => ({ name: c })) } : d.type === 'dateTime' ? { dateFormat: { name: 'european' }, timeFormat: { name: '24hour' }, timeZone: 'Europe/Rome' } : undefined,
          })),
        })),
      });
    }
    const m = /^\/v0\/([^/]+)\/([^/]+)$/.exec(path);
    if (!m || m[1] !== o.baseId || !(m[2]! in airtable.records)) return atErr(404, 'NOT_FOUND');
    if (airtable.fail > 0 && req.method !== 'GET') return airtable.fail--, atErr(503, 'SERVICE_UNAVAILABLE');
    const table = m[2]!;
    const rows = airtable.records[table]!;
    if (req.method === 'PATCH') {
      const b = (await req.json()) as { performUpsert?: { fieldsToMergeOn: string[] }; records: { fields: Record<string, unknown> }[]; typecast?: boolean };
      if (b.typecast) return atErr(422, 'TYPECAST_NOT_EXPECTED');
      const merge = b.performUpsert?.fieldsToMergeOn;
      if (!merge || merge.length !== 1 || merge[0] !== 'SUPABASE ID') return atErr(422, 'INVALID_REQUEST_UNKNOWN');
      const out: Rec[] = [];
      for (const r of b.records) {
        for (const [k, v] of Object.entries(r.fields)) {
          const e = checkValue(airtable.schema[table]![k], k, v);
          if (e) return atErr(422, e.split(' ')[0]!);
        }
        const existing = rows.filter((x) => x.fields['SUPABASE ID'] === r.fields['SUPABASE ID']);
        if (existing.length > 1) return atErr(422, 'MULTIPLE_MATCHES');
        const clean = Object.fromEntries(Object.entries(r.fields).filter(([, v]) => v !== null));
        if (existing[0]) {
          for (const [k, v] of Object.entries(r.fields)) v === null ? delete existing[0].fields[k] : (existing[0].fields[k] = v);
          out.push(existing[0]);
        } else {
          const rec = { id: `rec${String(++nextRec).padStart(14, '0')}`, createdTime: new Date().toISOString(), fields: clean };
          rows.push(rec);
          out.push(rec);
        }
      }
      return Response.json({ records: out });
    }
    if (req.method === 'GET') {
      const f = /^\{SUPABASE ID\}='([0-9a-f-]{36})'$/.exec(url.searchParams.get('filterByFormula') ?? '');
      return Response.json({ records: f ? rows.filter((r) => r.fields['SUPABASE ID'] === f[1]).map((r) => ({ id: r.id, fields: { 'SUPABASE ID': r.fields['SUPABASE ID'] } })) : [] });
    }
    if (req.method === 'DELETE') {
      const ids = url.searchParams.getAll('records[]');
      const found = ids.filter((id) => rows.some((r) => r.id === id));
      if (!found.length) return atErr(404, 'NOT_FOUND');
      airtable.records[table] = rows.filter((r) => !ids.includes(r.id));
      return Response.json({ records: found.map((id) => ({ id, deleted: true })) });
    }
    return atErr(405, 'METHOD_NOT_ALLOWED');
  }

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/brevo/')) return handleBrevo(req, url.pathname.slice('/brevo'.length));
    if (url.pathname.startsWith('/airtable/')) return handleAirtable(req, url, url.pathname.slice('/airtable'.length));
    return new Response('not found', { status: 404 });
  }

  const reset = () => {
    nextContactId = 1000;
    nextRec = 0;
    brevo.contacts.clear();
    brevo.doiRequests.length = 0;
    brevo.emails.length = 0;
    brevo.fail.doi = brevo.fail.smtp = brevo.fail.smtpLost = brevo.fail.contacts = brevo.fail.listRemove = 0;
    brevo.listRemovals.length = 0;
    brevo.contactWrites.length = 0;
    brevo.fail.smtpStatus = 429;
    for (const k of Object.keys(airtable.records)) airtable.records[k] = [];
    airtable.schema = { [o.subscribersTable]: { ...AIRTABLE_TABLES.subscribers }, [o.unsubscribersTable]: { ...AIRTABLE_TABLES.unsubscribers }, [ur]: { ...AIRTABLE_TABLES.userRequests } };
    airtable.fail = 0;
    airtable.requests.length = 0;
  };

  return { brevo, airtable, handle, clickConfirmation, reset };
}
