import { clientKey, deliverLead, isSameOrigin, json, looksAutomated, rateLimited, SignupSchema, sinkConfigured } from '@/lib/leads';
import { notifyInternal } from '@/lib/notifications/internal';
import { radarNotification, signupNotification } from '@/lib/notifications/triggers';
import { recordNewsletter, recordSignup, storeOptional, storeOrFail } from '@/lib/supabase/store';
import { syncSignupContactByRequestId } from '@/lib/supabase/signup-contacts-sync';
import { syncUserRequestByRequestId } from '@/lib/supabase/user-requests-sync';

/**
 * One-time sign-up before the first download or embed code (`entry: "registration"`), and
 * the later gated actions with no server request of their own (`entry: "event"`: map PNG,
 * embed code copy). Stored in Supabase — embed → sharing_is_caring_registrations,
 * downloads → download_registrations — before answering: no success if the write failed.
 */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const body: unknown = await req.json().catch(() => null);
  const event = (body as { entry?: unknown } | null)?.entry === 'event';
  // Events are frequent (each copy / PNG) and come from an already signed-up visitor.
  if (rateLimited(`${event ? 'event' : 'signup'}:${clientKey(req)}`, event ? 30 : 5)) return json({ error: 'rate' }, 429);

  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'invalid', fields: parsed.error.issues.map((i) => i.path.join('.')) }, 400);
  const data = parsed.data;
  // Pretend success to bots, store nothing.
  if (looksAutomated(data, data.entry === 'event' ? 'action' : 'form')) return json({ ok: true });

  let isNew = false;
  const failed = await storeOrFail('signup', async () => {
    isNew = await recordSignup(data);
  });
  if (failed) return failed;

  // A retry / double submission of the same sign-up (same request id) is not a new registration.
  if (data.entry === 'registration' && isNew) {
    // After the record is safe in Supabase, best effort and independent of each other:
    // IRF - USERS REQUESTS (Airtable) and the SIGNUP list (Brevo). Neither ever throws.
    const table = data.reason === 'embed' ? 'sharing_is_caring_registrations' : 'download_registrations';
    await Promise.all([syncUserRequestByRequestId(table, data.requestId), syncSignupContactByRequestId(table, data.requestId)]);
    let newsletterRequest = false;
    if (data.marketing) {
      newsletterRequest =
        (await storeOptional('signup:newsletter', () =>
          recordNewsletter({
            email: data.email,
            firstName: data.firstName,
            lastName: data.lastName,
            locale: data.locale,
            sourceForm: data.reason === 'embed' ? 'EMBED_REQUEST' : 'DOWNLOAD_REGISTRATION',
            requestId: data.requestId,
            origin: data.origin,
            utm: data.utm,
          }),
        )) === true;
    }
    // Internal notifications (SMTP → INTERNAL_NOTIFICATION_EMAIL): awaited, never blocking.
    await notifyInternal(signupNotification(data, data.marketing));
    if (newsletterRequest)
      await notifyInternal(radarNotification(data, data.reason === 'embed' ? 'Sharing is Caring' : 'Registrazione download'));
    // Optional extra destination (webhook): best effort, after the record is safe.
    if (sinkConfigured())
      await deliverLead({ kind: 'signup', ...data }).catch((err) => console.error('[signup] extra sink', (err as Error).message));
  }
  return json({ ok: true });
}
