/**
 * The master document "Italian Rainforest - Master Copy Live", generated from the CURRENT site copy (100 % of the
 * editable texts, both languages). Structure: title → short editorial guide → navigable index → one macro-section per
 * part of the site in page order (Heading 1) → sub-sections (Heading 2), each with a table "ID | Italiano | English".
 * Only the ID tables are synced; title, guide, index and headings are never read as site copy.
 */
import type { CatalogEntry } from './catalog';
import { buildDocx, type DocBlock } from './docx';

export const MASTER_TITLE = 'Italian Rainforest - Master Copy Live';

/** Macro-sections in the order of the home page (src/app/[locale]/page.tsx), then the News page. */
export const MACRO: { title: string; sections: string[] }[] = [
  { title: 'Generale: SEO, anteprima social e menu', sections: ['meta', 'nav'] },
  { title: 'Hero', sections: ['hero'] },
  { title: 'Perché lo facciamo', sections: ['why'] },
  { title: 'Come lo facciamo', sections: ['how'] },
  { title: 'Cosa facciamo', sections: ['what'] },
  { title: 'Per chi lo facciamo', sections: ['forWhom'] },
  { title: 'Chi siamo', sections: ['who'] },
  { title: 'Partner', sections: ['partners'] },
  { title: 'Rainforest Radar (testi della sezione, non il modulo)', sections: ['newsletter'] },
  { title: 'Mappa, database e Sharing is caring (testi editoriali)', sections: ['map', 'database', 'share'] },
  { title: 'Aggiorna il database', sections: ['update'] },
  { title: 'Infografica (testi editoriali)', sections: ['infographic'] },
  { title: 'Domande frequenti (FAQ)', sections: ['faq'] },
  { title: 'Dicono di noi e contatti', sections: ['proof', 'contact'] },
  { title: 'Footer', sections: ['footer'] },
  { title: 'Pagina News', sections: ['news'] },
];

const LABEL: Record<string, string> = {
  meta: 'SEO e anteprima social',
  nav: 'Menu',
  map: 'Mappa',
  database: 'Database',
  share: 'Sharing is caring',
  proof: 'Dicono di noi',
  contact: 'Contatti',
};

export interface TemplateResult {
  buf: Buffer;
  rows: number;
  /** editable ids covered by the tables (must be all of them) */
  covered: number;
  editable: number;
  /** rows where one language is empty on the site (reported, never filled in) */
  emptyCells: string[];
}

export function templateDocx(catalog: CatalogEntry[], generatedOn: string): TemplateResult {
  const editable = catalog.filter((e) => e.editable);
  const text = new Map(editable.map((e) => [e.id, e.text]));
  // one row per key path present in either language, in source order (Italian first)
  const paths: { section: string; path: string }[] = [];
  const seen = new Set<string>();
  for (const e of [...editable.filter((x) => x.locale === 'it'), ...editable.filter((x) => x.locale === 'en')])
    if (!seen.has(e.path)) (seen.add(e.path), paths.push({ section: e.section, path: e.path }));

  const covered = new Set<string>();
  const emptyCells: string[] = [];
  const row = (p: string) => {
    const it = text.get(`it.${p}`);
    const en = text.get(`en.${p}`);
    if (it !== undefined) covered.add(`it.${p}`);
    if (en !== undefined) covered.add(`en.${p}`);
    if (!it?.trim()) emptyCells.push(`it.${p}`);
    if (!en?.trim()) emptyCells.push(`en.${p}`);
    return [p, it ?? '', en ?? ''];
  };

  const body: DocBlock[] = [];
  const toc: { text: string; anchor: string; level: 1 | 2 }[] = [];
  let rows = 0;
  MACRO.forEach((m, mi) => {
    const subs = m.sections
      .map((s) => ({ section: s, rows: paths.filter((p) => p.section === s).map((p) => row(p.path)) }))
      .filter((s) => s.rows.length);
    if (!subs.length) return;
    const a1 = `sez_${mi + 1}`;
    const t1 = `${mi + 1}. ${m.title}`;
    toc.push({ text: t1, anchor: a1, level: 1 });
    body.push({ kind: 'p', style: 'Heading1', text: t1, bookmark: a1 });
    subs.forEach((s, si) => {
      rows += s.rows.length;
      if (subs.length > 1) {
        const a2 = `${a1}_${si + 1}`;
        const t2 = `${mi + 1}.${si + 1} ${LABEL[s.section] ?? s.section}`;
        toc.push({ text: t2, anchor: a2, level: 2 });
        body.push({ kind: 'p', style: 'Heading2', text: t2, bookmark: a2 });
      }
      body.push({ kind: 'table', header: ['ID', 'Italiano', 'English'], rows: s.rows, widths: [2900, 6050, 6050], mutedCol: 0 });
    });
  });
  const missing = editable.filter((e) => !covered.has(e.id));
  if (missing.length)
    throw new Error(
      `template: ${missing.length} testi senza macro-sezione (${missing
        .slice(0, 5)
        .map((e) => e.id)
        .join(', ')})`,
    );

  const g = (t: string): DocBlock => ({ kind: 'p', text: t });
  const guide: DocBlock[] = [
    { kind: 'p', style: 'Title', text: MASTER_TITLE },
    {
      kind: 'p',
      text: `Tutti i testi editoriali del sito Italian Rainforest, in italiano e in inglese. Generato dal sito il ${generatedOn}.`,
      color: '4B5563',
    },
    { kind: 'p', style: 'Heading2', text: 'Guida editoriale (questa parte non viene pubblicata)' },
    g(
      '• Cosa modificare: solo le colonne «Italiano» ed «English». Ogni riga è un testo del sito; un a capo nella cella è un a capo sul sito; **testo** tra due coppie di asterischi = grassetto.',
    ),
    g(
      '• Cosa non modificare: la colonna «ID» (grigia). È l’identificativo permanente del testo: non cambiatela, non cancellatela e non copiatela in altre righe. Le righe si possono spostare e le tabelle riordinare.',
    ),
    g(
      '• Dati automatici: i testi tra parentesi graffe ({n}, {active}, {date}, {email}, {privacy}…) vengono riempiti dal sito con i dati aggiornati. Lasciateli come sono e non scrivete numeri a mano: conteggi, percentuali e date arrivano dal database.',
    ),
    g(
      '• Traduzioni: quando cambiate l’italiano aggiornate anche l’inglese nella stessa riga (e viceversa). Una modifica in una sola lingua resta in attesa finché non c’è anche l’altra: nessuna traduzione automatica. Una cella vuota è un testo assente sul sito; riempirla aggiunge la traduzione mancante.',
    ),
    g(
      '• Commenti e suggerimenti: usateli liberamente per discutere e proporre. Non vengono mai pubblicati: un suggerimento va sul sito solo dopo che qualcuno lo ha accettato. Non scrivete note interne nelle celle: una cella con «NOTA:», «TODO» o simili viene bloccata.',
    ),
    g(
      '• Approvazione: dopo l’attivazione, ogni modifica accettata diventa una proposta (Pull Request su GitHub) con il testo prima e dopo; approvarla (merge) la porta sulla Preview. La pubblicazione ufficiale (Production) è un passaggio separato, secondo la procedura di rilascio.',
    ),
    g(
      '• Sincronizzazione: il documento viene controllato ogni 15 minuti; se non cambia nulla non succede nulla. Righe cancellate, celle svuotate, testi molto accorciati, codice, indirizzi email o telefoni non vengono mai pubblicati automaticamente.',
    ),
    g(
      '• Fuori da questo documento: privacy e consensi, campi ed errori dei moduli, iscrizione alla newsletter (conferma, benvenuto, disiscrizione), filtri ed etichette della mappa e del database, player, categorie, loghi, numeri e statistiche, articoli News (flusso Rainforest Radar), short link.',
    ),
    { kind: 'p', style: 'Heading2', text: 'Indice' },
    { kind: 'toc', entries: toc },
  ];
  return { buf: buildDocx([...guide, ...body]), rows, covered: covered.size, editable: editable.length, emptyCells };
}
