import { clientKey, rateLimited } from '@/lib/leads';
import { confirm } from '@/lib/newsletter/service';

/**
 * Landing of the double opt-in: Brevo redirects the recipient here (redirectionUrl) after
 * the click on the confirmation email. The signed token identifies the subscriber and the
 * opt-in cycle; the subscription becomes SUBSCRIBED only when Brevo also reports the contact
 * as an active member of the RAINFOREST RADAR list. Then on to the confirmation page, which
 * reads the verified state from Supabase itself (the outcome is never passed in the URL).
 * The page calls this route again (r = attempt) while the verification is still pending:
 * confirm() is idempotent (one DOI_CLICKED per cycle, one SUBSCRIBED transition, one welcome).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const locale = url.searchParams.get('l') === 'en' ? 'en' : 'it';
  const token = url.searchParams.get('t') ?? '';
  const attempt = Math.min(Math.max(Number.parseInt(url.searchParams.get('r') ?? '0', 10) || 0, 0), 20);
  const page = new URLSearchParams({ t: token });
  if (attempt) page.set('r', String(attempt));
  const go = () =>
    new Response(null, {
      status: 303,
      headers: { location: `/${locale}/newsletter/confirmed?${page}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
    });
  if (rateLimited(`newsletter-confirm:${clientKey(req)}`, 30)) return go();
  try {
    await confirm(token);
  } catch (err) {
    console.error('[newsletter:confirm]', (err as Error).message);
  }
  return go();
}
