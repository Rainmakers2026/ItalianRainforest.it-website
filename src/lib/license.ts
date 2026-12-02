import type { Locale } from './i18n/config';

/**
 * The content licence, in one place: site sections, footer, map and database, infographic
 * and the map files (PNG / PDF) all use this wording and this link to the official licence,
 * always in the language of the page.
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

/** Academic / reliability note: right below the licence sentence under the map / database, and in the map files. */
export const DATA_DISCLAIMER: Record<Locale, string> = {
  it: 'La presente mappatura include contenuti inseriti direttamente dagli utenti. I dati pubblicati non sono oggetto di verifica sistematica. Per approfondimenti, verifiche o attività di ricerca sull’ecosistema italiano dell’innovazione, si invita a contattare i Partner dell’iniziativa.',
  en: 'This mapping includes content entered directly by users. The published data are not systematically verified. For further information, verification or research on the Italian innovation ecosystem, please contact the Partners of the initiative.',
};

/** The licence sentence as plain text, followed by the link to the official licence (files and images). */
export function licenseText(locale: Locale): string {
  const l = LICENSE[locale];
  return `${l.before}${l.name}${l.after} ${l.url}`;
}

/** Licence sentence + link, then the data disclaimer: the full notice for files and images. */
export function noticeText(locale: Locale): string {
  return `${licenseText(locale)} ${DATA_DISCLAIMER[locale]}`;
}
