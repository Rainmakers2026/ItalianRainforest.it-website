import { clientKey, rateLimited } from '@/lib/leads';
import { unsubscribeFromWebsite } from '@/lib/newsletter/service';

/**
 * Explicit unsubscription from the unsubscribe page (plain HTML form, works without JS).
 * Only a POST changes anything: link scanners that open the page (GET) never unsubscribe.
 * The signed token identifies the subscriber; back to the page, which reads the state itself.
 */
export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  const locale = fd?.get('l') === 'en' ? 'en' : 'it';
  const token = String(fd?.get('t') ?? '').slice(0, 400);
  const back = (error = false) => {
    const q = new URLSearchParams({ t: token });
    if (error) q.set('e', '1');
    return new Response(null, {
      status: 303,
      headers: { location: `/${locale}/newsletter/unsubscribe?${q}`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
    });
  };
  if (rateLimited(`newsletter-unsubscribe:${clientKey(req)}`, 20)) return back(true);
  try {
    await unsubscribeFromWebsite(token);
    return back();
  } catch (err) {
    console.error('[newsletter:unsubscribe]', (err as Error).message);
    return back(true);
  }
}
