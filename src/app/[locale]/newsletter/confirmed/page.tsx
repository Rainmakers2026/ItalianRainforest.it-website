import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Footer } from '@/components/Footer';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { Radar } from '@/components/sections/Newsletter';
import { Icon } from '@/components/ui/Icon';
import { isLocale } from '@/lib/i18n/config';
import { fmt, getDictionary } from '@/lib/i18n';
import { confirmationState, type ConfirmationState } from '@/lib/newsletter/service';
import { SITE } from '@/lib/site';
import { PendingRetry } from './PendingRetry';

/** Automatic re-checks (about 5 s apart) before the "taking longer" state. Kept here: a constant
 * exported by a 'use client' module is a client reference on the server, not a number. */
const MAX_ATTEMPTS = 6;

export async function generateMetadata({ params }: PageProps<'/[locale]/newsletter/confirmed'>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return {
    title: getDictionary(locale).newsletterConfirm.metaTitle,
    // Personal landing page (signed link): never indexed, never sent as a referrer.
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/**
 * Landing page of the RAINFOREST RADAR double opt-in (Brevo → /api/newsletter/confirm → here).
 * The state is read from Supabase with the signed token: the success message appears only
 * for a verified confirmation of this opt-in cycle, never because of a URL parameter.
 */
export default async function NewsletterConfirmedPage({ params, searchParams }: PageProps<'/[locale]/newsletter/confirmed'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const q = await searchParams;
  const token = one(q.t);
  const attempt = Math.min(Math.max(Number.parseInt(one(q.r), 10) || 0, 0), 20);
  const t = getDictionary(locale);
  const c = t.newsletterConfirm;

  let state: ConfirmationState = 'invalid';
  if (token) {
    try {
      state = await confirmationState(token);
    } catch (err) {
      console.error('[newsletter:confirm-page]', (err as Error).message);
      state = 'pending'; // database not reachable: never a success, never "invalid" for a good link
    }
  }
  const retryHref = `/api/newsletter/confirm?${new URLSearchParams({ l: locale, t: token, r: String(attempt + 1) })}`;
  const slow = state === 'pending' && attempt >= MAX_ATTEMPTS;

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
          <LanguageSwitch locale={locale} basePath="/newsletter/confirmed" />
        </div>
      </header>
      <main id="main">
        <section
          aria-labelledby="confirm-title"
          data-state={state}
          className="on-dark section section-dark relative isolate flex min-h-[calc(100svh-var(--header-h))] items-center overflow-hidden"
        >
          <Radar />
          <div className="container-irf relative max-w-3xl text-center">
            <span
              aria-hidden="true"
              className="mx-auto flex size-16 items-center justify-center rounded-full bg-white/10 text-sky ring-1 ring-white/25"
            >
              <Icon name={state === 'confirmed' ? 'check' : state === 'pending' ? 'mail' : 'info'} size={30} />
            </span>
            <p className="eyebrow mt-6">{c.eyebrow}</p>
            {state === 'confirmed' ? (
              <>
                <h1 id="confirm-title" className="h2 mt-4 text-white">
                  {c.confirmed.title}
                </h1>
                <p className="mt-3 text-xl font-bold text-sky md:text-2xl">{c.confirmed.subtitle}</p>
                <p className="lead mx-auto mt-6 max-w-2xl text-white/90">{c.confirmed.text}</p>
                <div className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  <a href={`/${locale}#map`} className="btn btn-light sm:px-5">
                    {c.confirmed.cta}
                    <Icon name="arrowRight" size={18} />
                  </a>
                </div>
              </>
            ) : state === 'pending' ? (
              <>
                <h1 id="confirm-title" className="h2 mt-4 text-white">
                  {slow ? c.slow.title : c.pending.title}
                </h1>
                <p role="status" className="lead mx-auto mt-6 max-w-2xl text-white/90">
                  {slow ? fmt(c.slow.text, { email: SITE.email }) : c.pending.text}
                </p>
                <div className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  {slow && (
                    <a href={retryHref} className="btn btn-light sm:px-5">
                      {c.pending.retry}
                    </a>
                  )}
                  <a href={`/${locale}`} className="btn btn-ghost-dark sm:px-5">
                    {c.home}
                  </a>
                </div>
                <PendingRetry href={retryHref} attempt={attempt} max={MAX_ATTEMPTS} />
              </>
            ) : (
              <>
                <h1 id="confirm-title" className="h2 mt-4 text-white">
                  {c.invalid.title}
                </h1>
                <p className="lead mx-auto mt-6 max-w-2xl text-white/90">{c.invalid.text}</p>
                <div className="mt-9 grid justify-center gap-3 sm:flex sm:flex-wrap">
                  <a href={`/${locale}/news#newsletter`} className="btn btn-light sm:px-5">
                    {c.invalid.cta}
                    <Icon name="arrowRight" size={18} />
                  </a>
                  <a href={`/${locale}`} className="btn btn-ghost-dark sm:px-5">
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
