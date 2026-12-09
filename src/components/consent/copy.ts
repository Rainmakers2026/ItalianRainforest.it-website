import type { Locale } from '@/lib/i18n/config';

/**
 * Cookie banner copy. DRAFT awaiting legal validation (consent text: never written into the
 * site's dictionaries, never managed by the Google Docs copy sync). Only analytics cookies are
 * asked: no advertising tag is active (ad_storage stays denied).
 */
const COPY = {
  it: {
    title: 'Cookie e statistiche',
    body:
      'Usiamo cookie tecnici necessari al funzionamento del sito. Con il tuo consenso usiamo anche Google Analytics, tramite Google Tag Manager, per misurare in forma statistica come viene usato il sito e da quali canali arrivano i visitatori. Nessun cookie pubblicitario. Puoi cambiare scelta in qualsiasi momento da “Preferenze cookie” in fondo alla pagina.',
    privacy: 'Informativa privacy',
    reject: 'Rifiuta',
    accept: 'Accetta',
    settings: 'Preferenze cookie',
  },
  en: {
    title: 'Cookies and statistics',
    body:
      'We use technical cookies that the site needs to work. With your consent we also use Google Analytics, through Google Tag Manager, to measure statistically how the site is used and which channels visitors come from. No advertising cookies. You can change your choice at any time from “Cookie settings” at the bottom of the page.',
    privacy: 'Privacy notice',
    reject: 'Reject',
    accept: 'Accept',
    settings: 'Cookie settings',
  },
} as const;

export function consentCopy(locale: Locale) {
  return COPY[locale];
}
