import type { Locale } from './i18n/config';

/**
 * The content licence, in one place: site sections, footer, map and database, infographic
 * and the map files (PNG / PDF) all use this wording and this link to the official licence.
 */
export const LICENSE: Record<Locale, { before: string; name: string; after: string; url: string }> = {
  it: {
    before: 'I contenuti di questo sito sono distribuiti secondo la licenza ',
    name: 'Creative Commons Attribuzione 4.0 Internazionale (CC BY 4.0)',
    after:
      ' e possono essere liberamente utilizzati, condivisi e modificati, anche a fini commerciali, a condizione che venga citata la fonte (Italian Rainforest), indicata la licenza e segnalata ogni eventuale modifica.',
    url: 'https://creativecommons.org/licenses/by/4.0/deed.it',
  },
  en: {
    before: 'The content of this website is distributed under the ',
    name: 'Creative Commons Attribution 4.0 International (CC BY 4.0)',
    after:
      ' licence and may be freely used, shared and adapted, including for commercial purposes, provided that the source (Italian Rainforest) is credited, the licence is indicated and any changes are noted.',
    url: 'https://creativecommons.org/licenses/by/4.0/deed.en',
  },
};

/** The licence sentence as plain text, followed by the link to the official licence (files and images). */
export function licenseText(locale: Locale): string {
  const l = LICENSE[locale];
  return `${l.before}${l.name}${l.after} ${l.url}`;
}
