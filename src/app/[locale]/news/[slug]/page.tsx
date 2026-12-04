import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import { Footer } from '@/components/Footer';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { Logo } from '@/components/Logo';
import { formatDate, isLocale, LOCALES, type Locale } from '@/lib/i18n/config';
import { getDictionary } from '@/lib/i18n';
import { publishedNews, type NewsBlock } from '@/lib/news';
import { alternates } from '@/lib/seo';

/** Only published articles exist as pages (content/news, scripts/news.mts). */
export const dynamicParams = false;
export function generateStaticParams() {
  return LOCALES.flatMap((locale) => publishedNews(locale).map((a) => ({ locale, slug: a.id })));
}

const find = (locale: string, slug: string) => (isLocale(locale) ? publishedNews(locale).find((a) => a.id === slug) : undefined);

export async function generateMetadata({ params }: PageProps<'/[locale]/news/[slug]'>): Promise<Metadata> {
  const { locale, slug } = await params;
  const a = find(locale, slug);
  if (!a) return {};
  return {
    title: `${a.title} — Italian Rainforest`,
    description: a.summary,
    alternates: alternates(locale as Locale, `/news/${a.id}`),
    ...(a.test ? { robots: { index: false, follow: false } } : {}),
    ...(a.cover
      ? {
          openGraph: {
            type: 'article',
            title: a.title,
            description: a.summary,
            images: [{ url: a.cover.jpg, width: 1200, height: 675, alt: a.cover.alt[a.locale] }],
          },
        }
      : {}),
  };
}

/** Plain text with https links made clickable (React escapes everything else). */
function withLinks(text: string): ReactNode {
  return text.split(/(https:\/\/[^\s)]+)/g).map((part, i) =>
    part.startsWith('https://') ? (
      <a key={i} href={part} target="_blank" rel="noopener" className="font-semibold text-savoia-700 underline underline-offset-4">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function Blocks({ blocks }: { blocks: NewsBlock[] }) {
  const out: ReactNode[] = [];
  let list: NewsBlock[] = [];
  const flush = () => {
    if (list.length)
      out.push(
        <ul key={`ul-${out.length}`} className="ml-5 list-disc space-y-1.5">
          {list.map((b, i) => (
            <li key={i}>{withLinks(b.text)}</li>
          ))}
        </ul>,
      );
    list = [];
  };
  blocks.forEach((b, i) => {
    if (b.type === 'li') return void list.push(b);
    flush();
    if (b.type === 'h2')
      out.push(
        <h2 key={i} className="mt-8 text-2xl font-extrabold text-navy">
          {withLinks(b.text)}
        </h2>,
      );
    else if (b.type === 'h3')
      out.push(
        <h3 key={i} className="mt-6 text-lg font-extrabold text-navy">
          {withLinks(b.text)}
        </h3>,
      );
    else out.push(<p key={i}>{withLinks(b.text)}</p>);
  });
  flush();
  return <div className="mt-8 grid gap-4 text-[1.0625rem] leading-relaxed text-ink">{out}</div>;
}

export default async function NewsArticlePage({ params }: PageProps<'/[locale]/news/[slug]'>) {
  const { locale, slug } = await params;
  const a = find(locale, slug);
  if (!a || !isLocale(locale)) notFound();
  const t = getDictionary(locale);
  // Language switch: same edition in the other language when it exists, else the news list.
  const other = locale === 'it' ? 'en' : 'it';
  const switchPath = publishedNews(other).some((x) => x.id === a.id) ? `/news/${a.id}` : '/news';
  return (
    <>
      <header className="on-dark sticky top-0 z-40 h-[var(--header-h)] border-b border-white/10 bg-base/95 text-white backdrop-blur-md supports-[backdrop-filter]:bg-base/90">
        <div className="container-irf flex h-full items-center justify-between gap-4">
          <a href={`/${locale}`} className="shrink-0 rounded-lg" aria-label="Italian Rainforest — home">
            <Logo size={46} tone="white" />
          </a>
          <LanguageSwitch locale={locale} basePath={switchPath} />
        </div>
      </header>
      <main id="main" className="section bg-white">
        <article className="container-irf max-w-3xl" data-edition={a.id} data-news-test={a.test ? 'true' : undefined}>
          {a.test && (
            <p className="mb-4 inline-block rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-ink">TEST — non editoriale</p>
          )}
          <p className="eyebrow">{t.news.eyebrow}</p>
          <h1 className="h2 mt-4 text-navy">{a.title}</h1>
          <p className="mt-3 text-sm font-semibold text-subtle">{formatDate(a.date)}</p>
          {a.cover && (
            <figure className="mt-8">
              {/* Cover slot (16:9, WebP 1600/800 from `news cover`); the alt text is the approved one of this language. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={a.cover.webp}
                srcSet={`${a.cover.webpSmall} 800w, ${a.cover.webp} 1600w`}
                sizes="(min-width: 768px) 720px, 100vw"
                width={a.cover.width}
                height={a.cover.height}
                alt={a.cover.alt[a.locale]}
                fetchPriority="high"
                decoding="async"
                className="aspect-video w-full rounded-2xl object-cover ring-1 ring-sky-200"
              />
            </figure>
          )}
          <Blocks blocks={a.blocks} />
          <a href={`/${locale}/news`} className="btn btn-outline btn-sm mt-10">
            {t.news.backToNews}
          </a>
        </article>
      </main>
      <Footer locale={locale} t={t.footer} />
    </>
  );
}
