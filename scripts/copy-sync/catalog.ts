/**
 * Copy catalog: every string of the two site dictionaries with a stable id `<locale>.<path>` (e.g. `it.hero.lead`,
 * `en.faq.items.3.a`). The id follows the content model, never the position of a paragraph in the Google Doc.
 * Read from the dictionary SOURCES with the same parser that writes them (dictionary.ts), so what is compared is
 * exactly what would be written. `editable` = allowed by the explicit allowlist (config.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { DICTIONARY_FILES, isAllowedKey } from './config';
import { indexDictionary } from './dictionary';

export type Locale = 'it' | 'en';

export interface CatalogEntry {
  id: string;
  locale: Locale;
  section: string;
  path: string;
  file: string;
  text: string;
  editable: boolean;
}

export function buildCatalog(root: string): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const locale of ['it', 'en'] as const) {
    const file = DICTIONARY_FILES[locale];
    const index = indexDictionary(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const [p, lit] of index) {
      const id = `${locale}.${p}`;
      out.push({ id, locale, section: p.split('.')[0] ?? p, path: p, file, text: lit.value, editable: isAllowedKey(id, lit.value) });
    }
  }
  return out;
}

/** Normalised form used only to compare texts in the audit (quotes, dashes, spaces, case). */
export function norm(s: string): string {
  return s
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
