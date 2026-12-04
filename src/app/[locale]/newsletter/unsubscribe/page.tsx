import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Footer } from '@/components/Footer';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { Radar } from '@/components/sections/Newsletter';
import { Icon } from '@/components/ui/Icon';
import { isLocale } from '@/lib/i18n/config';
import { fmt, getDictionary } from '@/lib/i18n';
import { unsubscribeState, type UnsubscribeState } from '@/lib/newsletter/service';
import { SITE } from '@/lib/site';

export async function generateMetadata({ params }: PageProps<'/[locale]/newsletter/unsubscribe'>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return {
    title: getDictionary(locale).newsletterUnsubscribe.metaTitle,
    // Personal page (signed link): never indexed, never sent as a referrer.
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/**
 * RAINFOREST RADAR unsubscribe page (link of the welcome email). Opening it changes nothing:
 * the visitor confirms with a button (POST /api/newsletter/unsubscribe). The state is read
 * from Supabase with the signed token.
 */
export default async function NewsletterUnsubscribePage({ params, searchParams }: PageProps<'/[locale]/newsletter/unsubscribe'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const q = await searchParams;
  const token = one(q.t).slice(0, 400);
  const failed = one(q.e) === '1';
  const t = getDictionary(locale);
  const c = t.newsletterUnsubscribe;

  let state: UnsubscribeState = 'invalid';
  let unavailable = false;
  if (token) {
    try {
      state = await unsubscribeState(token);
    } catch (err) {
      console.error('[newsletter:unsubscribe-page]', (err as Error).message);
      unavailable = true; // database not reachable: never claim a result
    }
  }
  const showForm = state === 'subscribed' || unavailable;

  return (
    <>
      <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 rounded-lg bg-navy px-4 py-2 font-bold text-white">
        {t.a11y.skip}
      </a>
      <header className="on-dark sticky top-0 z-40 h-[var(--header-h)] border-b border-white/10 bg-base/95 text-white backdrop-blur-md supports-[backdrop-filter]:bg-base/90">
        <div className="container-irf flex h-full items-center justify-between gap-4">
          <a href={`/${locale}`} className="shrink-0 rounded-lg" aria-label="Italian Rainforest — home">
            <Logo size={46} tone="white" />
          </a>
          <LanguageSwitch locale={locale} basePath="/newsletter/unsubscribe" />
        </div>
      </header>
      <main id="main">
        <section
          aria-labelledby="unsub-title"
          data-state={unavailable ? 'unavailable' : state}
          className="on-dark section section-dark relative isolate flex min-h-[calc(100svh-var(--header-h))] items-center overflow-hidden"
        >
          <Radar />
          <div className="container-irf relative max-w-3xl text-center">
            <span
              aria-hidden="true"
              className="mx-auto flex size-16 items-center justify-center rounded-full bg-white/10 text-sky ring-1 ring-white/25"
            >
              <Icon name={state === 'unsubscribed' ? 'check' : showForm ? 'mail' : 'info'} size={30} />
            </span>
            <p className="eyebrow mt-6">{c.eyebrow}</p>
            {showForm ? (
              <>
                <h1 id="unsub-title" className="h2 mt-4 text-white">
                  {c.confirm.title}
                </h1>
                <p className="lead mx-auto mt-6 max-w-2xl text-white/90">{c.confirm.text}</p>
                {(failed || unavailable) && (
                  <p role="alert" className="mx-auto mt-5 max-w-2xl rounded-xl bg-white/10 px-4 py-3 text-white ring-1 ring-white/20">
                    {fmt(c.error, { email: SITE.email })}
                  </p>
                )}
                <form method="post" action="/api/newsletter/unsubscribe" className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  <input type="hidden" name="t" value={token} />
                  <input type="hidden" name="l" value={locale} />
                  <button type="submit" className="btn btn-light sm:px-5">
                    {c.confirm.button}
                  </button>
                  <a href={`/${locale}`} className="btn btn-ghost-dark sm:px-5">
                    {c.home}
                  </a>
                </form>
              </>
            ) : state === 'unsubscribed' ? (
              <>
                <h1 id="unsub-title" className="h2 mt-4 text-white">
                  {c.done.title}
                </h1>
                <p role="status" className="lead mx-auto mt-6 max-w-2xl text-white/90">
                  {c.done.text}
                </p>
                <div className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  <a href={`/${locale}`} className="btn btn-light sm:px-5">
                    {c.home}
                    <Icon name="arrowRight" size={18} />
                  </a>
                </div>
              </>
            ) : (
              <>
                <h1 id="unsub-title" className="h2 mt-4 text-white">
                  {c.invalid.title}
                </h1>
                <p className="lead mx-auto mt-6 max-w-2xl text-white/90">{fmt(c.invalid.text, { email: SITE.email })}</p>
                <div className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  <a href={`/${locale}`} className="btn btn-light sm:px-5">
                    {c.home}
                  </a>
                </div>
              </>
            )}
          </div>
        </section>
      </main>
      <Footer locale={locale} t={t.footer} />
    </>
  );
}
