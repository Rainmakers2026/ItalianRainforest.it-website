import type { Metadata, Viewport } from 'next';
import { Roboto } from 'next/font/google';
import Script from 'next/script';
import { notFound } from 'next/navigation';
import { HTML_LANG, isLocale, LOCALES } from '@/lib/i18n/config';
import { isNonProductionDeployment, NOINDEX_ROBOTS } from '@/lib/indexing';
import { SITE } from '@/lib/site';
import { consentDefaultScript, gtmId } from '@/lib/gtm';
import { TagManager } from '@/components/TagManager';
import '../globals.css';

// Same family as rainmakers.it. Self-hosted at build time by next/font: no runtime request to Google.
const roboto = Roboto({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-roboto',
  display: 'swap',
  weight: 'variable',
});

// Preview / non-Production deployment: noindex, nofollow on every page without its own robots (src/lib/indexing.ts).
export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  ...(isNonProductionDeployment() ? { robots: NOINDEX_ROBOTS } : {}),
};

export const viewport: Viewport = {
  themeColor: '#0e2136',
  width: 'device-width',
  initialScale: 1,
};

export const dynamicParams = false;
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

function Analytics() {
  const provider = process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER;
  if (provider === 'plausible' && process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN) {
    return (
      <Script
        defer
        strategy="lazyOnload"
        data-domain={process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN}
        src={process.env.NEXT_PUBLIC_PLAUSIBLE_SRC ?? 'https://plausible.io/js/script.outbound-links.js'}
      />
    );
  }
  if (provider === 'umami' && process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID && process.env.NEXT_PUBLIC_UMAMI_SRC) {
    return (
      <Script
        defer
        strategy="lazyOnload"
        data-website-id={process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID}
        src={process.env.NEXT_PUBLIC_UMAMI_SRC}
      />
    );
  }
  return null;
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const gtm = gtmId();
  return (
    <html lang={HTML_LANG[locale]} className={roboto.variable}>
      <body>
        {gtm ? (
          // Google Consent Mode v2 defaults (all denied) — must run before gtm.js (src/lib/gtm.ts).
          <Script id="irf-consent-default" strategy="beforeInteractive">
            {consentDefaultScript()}
          </Script>
        ) : null}
        <noscript>
          <style>{'.reveal{opacity:1!important;transform:none!important}'}</style>
        </noscript>
        {children}
        <Analytics />
        {gtm ? <TagManager gtmId={gtm} locale={locale} /> : null}
      </body>
    </html>
  );
}
