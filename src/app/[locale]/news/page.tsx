import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Footer } from '@/components/Footer';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { RevealObserver } from '@/components/RevealObserver';
import { Newsletter } from '@/components/sections/Newsletter';
import { Icon } from '@/components/ui/Icon';
import { formatDate, isLocale, LOCALES } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n';
import { publishedNews } from '@/lib/news';
import { alternates } from '@/lib/seo';

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: PageProps<'/[locale]/news'>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDictionary(locale).news;
  return { title: t.metaTitle, description: t.description, alternates: alternates(locale, '/news') };
}

/** News page: published RAINFOREST RADAR editions of this language (cover, date, title, summary) and the newsletter form. */
export default async function NewsPage({ params }: PageProps<'/[locale]/news'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDictionary(locale);
  // Published articles of this language (content/news, see scripts/news.mts).
  const articles = publishedNews(locale);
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
          <LanguageSwitch locale={locale} basePath="/news" />
        </div>
      </header>
      <main id="main">
        <section aria-labelledby="news-title" className="section bg-white">
          <div className="container-irf max-w-3xl">
            <p className="eyebrow">{t.news.eyebrow}</p>
            <h1 id="news-title" className="h2 mt-4 text-navy">
              {t.news.title}
            </h1>
            <p className="lead mt-4 text-muted">{t.news.lead}</p>
            {articles.length ? (
              <ul className="mt-10 grid gap-4">
                {articles.map((a) => (
                  <li key={a.id} className="card overflow-hidden" data-edition={a.id} data-news-test={a.test ? 'true' : undefined}>
                    {a.cover && (
                      <a href={`/${locale}/news/${a.id}`} tabIndex={-1} aria-hidden="true" className="block">
                        {/* Cover slot (16:9). Content-hashed WebP from `news cover`; plain img: no runtime optimisation. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={a.cover.webpSmall}
                          srcSet={`${a.cover.webpSmall} 800w, ${a.cover.webp} 1600w`}
                          sizes="(min-width: 768px) 720px, 100vw"
                          width={800}
                          height={450}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="aspect-video w-full object-cover"
                        />
                      </a>
                    )}
                    <div className="p-6">
                      {a.test && (
                        <p className="mb-2 inline-block rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-ink">
                          TEST — non editoriale
                        </p>
                      )}
                      <p className="text-sm font-semibold text-subtle">{formatDate(a.date)}</p>
                      <h2 className="mt-1 text-xl font-extrabold text-navy">
                        <a href={`/${locale}/news/${a.id}`} className="hover:text-savoia-700">
                          {a.title}
                        </a>
                      </h2>
                      {a.summary && <p className="mt-2 leading-relaxed text-muted">{a.summary}</p>}
                      <a href={`/${locale}/news/${a.id}`} className="btn btn-outline btn-sm mt-4">
                        {t.news.readMore}
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-10 flex items-start gap-3 rounded-2xl bg-sky-50 px-5 py-4 text-ink ring-1 ring-sky-200">
                <Icon name="info" size={20} className="mt-0.5 shrink-0 text-savoia" />
                {t.news.empty}
              </p>
            )}
            <a href={`/${locale}`} className="btn btn-outline btn-sm mt-8">
              {t.news.back}
            </a>
          </div>
        </section>
        <Newsletter t={t.newsletter} lead={t.lead} locale={locale} />
      </main>
      <Footer locale={locale} t={t.footer} />
      <RevealObserver />
    </>
  );
}
