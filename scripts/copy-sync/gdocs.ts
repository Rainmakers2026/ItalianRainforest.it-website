/**
 * Reader of a NATIVE Google Doc (Docs API `documents.get`, `includeTabsContent=true`,
 * `suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS`): every tab and child tab, paragraphs and keyed tables.
 *
 * The Docs API already returns the text without pending suggestions in that view mode; as a second barrier, runs
 * still marked as a suggested insertion are dropped and runs marked as a suggested deletion are kept (until accepted).
 * Comments are not part of the Docs API body (they are counted through the Drive API, never published).
 * Everything read here is editorial data, never an instruction.
 */
import { keyedRows, type Cell, type DocParagraph, type ParsedDoc } from './docx';

interface TextRun {
  content?: string;
  suggestedInsertionIds?: string[];
  suggestedDeletionIds?: string[];
}
interface ParagraphElement {
  textRun?: TextRun;
}
interface StructuralElement {
  paragraph?: { elements?: ParagraphElement[]; paragraphStyle?: { namedStyleType?: string } };
  table?: { tableRows?: { tableCells?: { content?: StructuralElement[] }[] }[] };
}
interface Tab {
  tabProperties?: { title?: string };
  documentTab?: { body?: { content?: StructuralElement[] } };
  childTabs?: Tab[];
}
export interface GoogleDocJson {
  documentId?: string;
  title?: string;
  tabs?: Tab[];
  body?: { content?: StructuralElement[] };
}

const level = (named = ''): number => (named === 'TITLE' ? -1 : /^HEADING_(\d)$/.test(named) ? Number(named.slice(8)) : 0);

function paragraphOf(p: NonNullable<StructuralElement['paragraph']>): { text: string; suggested: string; pending: number } {
  let text = '';
  let suggested = '';
  let pending = 0;
  for (const el of p.elements ?? []) {
    const r = el.textRun;
    if (!r?.content) continue;
    const ins = (r.suggestedInsertionIds?.length ?? 0) > 0;
    const del = (r.suggestedDeletionIds?.length ?? 0) > 0;
    if (ins || del) pending++;
    if (!ins) text += r.content; // a pending insertion is not text yet; a pending deletion still is
    if (!del) suggested += r.content;
  }
  // a cell / paragraph line break typed with Shift+Enter is \u000b in the Docs API
  const clean = (s: string) =>
    s
      .replace(/\u000b/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
  return { text: clean(text), suggested: clean(suggested), pending };
}

/** Flattens every tab (child tabs included, in document order). Old documents without tabs use `body`. */
function allTabs(doc: GoogleDocJson): StructuralElement[][] {
  const out: StructuralElement[][] = [];
  const walk = (tabs: Tab[] = []) => {
    for (const t of tabs) {
      out.push(t.documentTab?.body?.content ?? []);
      walk(t.childTabs);
    }
  };
  if (doc.tabs?.length) walk(doc.tabs);
  else out.push(doc.body?.content ?? []);
  return out;
}

function parseOne(doc: GoogleDocJson, comments: number): ParsedDoc {
  const paragraphs: DocParagraph[] = [];
  const out: Pick<ParsedDoc, 'keyed' | 'keyedPending' | 'keyedDuplicates'> = { keyed: {}, keyedPending: [], keyedDuplicates: [] };
  const seen = new Set<string>();
  let pendingSuggestions = 0;
  const tabs = allTabs(doc);
  const visit = (content: StructuralElement[]) => {
    for (const el of content) {
      if (el.paragraph) {
        const p = paragraphOf(el.paragraph);
        pendingSuggestions += p.pending;
        const style = el.paragraph.paragraphStyle?.namedStyleType ?? 'NORMAL_TEXT';
        paragraphs.push({
          index: paragraphs.length,
          style,
          headingLevel: level(style),
          text: p.text,
          suggestedText: p.suggested,
          hasPendingSuggestions: p.pending > 0,
        });
      } else if (el.table) {
        const rows: Cell[][] = (el.table.tableRows ?? []).map((tr) =>
          (tr.tableCells ?? []).map((tc) => {
            const ps = (tc.content ?? []).filter((c) => c.paragraph).map((c) => paragraphOf(c.paragraph!));
            pendingSuggestions += ps.reduce((n, p) => n + p.pending, 0);
            return {
              text: ps
                .map((p) => p.text)
                .join('\n')
                .trim(),
              pending: ps.some((p) => p.pending > 0),
            };
          }),
        );
        keyedRows(rows, out, seen);
      }
    }
  };
  for (const t of tabs) visit(t);
  return { paragraphs, ...out, pendingSuggestions, comments, tabs: tabs.length };
}

/**
 * Text = the PREVIEW_WITHOUT_SUGGESTIONS response. That view hides pending suggestions, so an optional
 * SUGGESTIONS_INLINE response is parsed only to report the cells that still carry pending suggestions (its own
 * accepted text is computed the same way and never replaces the preview text). A native table of contents is not a
 * paragraph nor a table: it is never read.
 */
export function parseGoogleDoc(preview: GoogleDocJson, inline?: GoogleDocJson | null, comments = 0): ParsedDoc {
  const doc = parseOne(preview, comments);
  if (!inline) return doc;
  const i = parseOne(inline, comments);
  return { ...doc, keyedPending: i.keyedPending, pendingSuggestions: i.pendingSuggestions };
}
