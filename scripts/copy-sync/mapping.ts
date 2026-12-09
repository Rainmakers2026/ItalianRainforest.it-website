/**
 * Keyed master format: tables "ID | Italiano | English", one row per site text. The ID cell (`hero.lead`,
 * `faq.items.3.a`) is the persistent identifier, so rows can be moved, reordered or split across tabs.
 *
 * Diff = accepted cell text vs the approved snapshot (state-based: several edits by several collaborators between two
 * syncs collapse into the final accepted state). A change is proposed only if every guard passes; anything else is an
 * Issue for a human and the site keeps its current text. Issue details carry ids and reasons, never document text
 * (the repository is public).
 */
import { createHash } from 'node:crypto';
import type { CatalogEntry, Locale } from './catalog';
import { LIMITS } from './config';

export interface Snapshot {
  version: 2;
  docId: string;
  docModifiedTime: string | null;
  docMd5: string | null;
  docVersion: string | null;
  /** sha256 of the keyed content of the document as last processed (idempotency: same hash → nothing to do) */
  docHash: string;
  approvedAt: string;
  /** approved = published site copy: `<locale>.<id>` → text (never unpublished document text) */
  keyed: Record<string, string>;
}

export interface Change {
  id: string;
  locale: Locale;
  section: string;
  path: string;
  file: string;
  oldText: string;
  newText: string;
}

export type IssueKind =
  | 'unmapped'
  | 'denied'
  | 'conflict'
  | 'empty'
  | 'shrunk'
  | 'too_long'
  | 'placeholder'
  | 'numeric'
  | 'unsafe'
  | 'personal'
  | 'incomplete'
  | 'note'
  | 'translation'
  | 'duplicate'
  | 'removed'
  | 'pending'
  | 'drift';

export interface Issue {
  kind: IssueKind;
  id: string;
  detail: string;
  /** true = this change is held back (not applied); false = information only */
  blocking: boolean;
}

export const docHash = (keyed: Record<string, string>) =>
  createHash('sha256')
    .update(
      Object.keys(keyed)
        .sort()
        .map((k) => `${k}\u0000${keyed[k]}`)
        .join('\u0001'),
    )
    .digest('hex');

const placeholders = (s: string) => (s.match(/\{[A-Za-z]\w*\}/g) ?? []).sort().join(',');
const numbers = (s: string) => new Set(s.match(/\d+(?:[.,]\d+)*/g) ?? []);
const UNSAFE = [/<\s*\/?\s*[a-z!?]/i, /javascript:/i, /data:text/i, /\$\{|\{\{/, /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/];
const INCOMPLETE =
  /\b(TODO|TBD|TBC|FIXME|XXX+|lorem ipsum|da definire|da completare|da tradurre|to be translated|placeholder)\b|\[\s*(\.\.\.|…)\s*\]|\?\?\?/i;
/** contact data never comes from the document: the site shows {email} and the CRM addresses itself */
const PERSONAL = /[\w.+-]+@[\w-]+\.[\w.-]+|(?:\+|00)\d[\d\s./-]{7,}\d|\b\d{3}[\s./-]?\d{3,4}[\s./-]?\d{3,4}\b/;
const NOTE = /^\s*\[?\s*(nota|note|nb|n\.b\.|commento|comment|internal|interno|istruzion[ei]|instructions?)\s*[\]:]/i;

export interface KeyedOptions {
  limits?: typeof LIMITS;
  /** ids whose single-language change was explicitly approved (local, manual run only) */
  allowSingleLanguage?: Set<string>;
  /** ids whose new figures were explicitly approved (local, manual run only) */
  allowNumeric?: Set<string>;
  keyedPending?: string[];
  keyedDuplicates?: string[];
}

export function computeKeyedChanges(
  snapKeyed: Record<string, string>,
  docKeyed: Record<string, string>,
  catalog: CatalogEntry[],
  opts: KeyedOptions = {},
): { changes: Change[]; issues: Issue[]; held: Set<string> } {
  const limits = opts.limits ?? LIMITS;
  const byId = new Map(catalog.map((e) => [e.id, e]));
  const dup = new Set(opts.keyedDuplicates ?? []);
  const candidates = new Map<string, Change>();
  const issues: Issue[] = [];
  const held = new Set<string>();
  const hold = (kind: IssueKind, id: string, detail: string) => {
    issues.push({ kind, id, detail, blocking: true });
    held.add(id);
  };
  const info = (kind: IssueKind, id: string, detail: string) => issues.push({ kind, id, detail, blocking: false });

  for (const id of dup)
    for (const loc of ['it', 'en'])
      if (`${loc}.${id}` in docKeyed) hold('duplicate', `${loc}.${id}`, 'ID presente in più righe del documento: nessuna riga applicata');

  for (const [id, value] of Object.entries(docKeyed)) {
    if (held.has(id)) continue;
    const entry = byId.get(id);
    if (!entry) {
      info('unmapped', id, 'ID sconosciuto al sito (nuovo, modificato o digitato male): ignorato');
      continue;
    }
    const base = snapKeyed[id] ?? entry.text;
    if (!entry.editable) {
      if (value !== base)
        hold('denied', id, 'chiave fuori dalla allowlist (form, consensi, privacy, dati dinamici o etichette tecniche): modifica bloccata');
      continue;
    }
    if (value === base) {
      if (entry.text !== base)
        info('drift', id, 'il testo del sito è cambiato dopo l’ultimo snapshot e il documento non lo riporta: allineare il documento');
      continue;
    }
    if (entry.text !== base) hold('conflict', id, 'il testo del sito è cambiato dopo l’ultimo snapshot: conflitto, nessuna sovrascrittura');
    else if (!value.trim()) hold('empty', id, 'nuovo testo vuoto: un testo valido non viene mai sostituito con un testo vuoto');
    else if (value.length < base.length * limits.minLengthRatio)
      hold(
        'shrunk',
        id,
        `il testo passa da ${base.length} a ${value.length} caratteri: possibile cancellazione accidentale, serve approvazione esplicita`,
      );
    else if (value.length > limits.maxLength) hold('too_long', id, `testo di ${value.length} caratteri (massimo ${limits.maxLength})`);
    else if (UNSAFE.some((r) => r.test(value)) || (value.match(/\*\*/g) ?? []).length % 2 === 1)
      hold('unsafe', id, 'markup, codice o caratteri di controllo non ammessi (oppure grassetto ** non chiuso)');
    else if (NOTE.test(value)) hold('note', id, 'sembra una nota interna o un’istruzione, non un testo del sito');
    else if (PERSONAL.test(value) && !PERSONAL.test(base))
      hold('personal', id, 'il testo contiene un indirizzo email o un numero di telefono: i contatti non arrivano dal documento');
    else if (INCOMPLETE.test(value) && !INCOMPLETE.test(base))
      hold('incomplete', id, 'testo incompleto o segnaposto (TODO, TBD, lorem ipsum, [...])');
    else if (placeholders(value) !== placeholders(base))
      hold(
        'placeholder',
        id,
        `segnaposto dinamici diversi (attesi: ${placeholders(base) || 'nessuno'}): i numeri e i dati arrivano dal database, non dal documento`,
      );
    else if (!opts.allowNumeric?.has(id) && [...numbers(value)].some((n) => !numbers(base).has(n)))
      hold(
        'numeric',
        id,
        'il nuovo testo contiene cifre nuove: i numeri pubblici vengono dal dataset (nessun numero scritto a mano), serve approvazione esplicita',
      );
    else
      candidates.set(id, {
        id,
        locale: entry.locale,
        section: entry.section,
        path: entry.path,
        file: entry.file,
        oldText: entry.text,
        newText: value,
      });
  }

  // a row removed from the document is never a deletion on the site
  const removedRows = new Set<string>();
  for (const id of Object.keys(snapKeyed)) if (!(id in docKeyed)) removedRows.add(id.slice(3));
  for (const r of removedRows)
    info('removed', r, 'riga assente dal documento: il sito resta invariato (una cancellazione richiede approvazione esplicita)');

  // translations: an Italian change without the English one (or vice versa) is held, never translated automatically
  for (const c of [...candidates.values()]) {
    const otherId = `${c.locale === 'it' ? 'en' : 'it'}.${c.path}`;
    const other = byId.get(otherId);
    // filling a text that was empty (a missing translation) is not a divergence between the two languages
    if (!other?.editable || candidates.has(otherId) || opts.allowSingleLanguage?.has(c.id) || c.oldText === '') continue;
    candidates.delete(c.id);
    hold(
      'translation',
      c.id,
      held.has(otherId)
        ? `la versione ${c.locale === 'it' ? 'inglese' : 'italiana'} (${otherId}) è bloccata: anche questa resta in attesa`
        : `cambiato solo in ${c.locale === 'it' ? 'italiano' : 'inglese'}: aggiornare anche la colonna ${c.locale === 'it' ? 'English' : 'Italiano'} (nessuna traduzione automatica)`,
    );
  }
  // a counterpart held by the translation pass also holds its pair (one language never goes live alone)
  for (const c of [...candidates.values()]) {
    const otherId = `${c.locale === 'it' ? 'en' : 'it'}.${c.path}`;
    if (held.has(otherId) && !opts.allowSingleLanguage?.has(c.id)) {
      candidates.delete(c.id);
      hold(
        'translation',
        c.id,
        `la versione ${c.locale === 'it' ? 'inglese' : 'italiana'} (${otherId}) è bloccata: anche questa resta in attesa`,
      );
    }
  }

  for (const id of opts.keyedPending ?? [])
    if (id in docKeyed) info('pending', id, 'cella con suggerimenti non accettati: usato solo il testo accettato');
  return { changes: [...candidates.values()], issues, held };
}
