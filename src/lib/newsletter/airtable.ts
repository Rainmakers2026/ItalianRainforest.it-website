import 'server-only';
import { assertOutboundOpen } from '../integrations/guard';
import { airtableTableAllowed } from '../integrations/targets';
import type { AirtableSyncConfig } from './config';

/**
 * Airtable CRM sync — base IRF (AIRTABLE_SYNC_BASE_ID), the base that also holds the
 * Rainmakers OS master (owner decision 2026-12-04). Writes only to the three allowlisted CRM
 * tables, never to the master (assertWritableTable). One-way: Supabase → Airtable. Nothing is
 * ever read back from Airtable into Supabase, so a manual edit in Airtable can never
 * reactivate a contact.
 *
 *   NEWSLETTER IRF SUBSCRIBED USERS   ← SUBSCRIBED + double opt-in + consent (upsert on SUPABASE ID)
 *   NEWSLETTER IRF UNSUBSCRIBED USERS ← UNSUBSCRIBED (upsert, verified, then removal from SUBSCRIBED)
 *   IRF - USERS REQUESTS              ← registrations and update requests (user-requests-sync)
 *
 * typecast is off: a field with the wrong type or a missing select option fails loudly
 * (see `checkSchema`), it is never silently converted.
 */

export class AirtableError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`Airtable request failed (${status}${code ? ` ${code}` : ''})`);
    this.status = status;
    this.code = code;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A connection to the sync base (token + base): shared by the newsletter and the user-request syncs. */
export type AirtableConn = Pick<AirtableSyncConfig, 'pat' | 'baseUrl' | 'baseId'>;

/**
 * The CRM tables share base IRF with the Rainmakers OS master. A token cannot be limited to
 * some tables of a base, so the application enforces it: every write (PATCH / DELETE) must
 * target `/v0/<sync base>/<table id>` with a table id in the explicit allowlist
 * (AIRTABLE_USER_REQUESTS_TABLE_ID, AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID,
 * AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID), and never the master table (AIRTABLE_TABLE)
 * or the master's base when it is a different one. Table names in paths are refused.
 * This is an application control, not an Airtable permission.
 */
export function writableTableIds(): string[] {
  const master = process.env.AIRTABLE_TABLE?.trim();
  return ['AIRTABLE_USER_REQUESTS_TABLE_ID', 'AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID', 'AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID']
    .map((k) => process.env[k]?.trim() ?? '')
    .filter((id) => /^tbl[A-Za-z0-9]{14}$/.test(id) && id !== master);
}

export function assertWritableTable(cfg: AirtableConn, path: string): void {
  const m = /^\/v0\/(app[A-Za-z0-9]{14})\/(tbl[A-Za-z0-9]{14})(?:[/?]|$)/.exec(path);
  // The base must be the configured CRM base (not just the one the caller passed).
  if (!m || m[1] !== cfg.baseId || m[1] !== process.env.AIRTABLE_SYNC_BASE_ID?.trim()) throw new AirtableError(0, 'forbidden_table');
  const table = m[2]!;
  if (table === process.env.AIRTABLE_TABLE?.trim()) throw new AirtableError(0, 'forbidden_master_table');
  if (!writableTableIds().includes(table)) throw new AirtableError(0, 'forbidden_table');
  // Outside Production, never a production CRM table (src/lib/integrations/targets.ts).
  if (!airtableTableAllowed(table, cfg.baseUrl)) throw new AirtableError(0, 'forbidden_production_table');
}

async function call<T>(cfg: AirtableConn, method: 'GET' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  // Kill switch backstop: INTEGRATIONS_DISABLED=all → no Airtable request at all (reads included).
  assertOutboundOpen('airtable');
  // Guard: only the allowlisted CRM tables (reads and writes), never the Rainmakers OS
  // master — checked before any request. The schema read (GET /v0/meta/…) is the only exception.
  if (!(method === 'GET' && path === `/v0/meta/bases/${process.env.AIRTABLE_SYNC_BASE_ID?.trim()}/tables`)) assertWritableTable(cfg, path);
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${cfg.pat}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      if (attempt < 1) {
        await wait(500);
        continue;
      }
      throw new AirtableError(0, 'network');
    }
    // 5 requests / second per base; on 429 Airtable asks to wait 30 s: leave it to the
    // reconciliation job instead of blocking the request.
    if (res.status >= 500 && attempt < 1) {
      await wait(800);
      continue;
    }
    const data = (await res.json().catch(() => null)) as T & { error?: { type?: string } | string };
    if (!res.ok) {
      const code = typeof data?.error === 'string' ? data.error : (data?.error?.type ?? '');
      throw new AirtableError(res.status, String(code).slice(0, 60));
    }
    return data;
  }
}

/** The subscriber row as read from Supabase (only the columns the sync needs). */
export type SubscriberRow = {
  id: string;
  created_at: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  source: string;
  source_form: string;
  locale: string | null;
  newsletter_consent: boolean;
  newsletter_consent_at: string | null;
  newsletter_consent_version: string | null;
  privacy_notice_version: string | null;
  double_opt_in_confirmed: boolean;
  double_opt_in_confirmed_at: string | null;
  subscription_status: 'PENDING' | 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'BLOCKED';
  unsubscribed_at: string | null;
  unsubscribe_channel: string | null;
  unsubscribe_reason: string | null;
  brevo_contact_id: number | string | null;
  brevo_synced_at: string | null;
};

/** ISO 8601 UTC for Airtable date-time fields; null stays null (never invented). */
const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : null);
const text = (v: string | null | undefined) => (v === undefined || v === null || v === '' ? null : String(v));

/**
 * Fields written to NEWSLETTER IRF SUBSCRIBED USERS (base IRF). Exact Airtable names: the
 * table is the owner's, the sync adapts to it. Fields not listed (Notes, Assignee, Status,
 * Attachments, STATUS 2…) belong to the team and are never written.
 */
export const SUBSCRIBER_FIELDS = [
  'SUPABASE ID',
  'Name',
  'EMAIL',
  'REGISTRATION DATE',
  'SOURCE',
  'SOURCE FORM',
  'LANGUAGE',
  'NEWSLETTER CONSENT',
  'CONSENT DATE',
  'CONSENT VERSION',
  'PRIVACY VERSION',
  'DOUBLE OPT-IN',
  'DOUBLE OPT-IN CONFIRMATION DATE',
  'BREVO CONTACT ID',
  'LAST BREVO SYNC',
] as const;

/** Fields written to NEWSLETTER IRF UNSUBSCRIBED USERS (base IRF). */
export const UNSUBSCRIBER_FIELDS = [
  'SUPABASE ID',
  'Name',
  'EMAIL',
  'REGISTRATION DATE',
  'SOURCE FORM',
  'LANGUAGE',
  'ORIGINAL CONSENT DATE',
  'CONSENT VERSION',
  'PRIVACY VERSION',
  'UNSUBSCRIBE DATE',
  'UNSUBSCRIBE CHANNEL',
  'STATUS 2',
  'BREVO CONTACT ID',
  'LAST BREVO SYNC',
] as const;

/** Record label (primary field "Name"): the person, else the email. */
const label = (first: string | null | undefined, last: string | null | undefined, email: string) =>
  [first, last].map((x) => (x ?? '').trim()).filter(Boolean).join(' ') || email;
/** LANGUAGE select of the newsletter tables: IT / EN. */
const lang = (l: string | null | undefined) => (l === 'it' ? 'IT' : l === 'en' ? 'EN' : null);
/** UNSUBSCRIBE CHANNEL select: the only option is the unsubscribe link of the Brevo emails. */
const channel = (c: string | null | undefined) => (c === 'BREVO' ? 'INTERNAL EMAIL LINK' : null);

export function subscriberFields(s: SubscriberRow): Record<(typeof SUBSCRIBER_FIELDS)[number], string | boolean | null> {
  return {
    'SUPABASE ID': s.id,
    Name: label(s.first_name, s.last_name, s.email),
    EMAIL: s.email,
    'REGISTRATION DATE': iso(s.created_at),
    SOURCE: text(s.source_form),
    'SOURCE FORM': 'RAINFOREST RADAR',
    LANGUAGE: lang(s.locale),
    'NEWSLETTER CONSENT': !!s.newsletter_consent,
    'CONSENT DATE': iso(s.newsletter_consent_at),
    'CONSENT VERSION': text(s.newsletter_consent_version),
    'PRIVACY VERSION': text(s.privacy_notice_version),
    'DOUBLE OPT-IN': !!s.double_opt_in_confirmed,
    'DOUBLE OPT-IN CONFIRMATION DATE': iso(s.double_opt_in_confirmed_at),
    'BREVO CONTACT ID': s.brevo_contact_id === null || s.brevo_contact_id === undefined ? null : String(s.brevo_contact_id),
    'LAST BREVO SYNC': iso(s.brevo_synced_at),
  };
}

/** `originalConsentAt`: the first recorded consent (history), not the latest one. */
export function unsubscriberFields(
  s: SubscriberRow,
  originalConsentAt: string | null,
): Record<(typeof UNSUBSCRIBER_FIELDS)[number], string | null> {
  return {
    'SUPABASE ID': s.id,
    Name: label(s.first_name, s.last_name, s.email),
    EMAIL: s.email,
    'REGISTRATION DATE': iso(s.created_at),
    'SOURCE FORM': text(s.source_form),
    LANGUAGE: lang(s.locale),
    'ORIGINAL CONSENT DATE': iso(originalConsentAt ?? s.newsletter_consent_at),
    'CONSENT VERSION': text(s.newsletter_consent_version),
    'PRIVACY VERSION': text(s.privacy_notice_version),
    'UNSUBSCRIBE DATE': iso(s.unsubscribed_at),
    'UNSUBSCRIBE CHANNEL': channel(s.unsubscribe_channel),
    'STATUS 2': 'UNSUBSCRIBED',
    'BREVO CONTACT ID': s.brevo_contact_id === null || s.brevo_contact_id === undefined ? null : String(s.brevo_contact_id),
    // Text field in this table (not a date).
    'LAST BREVO SYNC': iso(s.brevo_synced_at),
  };
}

// ---------------------------------------------------------------------------------------
// IRF - USERS REQUESTS — the initial registrations (download / embed) and the database
// update requests. Operative fields edited by the team in Airtable (REVIEW STATUS, STATUS,
// INTERNAL NOTES) are NEVER written: the upsert (PATCH) leaves fields it does not send.
// ---------------------------------------------------------------------------------------
export type UserRequestTable = 'download_registrations' | 'sharing_is_caring_registrations' | 'database_update_requests' | 'partner_requests';
export type UserRequestRow = {
  id: string | number;
  created_at: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  page_section?: string | null;
  request_type?: string | null;
  download_scope?: 'ALL' | 'FILTERED' | null;
  cta?: string | null;
  embed_kind?: 'MAP' | 'DATABASE' | null;
  change_type?: 'NEW' | 'CORRECTION' | 'OTHER' | null;
  organization_name?: string | null;
  website?: string | null;
  details?: string | null;
  /** partner_requests only (supabase/sql/13). */
  phone?: string | null;
  role?: string | null;
  message?: string | null;
  locale?: 'it' | 'en' | null;
  privacy_consent: boolean;
  /** Absent on partner_requests: the partner form never collects it (always false in Airtable). */
  newsletter_consent?: boolean;
};

/**
 * Fields written to IRF - USERS REQUESTS (base IRF). Exact Airtable names: the table is the
 * owner's, the sync adapts to it. REFERENCE NAME / SURNAME = the person who filled the form.
 * Never written (team fields): Status, STATUS 2, REVIEW STATUS, INTERNAL NOTES, Notes,
 * PHONE NUMBER, Attachments and the AI summary fields.
 */
export const USER_REQUEST_FIELDS = [
  'SUPABASE ID',
  'Name',
  'REQUEST DATE',
  'REQUEST SOURCE',
  'Assignee',
  'TYPE OF REQUEST',
  'REFERENCE NAME',
  'REFERENCE SURNAME',
  'EMAIL',
  'ORGANIZATION CONCERNED',
  'WEBSITE',
  'UPDATE DETAILS',
  'PRIVACY ACKNOWLEDGMENT',
  'NEWSLETTER CONSENT',
] as const;
export const USER_REQUEST_OPERATIVE_FIELDS = ['REVIEW STATUS', 'Status', 'STATUS 2', 'INTERNAL NOTES'] as const;

/** Unique key across the three source tables, e.g. "database_update_requests:12". */
export const userRequestKey = (table: UserRequestTable, id: string | number) => `${table}:${id}`;

/**
 * REQUEST SOURCE: what the visitor receives. A map image (MAP_PNG / MAP_PDF) is a map download;
 * every data file (CSV / XLSX, from the database dialog or the map menu, MAP_CSV included) is a
 * database download, FULL or FILTERED according to the button that opened the sign-up (cta
 * dialog_all_* / *full_* → FULL, dialog_filtered_* / *filtered_* → FILTERED).
 */
export function userRequestSource(table: UserRequestTable, r: UserRequestRow): string {
  if (table === 'partner_requests') return 'BECOME A PARTNER';
  if (table === 'database_update_requests') return 'DATABASE UPDATE REQUEST';
  if (table === 'sharing_is_caring_registrations') return r.embed_kind === 'DATABASE' ? 'EMBED DATABASE' : 'EMBED MAP';
  if (r.request_type === 'MAP_PNG' || r.request_type === 'MAP_PDF') return 'MAP DOWNLOAD';
  if (!r.request_type && /map_(png|pdf)$/i.test(r.cta ?? '')) return 'MAP DOWNLOAD';
  // The sign-up is opened by the button the visitor chose: "…filtered…" or "…all…" / "…full…".
  const cta = (r.cta ?? '').toLowerCase();
  const filtered = /filtered/.test(cta) || (!/(^|_)(all|full)(_|$)/.test(cta) && r.download_scope === 'FILTERED');
  return filtered ? 'DATABASE DOWNLOAD - FILTERED' : 'DATABASE DOWNLOAD - FULL';
}

/** Assignee (the owner's select of the four request kinds): coarse form of REQUEST SOURCE. */
const ASSIGNEE: Record<string, string> = {
  'DATABASE DOWNLOAD - FULL': 'DATABASE DOWNLOAD',
  'DATABASE DOWNLOAD - FILTERED': 'DATABASE DOWNLOAD',
  'MAP DOWNLOAD': 'MAP DOWNLOAD',
  'EMBED MAP': 'EMBED CODE',
  'EMBED DATABASE': 'EMBED CODE',
  'DATABASE UPDATE REQUEST': 'DATABASE UPDATE REQUEST',
};

/** TYPE OF REQUEST (database update requests only): site value → Airtable option. */
export const REQUEST_TYPE: Record<'NEW' | 'CORRECTION' | 'OTHER', string> = { NEW: 'NEW PLAYER', CORRECTION: 'DATA CORRECTION', OTHER: 'OTHER' };

export function userRequestFields(
  table: Exclude<UserRequestTable, 'partner_requests'>,
  r: UserRequestRow,
): Record<(typeof USER_REQUEST_FIELDS)[number], string | boolean | null> {
  const update = table === 'database_update_requests';
  const source = userRequestSource(table, r);
  return {
    'SUPABASE ID': userRequestKey(table, r.id),
    Name: label(r.first_name, r.last_name, r.email),
    'REQUEST DATE': iso(r.created_at),
    'REQUEST SOURCE': source,
    Assignee: ASSIGNEE[source] ?? null,
    'TYPE OF REQUEST': update && r.change_type ? (REQUEST_TYPE[r.change_type] ?? null) : null,
    'REFERENCE NAME': text(r.first_name),
    'REFERENCE SURNAME': text(r.last_name),
    EMAIL: r.email,
    'ORGANIZATION CONCERNED': update ? text(r.organization_name) : null,
    WEBSITE: update ? text(r.website) : null,
    'UPDATE DETAILS': update ? text(r.details) : null,
    'PRIVACY ACKNOWLEDGMENT': !!r.privacy_consent,
    'NEWSLETTER CONSENT': !!r.newsletter_consent,
  };
}

/**
 * BECOME A PARTNER (partner_requests). Written: the fields below only. NEVER sent, so never
 * overwritten on a retry: Assignee (left to the team), REVIEW STATUS, Status, STATUS 2,
 * INTERNAL NOTES, Notes, Attachments and the AI fields. PHONE NUMBER only when the applicant gave
 * a phone. LANGUAGE = the real page language of the submission (IT / EN).
 */
export const PARTNER_REQUEST_FIELDS = [
  'SUPABASE ID',
  'Name',
  'REQUEST DATE',
  'TYPE OF REQUEST',
  'REQUEST SOURCE',
  'REFERENCE NAME',
  'REFERENCE SURNAME',
  'EMAIL',
  'PHONE NUMBER',
  'ORGANIZATION CONCERNED',
  'WEBSITE',
  'UPDATE DETAILS',
  'PRIVACY ACKNOWLEDGMENT',
  'NEWSLETTER CONSENT',
  'LANGUAGE',
] as const;
export const PARTNER_REQUEST_TYPE = 'BECOME A PARTNER';

export function partnerRequestFields(r: UserRequestRow): Partial<Record<(typeof PARTNER_REQUEST_FIELDS)[number], string | boolean | null>> {
  const role = text(r.role);
  const message = text(r.message);
  const phone = text(r.phone);
  return {
    'SUPABASE ID': userRequestKey('partner_requests', r.id),
    Name: label(r.first_name, r.last_name, r.email),
    'REQUEST DATE': iso(r.created_at),
    'TYPE OF REQUEST': PARTNER_REQUEST_TYPE,
    'REQUEST SOURCE': PARTNER_REQUEST_TYPE,
    'REFERENCE NAME': text(r.first_name),
    'REFERENCE SURNAME': text(r.last_name),
    EMAIL: r.email,
    ...(phone ? { 'PHONE NUMBER': phone } : {}),
    'ORGANIZATION CONCERNED': text(r.organization_name),
    WEBSITE: text(r.website),
    'UPDATE DETAILS': role && message ? [`${r.locale === 'en' ? 'Role' : 'Ruolo'}: ${role}`, '', message].join('\n') : message,
    'PRIVACY ACKNOWLEDGMENT': !!r.privacy_consent,
    'NEWSLETTER CONSENT': false,
    LANGUAGE: r.locale === 'en' ? 'EN' : 'IT',
  };
}

type UpsertResponse = { records?: { id: string; fields?: Record<string, unknown> }[] };

/** Idempotent upsert on SUPABASE ID. Returns the Airtable record id (verified in the response). */
export async function upsertBySupabaseId(cfg: AirtableConn, tableId: string, fields: Record<string, unknown>): Promise<string> {
  const data = await call<UpsertResponse>(cfg, 'PATCH', `/v0/${cfg.baseId}/${tableId}`, {
    performUpsert: { fieldsToMergeOn: ['SUPABASE ID'] },
    records: [{ fields }],
    typecast: false,
  });
  const rec = data.records?.[0];
  if (!rec?.id || (rec.fields && rec.fields['SUPABASE ID'] !== fields['SUPABASE ID'])) throw new AirtableError(200, 'upsert_not_verified');
  return rec.id;
}

/** Record id of a Supabase id in a table, or null. */
export async function findBySupabaseId(cfg: AirtableConn, tableId: string, supabaseId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(supabaseId)) return null;
  const formula = encodeURIComponent(`{SUPABASE ID}='${supabaseId}'`);
  const data = await call<{ records?: { id: string }[] }>(
    cfg,
    'GET',
    `/v0/${cfg.baseId}/${tableId}?filterByFormula=${formula}&maxRecords=2&fields%5B%5D=SUPABASE%20ID`,
  );
  return data.records?.[0]?.id ?? null;
}

export async function deleteRecord(cfg: AirtableConn, tableId: string, recordId: string): Promise<void> {
  if (!/^rec[A-Za-z0-9]{14}$/.test(recordId)) throw new AirtableError(0, 'invalid_record_id');
  try {
    await call(cfg, 'DELETE', `/v0/${cfg.baseId}/${tableId}?records%5B%5D=${recordId}`);
  } catch (err) {
    // Already gone: the goal (not in the table) is reached.
    if (err instanceof AirtableError && err.status === 404) return;
    throw err;
  }
}

// ---------------------------------------------------------------------------------------
// Schema check (requires schema.bases:read). Read-only: it never changes the schema —
// the Web API cannot change a field type anyway (Update field: name / description only).
// ---------------------------------------------------------------------------------------
/**
 * `type`: the expected type (or the accepted alternatives). `operative`: a field managed by
 * the team, never written by the sync — only its presence is checked.
 */
type Expected = { type: string | string[]; options?: string[]; primary?: boolean; operative?: boolean };
const DATE_TIME: Expected = { type: 'dateTime' };
const SELECT = (options: string[]): Expected => ({ type: 'singleSelect', options });
const TEXT: Expected = { type: 'singleLineText' };

/** The owner's tables in base IRF (2026-12-04), as the sync writes them. */
export const EXPECTED_SCHEMA: Record<'subscribers' | 'unsubscribers' | 'userRequests', Record<string, Expected>> = {
  userRequests: {
    Name: { type: 'singleLineText', primary: true },
    'SUPABASE ID': TEXT,
    'REQUEST DATE': DATE_TIME,
    'REQUEST SOURCE': SELECT([
      'DATABASE DOWNLOAD - FULL',
      'DATABASE DOWNLOAD - FILTERED',
      'MAP DOWNLOAD',
      'EMBED MAP',
      'EMBED DATABASE',
      'DATABASE UPDATE REQUEST',
      'BECOME A PARTNER',
    ]),
    Assignee: SELECT(['MAP DOWNLOAD', 'DATABASE DOWNLOAD', 'EMBED CODE', 'DATABASE UPDATE REQUEST']),
    'TYPE OF REQUEST': SELECT(['NEW PLAYER', 'DATA CORRECTION', 'OTHER', 'BECOME A PARTNER']),
    'PHONE NUMBER': { type: 'phoneNumber' },
    LANGUAGE: SELECT(['IT', 'EN']),
    'REFERENCE NAME': TEXT,
    'REFERENCE SURNAME': TEXT,
    EMAIL: { type: 'email' },
    'ORGANIZATION CONCERNED': TEXT,
    WEBSITE: { type: ['url', 'singleLineText'] },
    'UPDATE DETAILS': { type: 'multilineText' },
    'PRIVACY ACKNOWLEDGMENT': { type: 'checkbox' },
    'NEWSLETTER CONSENT': { type: 'checkbox' },
    'REVIEW STATUS': { type: 'singleSelect', operative: true },
    Status: { type: 'singleSelect', operative: true },
    'INTERNAL NOTES': { type: ['singleLineText', 'multilineText', 'richText'], operative: true },
  },
  subscribers: {
    Name: { type: 'singleLineText', primary: true },
    'SUPABASE ID': TEXT,
    EMAIL: { type: 'email' },
    'REGISTRATION DATE': DATE_TIME,
    SOURCE: TEXT,
    'SOURCE FORM': SELECT(['RAINFOREST RADAR']),
    LANGUAGE: SELECT(['IT', 'EN']),
    'NEWSLETTER CONSENT': { type: 'checkbox' },
    'CONSENT DATE': DATE_TIME,
    'CONSENT VERSION': TEXT,
    'PRIVACY VERSION': TEXT,
    'DOUBLE OPT-IN': { type: 'checkbox' },
    'DOUBLE OPT-IN CONFIRMATION DATE': DATE_TIME,
    'BREVO CONTACT ID': TEXT,
    'LAST BREVO SYNC': DATE_TIME,
  },
  unsubscribers: {
    Name: { type: 'singleLineText', primary: true },
    'SUPABASE ID': TEXT,
    EMAIL: { type: 'email' },
    'REGISTRATION DATE': DATE_TIME,
    'SOURCE FORM': TEXT,
    LANGUAGE: SELECT(['IT', 'EN']),
    'ORIGINAL CONSENT DATE': DATE_TIME,
    'CONSENT VERSION': TEXT,
    'PRIVACY VERSION': TEXT,
    'UNSUBSCRIBE DATE': DATE_TIME,
    'UNSUBSCRIBE CHANNEL': SELECT(['INTERNAL EMAIL LINK']),
    'STATUS 2': SELECT(['UNSUBSCRIBED']),
    'BREVO CONTACT ID': TEXT,
    'LAST BREVO SYNC': TEXT,
  },
};

type MetaField = {
  id: string;
  name: string;
  type: string;
  options?: { choices?: { name: string }[]; dateFormat?: { name?: string }; timeFormat?: { name?: string }; timeZone?: string };
};
type MetaTable = { id: string; name: string; primaryFieldId: string; fields: MetaField[] };

export type SchemaRow = { table: string; field: string; fieldId: string | null; current: string; expected: string; action: string };

/** The exact table names in the sync base (they are never renamed). */
export const TABLE_NAMES = {
  userRequests: 'IRF - USERS REQUESTS',
  subscribers: 'NEWSLETTER IRF SUBSCRIBED USERS',
  unsubscribers: 'NEWSLETTER IRF UNSUBSCRIBED USERS',
} as const;

export async function listTables(cfg: AirtableConn): Promise<MetaTable[]> {
  return (await call<{ tables: MetaTable[] }>(cfg, 'GET', `/v0/meta/bases/${cfg.baseId}/tables`)).tables;
}

/** `cfg` table ids may be unknown: then the tables are found by their exact name. */
export async function checkSchema(
  cfg: AirtableConn & Partial<Pick<AirtableSyncConfig, 'subscribersTableId' | 'unsubscribersTableId' | 'userRequestsTableId'>>,
): Promise<{ tables: { id: string; name: string }[]; rows: SchemaRow[] }> {
  const tables = await listTables(cfg);
  const rows: SchemaRow[] = [];
  const byIdOrName = (id: string | null | undefined, name: string) => tables.find((x) => (id && x.id === id) || (!id && x.name === name));
  for (const [kind, tableId] of [
    ['userRequests', cfg.userRequestsTableId],
    ['subscribers', cfg.subscribersTableId],
    ['unsubscribers', cfg.unsubscribersTableId],
  ] as const) {
    const t = byIdOrName(tableId, TABLE_NAMES[kind]);
    if (!t) {
      rows.push({
        table: tableId || TABLE_NAMES[kind],
        field: '—',
        fieldId: null,
        current: 'table not found',
        expected: 'table',
        action: 'check the table id / exact name',
      });
      continue;
    }
    const expected = EXPECTED_SCHEMA[kind];
    for (const [name, exp] of Object.entries(expected)) {
      const f = t.fields.find((x) => x.name === name);
      const types = Array.isArray(exp.type) ? exp.type : [exp.type];
      const expText = `${types.join(' | ')}${exp.options ? ` [${exp.options.join(', ')}]` : ''}${exp.primary ? ' (primary)' : ''}${types[0] === 'dateTime' ? ' D/M/YYYY 24h Europe/Rome' : ''}${exp.operative ? ' (operative: not written)' : ''}`;
      if (!f) {
        rows.push({
          table: t.name,
          field: name,
          fieldId: null,
          current: 'missing',
          expected: expText,
          action: 'create the field by hand (exact name) — not done automatically',
        });
        continue;
      }
      const issues: string[] = [];
      if (!types.includes(f.type)) issues.push(`change type ${f.type} → ${types[0]}`);
      if (exp.primary && t.primaryFieldId !== f.id) issues.push('must be the primary field');
      if (exp.options && types.includes(f.type)) {
        const have = (f.options?.choices ?? []).map((c) => c.name);
        const missing = exp.options.filter((o) => !have.includes(o));
        if (missing.length) issues.push(`add options: ${missing.join(', ')}`);
      }
      if (types[0] === 'dateTime' && f.type === 'dateTime') {
        if (f.options?.dateFormat?.name !== 'european') issues.push('date format: European (D/M/YYYY)');
        if (f.options?.timeFormat?.name !== '24hour') issues.push('time format: 24 hour');
        if (f.options?.timeZone && f.options.timeZone !== 'Europe/Rome') issues.push(`time zone ${f.options.timeZone} → Europe/Rome`);
      }
      rows.push({
        table: t.name,
        field: name,
        fieldId: f.id,
        current: f.type,
        expected: expText,
        action: issues.length ? issues.join('; ') : 'OK',
      });
    }
    for (const f of t.fields)
      if (!(f.name in expected))
        rows.push({
          table: t.name,
          field: f.name,
          fieldId: f.id,
          current: f.type,
          expected: '—',
          action: 'extra field: not written by the sync (left untouched)',
        });
  }
  return { tables: tables.map((t) => ({ id: t.id, name: t.name })), rows };
}
