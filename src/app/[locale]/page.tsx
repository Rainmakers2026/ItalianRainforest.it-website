import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ExplorerStrings } from '@/components/explorer/ExplorerProvider';
import { ExplorerHeader } from '@/components/explorer/ExplorerShell';
import { LazyExplorer } from '@/components/explorer/LazyExplorer';
import { StaticStamp } from '@/components/explorer/StaticStamp';
import { Footer } from '@/components/Footer';
import { UpdateForm } from '@/components/forms/UpdateForm';
import { Header } from '@/components/Header';
import { RevealObserver } from '@/components/RevealObserver';
import { Contact } from '@/components/sections/Contact';
import { CategoryDonut } from '@/components/sections/CategoryDonut';
import { Faq } from '@/components/sections/Faq';
import { ForWhom } from '@/components/sections/ForWhom';
import { Hero } from '@/components/sections/Hero';
import { How } from '@/components/sections/How';
import { Newsletter } from '@/components/sections/Newsletter';
import { Infographic } from '@/components/sections/Infographic';
import { Partners } from '@/components/sections/Partners';
import { Proof } from '@/components/sections/Proof';
import { SectionHeader } from '@/components/sections/SectionHeader';
import { StatsCounter } from '@/components/sections/StatsCounter';
import { What } from '@/components/sections/What';
import { Who } from '@/components/sections/Who';
import { Why } from '@/components/sections/Why';
import { getPublishedPlayers } from '@/lib/data/monthly';
import { getDataset } from '@/lib/data/provider';
import { computeStats } from '@/lib/data/stats';
import { formatDate, isLocale, type Locale } from '@/lib/i18n/config';
import { fmt, getDictionary } from '@/lib/i18n';
import { downloadRequiresEmail } from '@/lib/leads';
import { categoryList, familyList, homeMetadata, jsonLd } from '@/lib/seo';
import { CATEGORY_FAMILIES } from '@/lib/data/taxonomy';
import { SITE } from '@/lib/site';

// Same period as the live dataset (DATA_REVALIDATE_SECONDS, 6 hours). Must be a literal.
export const revalidate = 21600;

async function load(locale: string) {
  if (!isLocale(locale)) notFound();
  const dataset = await getDataset();
  // Statistics, KPIs, ring, FAQ numbers and infographic: the month's published perimeter
  // (src/lib/data/monthly.ts). Map and database: the current dataset.
  const published = await getPublishedPlayers(dataset);
  const stats = computeStats({ ...dataset, players: published.players, updatedAt: published.frozenAt });
  return { locale: locale as Locale, stats, players: published.players, datasetUpdatedAt: dataset.updatedAt, t: getDictionary(locale) };
}

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const { locale, stats } = await load((await params).locale);
  return homeMetadata(locale, stats);
}

export default async function Home({ params }: PageProps<'/[locale]'>) {
  const { locale, stats, players, datasetUpdatedAt, t } = await load((await params).locale);

  // FAQ answers carry live numbers and the real update date.
  const faqVars = {
    active: stats.total,
    verified: stats.active,
    categories: stats.categories,
    officialTypes: CATEGORY_FAMILIES.flatMap((f) => f.categories).length,
    outside: stats.categoryCounts
      .filter((c) => c.key === 'unclassified' || c.key === 'abroad' || c.key === 'other')
      .reduce((s, c) => s + c.count, 0),
    categoryList: categoryList(stats, locale),
    familyList: familyList(stats, locale, t.what.families),
    // Same date as next to the map and the database (last update of the dataset).
    date: formatDate(datasetUpdatedAt),
    email: SITE.email,
  };
  const faq = t.faq.items.map((i) => ({ q: i.q, a: fmt(i.a, faqVars) }));
  // Map and database (filters, lists, popups, downloads) are always in English, on both pages;
  // only the "Sharing is caring" box follows the page language.
  const tx = getDictionary('en');
  const explorerStrings: ExplorerStrings = {
    explorer: tx.explorer,
    map: tx.map,
    database: tx.database,
    download: tx.download,
    lead: tx.lead,
    // "Sharing is caring" speaks the language of the page (owner request 2026-12-08).
    share: t.share,
    a11y: tx.a11y,
  };

  const stampDark = <StaticStamp updatedAt={datasetUpdatedAt} template={getDictionary('en').explorer.updated} dark />;

  return (
    <>
      <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 rounded-lg bg-navy px-4 py-2 font-bold text-white">
        {t.a11y.skip}
      </a>
      <Header locale={locale} t={{ nav: t.nav, a11y: t.a11y }} />
      <main id="main">
        {/* Section order: homepage revision of 2026-12-10 (PDF "Revisione homepage"). */}
        <Hero locale={locale} t={t.hero} stats={stats} />
        <LazyExplorer
          locale="en"
          t={explorerStrings}
          updatedAt={datasetUpdatedAt}
          downloadRequiresEmail={downloadRequiresEmail()}
          loadingLabel={tx.explorer.loading}
          header={
            <ExplorerHeader
              id="map-title"
              eyebrow={t.map.sectionEyebrow}
              title={t.map.sectionTitle}
              accent={t.map.sectionAccent}
              lead={t.map.sectionLead}
              stamp={stampDark}
            />
          }
          counter={<StatsCounter locale={locale} t={t.hero} stats={stats} />}
        />
        <Partners t={t.partners} form={t.partnerForm} lead={t.lead} locale={locale} closeLabel={t.a11y.close} />
        <Why t={t.why} stats={stats} />
        <How t={t.how} players={stats.regionCounts.lombardia ?? 0} locale={locale} />
        <What t={t.what} locale={locale} stats={stats} />
        <ForWhom t={t.forWhom} locale={locale} />
        <Who t={t.who} />
        <Newsletter t={t.newsletter} lead={t.lead} locale={locale} newsHref={`/${locale}/news`} />
        <section id="update" aria-labelledby="update-title" className="section bg-white">
          <div className="container-irf grid gap-10">
            <SectionHeader id="update-title" title={t.update.title} lead={t.update.lead} />
            <UpdateForm t={t.update} lead={t.lead} locale={locale} />
          </div>
        </section>
        <Infographic players={players} locale={locale} t={t.infographic} families={t.what.families} partnerGroups={t.partners.groups} />
        <Faq
          t={t.faq}
          items={faq}
          // Item 6, "how are organisations classified?", gets the category donut.
          visuals={{ 5: <CategoryDonut counts={stats.categoryCounts} active={stats.total} locale={locale} t={t.faq} /> }}
        />
        <Proof t={t.proof} locale={locale} />
        <Contact t={t.contact} />
      </main>
      <Footer locale={locale} t={t.footer} />
      <RevealObserver />
      <script
        type="application/ld+json"
        // Static, server-generated JSON; "<" is escaped to prevent script injection.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(locale, stats, faq)).replace(/</g, '\\u003c') }}
      />
    </>
  );
}
