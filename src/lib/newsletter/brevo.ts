import 'server-only';
import { assertOutboundOpen } from '../integrations/guard';
import { brevoListAllowed, sharedContactAttributesAllowed } from '../integrations/targets';
import type { BrevoConfig } from './config';

/**
 * Brevo REST client (API v3), only the documented endpoints used by RAINFOREST RADAR:
 *   POST /v3/contacts/doubleOptinConfirmation  — start the double opt-in (201)
 *   GET  /v3/contacts/{email}?identifierType=email_id — contact state (listIds, blacklist)
 *   POST /v3/smtp/email                        — the welcome email (saved template, 201)
 *   POST /v3/contacts (updateEnabled)          — SIGNUP list: create or update a contact
 *   POST /v3/contacts/lists/{id}/contacts/remove — website unsubscription: RADAR list only
 * It never touches other lists (e.g. GOCCE): includeListIds is the RADAR list only.
 * Errors carry the HTTP status and Brevo's error code only — never a value.
 */

export class BrevoError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`Brevo request failed (${status}${code ? ` ${code}` : ''})`);
    this.status = status;
    this.code = code;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Conn = Pick<BrevoConfig, 'apiKey' | 'baseUrl'>;

/**
 * Backstop of src/lib/integrations/targets.ts, checked before any request that writes a list membership:
 * never GOCCE (6), and outside Production never the production lists. The gate normally stops the flow
 * earlier (row kept PENDING); reaching this throw means a caller skipped the gate.
 */
function assertListAllowed(cfg: Conn, listId: number) {
  if (!brevoListAllowed(listId, cfg.baseUrl)) throw new BrevoError(0, 'forbidden_list');
}
/** Shared (global) contact attributes: written by Production only (targets.ts). */
const contactAttributes = (cfg: Conn, a: Record<string, string>) => (sharedContactAttributesAllowed(cfg.baseUrl) ? a : {});

async function call<T>(cfg: Conn, method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  // Kill switch backstop: INTEGRATIONS_DISABLED=all → no Brevo request at all (reads included).
  assertOutboundOpen('brevo');
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}${path}`, {
        method,
        headers: { 'api-key': cfg.apiKey, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // No answer: for a POST Brevo may have processed it (e.g. the email was sent and the
      // response was lost) — never resend blindly. GETs are safe to retry.
      if (method === 'GET' && attempt < 2) {
        await wait(400 * 2 ** attempt);
        continue;
      }
      throw new BrevoError(0, 'no_response');
    }
    // 429 = refused, safe to retry for any method; 5xx only for GETs (a POST may have
    // been processed). The reconciliation job handles the rest.
    if ((res.status === 429 || (method === 'GET' && res.status >= 500)) && attempt < 2) {
      const after = Number(res.headers.get('retry-after'));
      await wait(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 3000) : 400 * 2 ** attempt);
      continue;
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok && res.status !== 404)
      throw new BrevoError(res.status, String((data as { code?: string } | null)?.code ?? '').slice(0, 40));
    return { status: res.status, data: data as T };
  }
}

export type BrevoContact = { id: number; emailBlacklisted: boolean; listIds: number[]; listUnsubscribed: number[] };

/** Starts the double opt-in: Brevo sends the confirmation email (DOI template). */
export async function requestDoubleOptIn(
  cfg: BrevoConfig,
  p: { email: string; attributes: Record<string, string>; redirectionUrl: string },
): Promise<void> {
  assertListAllowed(cfg, cfg.listId);
  await call(cfg, 'POST', '/v3/contacts/doubleOptinConfirmation', {
    email: p.email,
    attributes: Object.fromEntries(
      Object.entries(contactAttributes(cfg, p.attributes)).filter(([k, v]) => cfg.attributes.includes(k) && v !== ''),
    ),
    includeListIds: [cfg.listId],
    templateId: cfg.doiTemplateId,
    redirectionUrl: p.redirectionUrl,
  });
}

export async function getContact(cfg: Conn, email: string): Promise<BrevoContact | null> {
  const { status, data } = await call<Partial<BrevoContact>>(
    cfg,
    'GET',
    `/v3/contacts/${encodeURIComponent(email)}?identifierType=email_id`,
  );
  if (status === 404 || !data || typeof data.id !== 'number') return null;
  return {
    id: data.id,
    emailBlacklisted: !!data.emailBlacklisted,
    listIds: data.listIds ?? [],
    listUnsubscribed: data.listUnsubscribed ?? [],
  };
}

/** The contact is an active member of the RADAR list (confirmed, not unsubscribed, not blocklisted). */
export const isActiveMember = (cfg: BrevoConfig, c: BrevoContact | null) =>
  !!c && c.listIds.includes(cfg.listId) && !c.emailBlacklisted && !c.listUnsubscribed.includes(cfg.listId);

/**
 * Website unsubscription: removes the contact from ONE list (the RADAR list). Never the
 * blocklist, never another list. A contact already out of the list is a success.
 */
export async function removeFromList(cfg: Conn, email: string, listId: number): Promise<void> {
  assertListAllowed(cfg, listId);
  try {
    await call(cfg, 'POST', `/v3/contacts/lists/${listId}/contacts/remove`, { emails: [email] });
  } catch (err) {
    // Brevo answers 400 when the contact is not (or no longer) in the list: check, don't guess.
    if (!(err instanceof BrevoError && err.status === 400)) throw err;
    const c = await getContact(cfg, email);
    if (c && c.listIds.includes(listId)) throw err;
  }
}

/** Sends a saved template (welcome email). Returns Brevo's messageId. */
export async function sendTemplate(
  cfg: Conn,
  p: { templateId: number; email: string; name: string; params: Record<string, string>; tag?: string },
): Promise<string> {
  const { data } = await call<{ messageId?: string; messageIds?: string[] }>(cfg, 'POST', '/v3/smtp/email', {
    templateId: p.templateId,
    to: [{ email: p.email, ...(p.name ? { name: p.name } : {}) }],
    params: p.params,
    tags: [p.tag ?? 'rainforest-radar-welcome'],
  });
  return String(data?.messageId ?? data?.messageIds?.[0] ?? '').slice(0, 200);
}

/**
 * SIGNUP list: creates the contact or updates it (updateEnabled), adding ONLY this list —
 * other list memberships, blocklist and unsubscriptions are left untouched (never sent).
 * Only the given attributes that exist in the account are written; empty values are not
 * sent, so a known name is never blanked. Returns the Brevo contact id.
 */
export async function upsertContactInList(
  cfg: Conn & { attributes: string[] },
  p: { email: string; listId: number; attributes: Record<string, string> },
): Promise<number> {
  assertListAllowed(cfg, p.listId);
  const attributes = Object.fromEntries(
    Object.entries(contactAttributes(cfg, p.attributes)).filter(([k, v]) => cfg.attributes.includes(k) && v.trim() !== ''),
  );
  const { data } = await call<{ id?: number }>(cfg, 'POST', '/v3/contacts', {
    email: p.email,
    attributes,
    listIds: [p.listId],
    updateEnabled: true,
  });
  if (typeof data?.id === 'number') return data.id; // 201 created
  const c = await getContact(cfg, p.email); // 204 updated: read the id
  if (!c) throw new BrevoError(404, 'contact_not_found');
  return c.id;
}
