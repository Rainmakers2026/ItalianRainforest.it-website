import 'server-only';

/**
 * RAINFOREST RADAR configuration (server env only — never NEXT_PUBLIC_). Every integration
 * is OFF until its variables are set: nothing is simulated, no default ids are invented.
 * See .env.example and docs/newsletter.md.
 */

const env = (k: string) => process.env[k]?.trim() ?? '';
const posInt = (k: string) => {
  const n = Number(env(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * API base URL. Production hosts are fixed; an override is accepted only towards a local
 * mock (tests / e2e), never towards another remote host.
 */
function apiBase(overrideKey: string, fixed: string): string {
  const o = env(overrideKey);
  if (!o) return fixed;
  const u = new URL(o);
  if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') throw new Error(`${overrideKey} may only point to a local mock`);
  return o.replace(/\/$/, '');
}

export type BrevoConfig = {
  apiKey: string;
  baseUrl: string;
  listId: number;
  doiTemplateId: number;
  welcomeTemplateId: { it: number | null; en: number | null };
  webhookSecret: string | null;
  /** Contact attributes that exist in the Brevo account (BREVO_CONTACT_ATTRIBUTES). */
  attributes: string[];
};

export function brevoConfig(): BrevoConfig | null {
  const apiKey = env('BREVO_API_KEY');
  const listId = posInt('BREVO_LIST_ID');
  const doiTemplateId = posInt('BREVO_DOI_TEMPLATE_ID');
  if (!apiKey || !listId || !doiTemplateId) return null;
  return {
    apiKey,
    baseUrl: apiBase('BREVO_API_BASE', 'https://api.brevo.com'),
    listId,
    doiTemplateId,
    // One bilingual "WELCOME EMAIL - RAINFOREST RADAR" (BREVO_RADAR_WELCOME_TEMPLATE_ID), or legacy IT / EN templates.
    welcomeTemplateId: {
      it: posInt('BREVO_WELCOME_TEMPLATE_ID_IT') ?? posInt('BREVO_RADAR_WELCOME_TEMPLATE_ID'),
      en: posInt('BREVO_WELCOME_TEMPLATE_ID_EN') ?? posInt('BREVO_RADAR_WELCOME_TEMPLATE_ID'),
    },
    webhookSecret: env('BREVO_WEBHOOK_SECRET').length >= 24 ? env('BREVO_WEBHOOK_SECRET') : null,
    // IRF_UNSUBSCRIBE_URL (text attribute created in Brevo on 2026-12-04) carries the list-only
    // unsubscribe link used by the RADAR campaigns; it is always written at the double opt-in.
    attributes: [...(env('BREVO_CONTACT_ATTRIBUTES') || 'FIRSTNAME,LASTNAME').split(','), 'IRF_UNSUBSCRIBE_URL']
      .map((s) => s.trim().toUpperCase())
      .filter((a) => /^[A-Z][A-Z0-9_]{0,49}$/.test(a)),
  };
}

/**
 * Brevo "LISTA SIGNUP CONTACTS ITALIAN RAINFOREST": the people who signed up on the site
 * (download, embed) or sent an update request. Operational list, NOT the newsletter:
 * never the RAINFOREST RADAR list, never a consent to marketing.
 */
export type BrevoSignupConfig = { apiKey: string; baseUrl: string; listId: number; attributes: string[]; welcomeTemplateId: number | null };

export function brevoSignupConfig(): BrevoSignupConfig | null {
  const apiKey = env('BREVO_API_KEY');
  const listId = posInt('BREVO_SIGNUP_LIST_ID');
  if (!apiKey || !listId) return null;
  if (listId === posInt('BREVO_LIST_ID')) throw new Error('BREVO_SIGNUP_LIST_ID must not be the RAINFOREST RADAR list');
  return {
    apiKey,
    baseUrl: apiBase('BREVO_API_BASE', 'https://api.brevo.com'),
    listId,
    // "WELCOME EMAIL - SIGNUP ITALIAN RAINFOREST" (one bilingual template).
    welcomeTemplateId: posInt('BREVO_SIGNUP_TEMPLATE_ID'),
    attributes: (env('BREVO_CONTACT_ATTRIBUTES') || 'FIRSTNAME,LASTNAME')
      .split(',')
      .map((a) => a.trim().toUpperCase())
      .filter((a) => /^[A-Z][A-Z0-9_]{0,49}$/.test(a)),
  };
}

export type AirtableSyncConfig = {
  pat: string;
  baseUrl: string;
  baseId: string;
  subscribersTableId: string;
  unsubscribersTableId: string;
  userRequestsTableId: string | null;
};

const BASE_ID = /^app[A-Za-z0-9]{14}$/;
const TABLE_ID = /^tbl[A-Za-z0-9]{14}$/;

/** Airtable API origin for the sync base (fixed host; a local mock only in tests). */
export const airtableApiBase = () => apiBase('AIRTABLE_API_BASE', 'https://api.airtable.com');

/**
 * CRM sync base, by id: base IRF, which also holds the Rainmakers OS master (owner decision
 * 2026-12-04). Its own write token (never the read-only data token) and an explicit table
 * allowlist: a CRM table id may never be the master table (AIRTABLE_TABLE), and the three CRM
 * tables must be distinct. Writes are further limited in the client (assertWritableTable).
 */
function assertCrmTables(pat: string, ids: string[]) {
  if (pat === process.env.AIRTABLE_TOKEN) throw new Error('AIRTABLE_SYNC_PAT must not be the read-only data token');
  const master = process.env.AIRTABLE_TABLE?.trim();
  if (master && ids.includes(master)) throw new Error('A CRM table id must never be the Rainmakers OS master table');
  if (new Set(ids).size !== ids.length) throw new Error('The CRM table ids must be distinct');
}
export function airtableSyncConfig(): AirtableSyncConfig | null {
  const pat = env('AIRTABLE_SYNC_PAT');
  const baseId = env('AIRTABLE_SYNC_BASE_ID');
  const subscribersTableId = env('AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID');
  const unsubscribersTableId = env('AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID');
  if (!pat || !baseId || !subscribersTableId || !unsubscribersTableId) return null;
  if (!BASE_ID.test(baseId) || !TABLE_ID.test(subscribersTableId) || !TABLE_ID.test(unsubscribersTableId))
    throw new Error('Airtable sync ids are not valid ids (app… / tbl…)');
  const userRequests = env('AIRTABLE_USER_REQUESTS_TABLE_ID');
  assertCrmTables(pat, [subscribersTableId, unsubscribersTableId, ...(TABLE_ID.test(userRequests) ? [userRequests] : [])]);
  return {
    pat,
    baseUrl: airtableApiBase(),
    baseId,
    subscribersTableId,
    unsubscribersTableId,
    userRequestsTableId: TABLE_ID.test(userRequests) ? userRequests : null,
  };
}

export type AirtableUserRequestsConfig = { pat: string; baseUrl: string; baseId: string; tableId: string };

/**
 * IRF - USERS REQUESTS on the same sync base (AIRTABLE_SYNC_*), independent of the
 * newsletter tables. Never the master table, never the read-only data token.
 */
export function airtableUserRequestsConfig(): AirtableUserRequestsConfig | null {
  const pat = env('AIRTABLE_SYNC_PAT');
  const baseId = env('AIRTABLE_SYNC_BASE_ID');
  const tableId = env('AIRTABLE_USER_REQUESTS_TABLE_ID');
  if (!pat || !baseId || !tableId) return null;
  if (!BASE_ID.test(baseId) || !TABLE_ID.test(tableId)) throw new Error('Airtable sync ids are not valid ids (app… / tbl…)');
  assertCrmTables(pat, [tableId]);
  return { pat, baseUrl: airtableApiBase(), baseId, tableId };
}

/** HMAC secret of the confirmation links (≥ 32 characters). */
export function tokenSecret(): string | null {
  const s = env('NEWSLETTER_TOKEN_SECRET');
  return s.length >= 32 ? s : null;
}

/** Secret of the reconciliation endpoint (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). */
export function cronSecret(): string | null {
  const s = env('NEWSLETTER_CRON_SECRET') || env('CRON_SECRET');
  return s.length >= 24 ? s : null;
}

/**
 * Public origin used in the confirmation link sent by Brevo. Never derived from the request
 * Host header. Preview: the branch URL exposed by Vercel.
 */
export function publicOrigin(): string {
  const explicit = env('NEWSLETTER_PUBLIC_URL');
  if (explicit) return explicit.replace(/\/$/, '');
  if (env('VERCEL_ENV') === 'preview' && env('VERCEL_BRANCH_URL')) return `https://${env('VERCEL_BRANCH_URL')}`;
  return (env('NEXT_PUBLIC_SITE_URL') || 'http://localhost:3000').replace(/\/$/, '');
}

export function newsletterConsentVersion(): string | null {
  return env('NEWSLETTER_CONSENT_VERSION') || env('PRIVACY_POLICY_VERSION') || null;
}
export function privacyNoticeVersion(): string | null {
  return env('PRIVACY_POLICY_VERSION') || null;
}
