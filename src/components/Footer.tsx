import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n';
import { SITE } from '@/lib/site';
import { gtmId } from '@/lib/gtm';
import { CookieSettingsButton } from './consent/ConsentBanner';
import { consentCopy } from './consent/copy';
import { Logo } from './Logo';
import { LicenseNote } from './LicenseNote';
import { Icon } from './ui/Icon';

/** Light footer with the blue logo, the community channels and the legal lines. */
export function Footer({ locale, t }: { locale: Locale; t: Dictionary['footer'] }) {
  const nav = [
    // Page order (homepage revision 2026-12-10).
    ['#map', t.nav.map],
    ['#partners', t.nav.partners],
    ['#why', t.nav.why],
    ['#newsletter', t.nav.newsletter],
    ['#infographic', t.nav.infographic],
    ['#faq', t.nav.faq],
    ['#contacts', t.contacts],
    ['/news', t.nav.news],
  ] as const;
  return (
    <footer className="border-t border-line bg-white text-muted">
      <div className="container-irf grid gap-10 py-14 md:grid-cols-[1.3fr_0.8fr_1fr]">
        <div>
          <Logo tone="blue" size={46} />
          <p className="mt-4 max-w-sm text-[0.9375rem] text-ink">{t.tagline}</p>
          <p className="mt-2 text-sm font-bold text-savoia-700">{t.initiative}</p>
        </div>

        <nav aria-label="Footer" className="text-sm">
          <p className="text-xs font-bold tracking-[0.14em] text-subtle uppercase">{t.explore}</p>
          <ul className="mt-3 grid grid-cols-2 gap-x-5 gap-y-2 md:grid-cols-1">
            {nav.map(([href, label]) => (
              <li key={href}>
                <a href={`/${locale}${href}`} className="font-semibold text-ink hover:text-savoia-700">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="text-sm">
          <p className="text-xs font-bold tracking-[0.14em] text-subtle uppercase">{t.communityTitle}</p>
          <p className="mt-3 max-w-xs">{t.communityText}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={SITE.community.whatsapp}
              target="_blank"
              rel="noopener"
              className="btn btn-primary btn-sm"
              data-placeholder={SITE.community.whatsappIsPlaceholder ? 'true' : undefined}
            >
              <Icon name="whatsapp" size={16} />
              {t.whatsapp}
            </a>
          </div>
        </div>
      </div>
      <div className="border-t border-line">
        <p className="container-irf pt-5 text-[0.8125rem] text-subtle">
          <LicenseNote disclaimer locale={locale} linkClassName="text-muted decoration-line hover:text-ink" />
        </p>
        <div className="container-irf flex flex-col gap-2 py-5 text-[0.8125rem] text-subtle md:flex-row md:items-center md:justify-between">
          <p>{t.copyright}</p>
          <p className="flex gap-4">
            <a href={`/${locale}/privacy`} className="hover:text-ink">
              {t.privacy}
            </a>
            {gtmId() ? <CookieSettingsButton label={consentCopy(locale).settings} /> : null}
            <a href={`mailto:${SITE.email}`} className="hover:text-ink">
              {SITE.email}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
