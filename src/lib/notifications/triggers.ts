import 'server-only';
import type { z } from 'zod';
import type { NewsletterSignupSchema, SignupSchema, SuggestionSchema } from '../leads';
import type { NotificationInput } from './internal';

/**
 * Form data → internal notification (only fields the forms really collect; nothing invented).
 *   download_bulk                                   → Download Full Database
 *   download_csv / download_xlsx / map_* (filtered)  → Download Filtered Database
 *   embed                                           → Sharing is Caring
 * The sign-up form does not carry the active filters (they travel with the download itself),
 * so the filtered notification states the selection type and format only.
 */

type Signup = z.infer<typeof SignupSchema>;
type Suggestion = z.infer<typeof SuggestionSchema>;
type Newsletter = z.infer<typeof NewsletterSignupSchema>;

const FILE: Record<string, string> = {
  download_csv: 'CSV',
  download_xlsx: 'Excel (XLSX)',
  map_csv: 'CSV (dalla mappa)',
  map_png: 'Mappa PNG',
  map_pdf: 'Mappa + lista PDF',
};
const formatFromCta = (cta: string) => (/xlsx$/.test(cta) ? 'Excel (XLSX)' : /csv$/.test(cta) ? 'CSV' : null);
const CHANGE: Record<string, string> = { new: 'Nuovo player', correction: 'Correzione di un dato', other: 'Altro' };

export function signupNotification(d: Signup, newsletterConsent: boolean): NotificationInput {
  const base = { email: d.email, firstName: d.firstName, lastName: d.lastName, locale: d.locale, origin: d.origin };
  const consent: [string, string] = [
    'Consenso newsletter Rainforest Radar',
    newsletterConsent ? 'Sì (in attesa di conferma double opt-in)' : 'No',
  ];
  if (d.reason === 'embed')
    return {
      ...base,
      kind: 'sharing',
      details: [
        ['Tipologia di embed', d.embedKind === 'database' ? 'Database' : 'Mappa'],
        ['Lingua dell’embed', d.embedLocale === 'en' ? 'Inglese' : d.embedLocale === 'it' ? 'Italiano' : null],
        consent,
      ],
    };
  if (d.reason === 'download_bulk')
    return {
      ...base,
      kind: 'download_full',
      details: [['Selezione', 'Database completo'], ['Formato', formatFromCta(d.origin.cta)], consent],
    };
  return {
    ...base,
    kind: 'download_filtered',
    details: [
      ['Selezione', 'Risultati filtrati (filtri attivi al momento del download)'],
      ['Formato', FILE[d.reason] ?? formatFromCta(d.origin.cta)],
      consent,
    ],
  };
}

export function updateNotification(d: Suggestion): NotificationInput {
  return {
    kind: 'update',
    email: d.email,
    firstName: d.firstName,
    lastName: d.lastName,
    locale: d.locale,
    origin: d.origin,
    details: [
      ['Tipologia di aggiornamento', CHANGE[d.type] ?? d.type],
      ['Organizzazione interessata', d.organization],
      ['Sito web dell’organizzazione', d.website || null],
      ['Descrizione della richiesta', d.details],
      ['Nome referente', d.firstName],
      ['Cognome referente', d.lastName],
      ['Email referente', d.email],
      ['Telefono referente', d.phone],
      ['Consenso newsletter Rainforest Radar', d.marketing ? 'Sì (in attesa di conferma double opt-in)' : 'No'],
    ],
  };
}

/** RAINFOREST RADAR request (always pending: double opt-in), from the dedicated form or another form. */
export function radarNotification(
  d: Pick<Newsletter, 'email' | 'locale' | 'origin'> & { firstName?: string; lastName?: string },
  form: string,
): NotificationInput {
  return {
    kind: 'radar_request',
    email: d.email,
    firstName: d.firstName,
    lastName: d.lastName,
    locale: d.locale,
    origin: d.origin,
    details: [
      ['Form di provenienza', form],
      ['Stato iscrizione', 'In attesa di conferma (double opt-in): non ancora iscritto'],
    ],
  };
}
