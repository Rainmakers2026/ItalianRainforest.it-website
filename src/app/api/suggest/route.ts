import { clientKey, deliverLead, isSameOrigin, json, looksAutomated, rateLimited, sinkConfigured, SuggestionSchema } from '@/lib/leads';
import { notifyInternal } from '@/lib/notifications/internal';
import { radarNotification, updateNotification } from '@/lib/notifications/triggers';
import { recordNewsletter, recordSuggestion, storeOptional, storeOrFail } from '@/lib/supabase/store';
import { syncSignupContactByRequestId } from '@/lib/supabase/signup-contacts-sync';
import { syncUserRequestByRequestId } from '@/lib/supabase/user-requests-sync';

/**
 * "Segnala un aggiornamento / Suggest an update" → Supabase database_update_requests
 * (moderation queue, review_status PENDING). Never written to Airtable. No success if the
 * record could not be saved.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  if (rateLimited(`suggest:${clientKey(req)}`)) return json({ error: 'rate' }, 429);

  const parsed = SuggestionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid', fields: parsed.error.issues.map((i) => i.path.join('.')) }, 400);
  const data = parsed.data;
  if (looksAutomated(data)) return json({ ok: true });

  let isNew = false;
  const failed = await storeOrFail('suggest', async () => {
    isNew = await recordSuggestion(data);
  });
  if (failed) return failed;
  // A retry / double submission of the same request (same request id): already handled.
  if (!isNew) return json({ ok: true });
  // IRF - USERS REQUESTS (Airtable) and the SIGNUP list (Brevo): best effort, independent.
  await Promise.all([
    syncUserRequestByRequestId('database_update_requests', data.requestId),
    syncSignupContactByRequestId('database_update_requests', data.requestId),
  ]);

  let newsletterRequest = false;
  if (data.marketing) {
    newsletterRequest =
      (await storeOptional('suggest:newsletter', () =>
        recordNewsletter({
          email: data.email,
          locale: data.locale,
          sourceForm: 'DATABASE_UPDATE_REQUEST',
          requestId: data.requestId,
          origin: data.origin,
          utm: data.utm,
        }),
      )) === true;
  }
  // Internal notifications (SMTP → INTERNAL_NOTIFICATION_EMAIL): one per new request, awaited.
  await notifyInternal(updateNotification(data));
  if (newsletterRequest) await notifyInternal(radarNotification(data, 'Aggiorna il database'));
  if (sinkConfigured())
    await deliverLead({ kind: 'suggestion', ...data }).catch((err) => console.error('[suggest] extra sink', (err as Error).message));
  return json({ ok: true });
}
