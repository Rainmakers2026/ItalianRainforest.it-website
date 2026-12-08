import { clientKey, isSameOrigin, json, looksAutomated, PartnerRequestSchema, rateLimited } from '@/lib/leads';
import { notifyPartnerRequestByRequestId } from '@/lib/supabase/partner-notifications';
import { recordPartnerRequest, storeOrFail } from '@/lib/supabase/store';
import { syncPartnerRequestAfterSubmission } from '@/lib/supabase/user-requests-sync';

/**
 * "Diventa partner / Become a partner" (IT and EN: same endpoint, table and integrations).
 *
 *   1. same-site JSON only, rate limit, strict validation (unknown fields refused: the request
 *      type cannot be chosen by the client), honeypot + time-to-submit (fake success, nothing stored)
 *   2. Supabase partner_requests FIRST (idempotent on request_id): no success without the record,
 *      503 when it cannot be stored
 *   3. then, best effort and independent: Airtable IRF - USERS REQUESTS (BECOME A PARTNER) and the
 *      tracked internal notification — a failure never loses the request; the existing
 *      reconciliation retries both. On the Preview (shared Supabase) whatever may not leave at
 *      submission is SKIPPED for good, so no environment ever picks a Preview submission up later
 * No newsletter, no Brevo list, no welcome email, never the RAINMAKERS OS master.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  if (rateLimited(`partner:${clientKey(req)}`)) return json({ error: 'rate' }, 429);

  const parsed = PartnerRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid', fields: parsed.error.issues.map((i) => i.path.join('.')) }, 400);
  const data = parsed.data;
  if (looksAutomated(data)) return json({ ok: true });

  let isNew = false;
  const failed = await storeOrFail('partner', async () => {
    isNew = await recordPartnerRequest(data);
  });
  if (failed) return failed;
  // A retry / double submission of the same request (same request id): already handled.
  if (!isNew) return json({ ok: true });
  await Promise.all([syncPartnerRequestAfterSubmission(data.requestId), notifyPartnerRequestByRequestId(data.requestId)]);
  return json({ ok: true });
}
