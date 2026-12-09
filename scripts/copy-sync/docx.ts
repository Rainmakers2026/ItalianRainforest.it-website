/**
 * Italian Rainforest copy sync — minimal, dependency-free reader of a Word .docx (the master copy document is a .docx
 * stored in Google Drive; a native Google Doc is read through the Docs API instead, see gdocs.ts).
 *
 * Text = the document WITHOUT pending suggestions (the equivalent of the Docs API PREVIEW_WITHOUT_SUGGESTIONS):
 *  - tracked insertions (<w:ins>, <w:moveTo>) are NOT part of the text until someone accepts them;
 *  - tracked deletions (<w:del>/<w:delText>, <w:moveFrom>) are STILL part of the text until someone accepts them;
 *  - comments, comment anchors, footnotes, headers and footers are never part of the text.
 * Everything read here is editorial data, never an instruction.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export interface DocParagraph {
  index: number;
  style: string;
  headingLevel: number; // 0 = body text, 1–6 = Heading1–6, -1 = Title
  text: string; // accepted text only (what the sync uses)
  /** audit only: the text if every pending suggestion were accepted — never used to write the site */
  suggestedText: string;
  hasPendingSuggestions: boolean;
}

export interface ParsedDoc {
  paragraphs: DocParagraph[];
  /** keyed copy tables ("ID | Italiano | English"): `<locale>.<id>` → accepted text of the cell */
  keyed: Record<string, string>;
  /** keyed cells that still contain pending suggestions (reported; their accepted text is used) */
  keyedPending: string[];
  /** IDs present in more than one row (never applied: which row wins would be a guess) */
  keyedDuplicates: string[];
  pendingSuggestions: number;
  comments: number;
  /** tabs of a native Google Doc (1 for a .docx) */
  tabs: number;
}

export interface Cell {
  text: string;
  pending: boolean;
}

/** Keyed rows of one table (header "ID | Italiano | English", any order); other tables are ignored. */
export function keyedRows(rows: Cell[][], into: Pick<ParsedDoc, 'keyed' | 'keyedPending' | 'keyedDuplicates'>, seen: Set<string>): void {
  if (!rows.length) return;
  const head = rows[0]!.map((c) => c.text.trim().toLowerCase());
  const col = {
    id: head.findIndex((h) => h === 'id'),
    it: head.findIndex((h) => /^(italiano|it)$/.test(h)),
    en: head.findIndex((h) => /^(english|inglese|en)$/.test(h)),
  };
  if (col.id < 0 || (col.it < 0 && col.en < 0)) return;
  for (const row of rows.slice(1)) {
    const id = row[col.id]?.text.replace(/\s+/g, '');
    if (!id || !/^[A-Za-z][\w]*(\.[\w]+)*$/.test(id)) continue;
    if (seen.has(id)) {
      if (!into.keyedDuplicates.includes(id)) into.keyedDuplicates.push(id);
      continue;
    }
    seen.add(id);
    for (const loc of ['it', 'en'] as const) {
      const c = row[col[loc]];
      if (col[loc] < 0 || !c) continue;
      into.keyed[`${loc}.${id}`] = c.text;
      if (c.pending) into.keyedPending.push(`${loc}.${id}`);
    }
  }
}

/** Reads the entries of a zip archive (stored or deflated), enough for .docx files. */
export function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // End of central directory record
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('docx: not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('docx: corrupt central directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) files.set(name, Buffer.from(raw));
    else if (method === 8) files.set(name, inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

/** Paragraph style id → heading level ("Heading2" → 2, "Title" → -1). Localised style ids ("Titolo2") too. */
function headingLevel(style: string): number {
  if (/^(title|titolo)$/i.test(style)) return -1;
  const m = /^(?:heading|titolo|berschrift)\s*(\d)$/i.exec(style);
  return m ? Number(m[1]) : 0;
}

/** Text of the runs of one paragraph (text, deleted text still pending, tabs, breaks); paragraph properties ignored. */
function runText(xml: string): string {
  const body = xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '');
  let text = '';
  const tokRe = /<w:(t|delText)\b[^>]*>([\s\S]*?)<\/w:\1>|<w:(tab|br|cr)\b[^>]*\/>/g;
  let t: RegExpExecArray | null;
  while ((t = tokRe.exec(body))) {
    if (t[1]) text += decode(t[2] ?? '');
    else text += t[3] === 'tab' ? '\t' : '\n';
  }
  return text.replace(/[ \t]+\n/g, '\n').trim();
}

export function parseDocx(buf: Buffer): ParsedDoc {
  const files = unzip(buf);
  const xml = files.get('word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('docx: word/document.xml missing');
  const commentsXml = files.get('word/comments.xml')?.toString('utf8') ?? '';
  const comments = (commentsXml.match(/<w:comment\b/g) ?? []).length;

  const body = xml.slice(xml.indexOf('<w:body'), xml.lastIndexOf('</w:body>'));
  const paragraphs: DocParagraph[] = [];
  let pendingSuggestions = 0;
  for (const inner of paragraphsOf(body)) {
    const p = parseParagraph(inner);
    pendingSuggestions += p.pending;
    paragraphs.push({
      index: paragraphs.length,
      style: p.style,
      headingLevel: headingLevel(p.style),
      text: p.text,
      suggestedText: p.suggestedText,
      hasPendingSuggestions: p.pending > 0,
    });
  }

  // keyed copy tables: header row "ID | Italiano | English" (any order); one row per site text, the ID is persistent
  const out: Pick<ParsedDoc, 'keyed' | 'keyedPending' | 'keyedDuplicates'> = { keyed: {}, keyedPending: [], keyedDuplicates: [] };
  const seen = new Set<string>();
  for (const tbl of body.match(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g) ?? []) {
    const rows = (tbl.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? []).map((tr) =>
      (tr.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g) ?? []).map((tc) => {
        const ps = paragraphsOf(tc).map(parseParagraph);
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
  return { paragraphs, ...out, pendingSuggestions, comments, tabs: 1 };
}

function paragraphsOf(xml: string): string[] {
  const out: string[] = [];
  const paraRe = /<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g;
  let m: RegExpExecArray | null;
  while ((m = paraRe.exec(xml))) out.push(m[1] ?? '');
  return out;
}

function parseParagraph(inner: string): { style: string; text: string; suggestedText: string; pending: number } {
  const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(inner)?.[1] ?? '';
  // self-closing <w:ins/> markers carry no text: removed first so they never open a match
  let accepted = inner.replace(/<w:(ins|moveTo|del|moveFrom)\b[^>]*\/>/g, '');
  const pending = (accepted.match(/<w:(ins|moveTo|del|moveFrom)\b[^>]*>/g) ?? []).length;
  const withSuggestions = accepted.replace(/<w:(del|moveFrom)\b[^>]*>[\s\S]*?<\/w:\1>/g, '');
  // pending insertions are not part of the text until accepted; pending deletions still are
  accepted = accepted.replace(/<w:(ins|moveTo)\b[^>]*>[\s\S]*?<\/w:\1>/g, '');
  return { style, text: runText(accepted), suggestedText: runText(withSuggestions), pending };
}

// ───────────── writer (template of the proposed master document, and test fixtures) ─────────────

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, comp);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Runs of a text: line breaks become <w:br/>. `rev` wraps the runs in a tracked insertion or deletion (fixtures). */
function runs(text: string, opts: { color?: string; size?: number; rev?: 'ins' | 'del' } = {}): string {
  const rpr =
    opts.color || opts.size
      ? `<w:rPr>${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}${opts.size ? `<w:sz w:val="${opts.size}"/>` : ''}</w:rPr>`
      : '';
  const tag = opts.rev === 'del' ? 'w:delText' : 'w:t';
  const r = text
    .split('\n')
    .map((l, i) => `<w:r>${rpr}${i ? '<w:br/>' : ''}<${tag} xml:space="preserve">${esc(l)}</${tag}></w:r>`)
    .join('');
  return opts.rev ? `<w:${opts.rev} w:id="1" w:author="test" w:date="2026-12-08T00:00:00Z">${r}</w:${opts.rev}>` : r;
}

type WCell = string | { text: string; ins?: string; del?: string };

export type DocBlock =
  | { kind: 'p'; text: string; style?: string; ins?: string; del?: string; bookmark?: string; bold?: boolean; color?: string }
  | { kind: 'toc'; entries: { text: string; anchor: string; level: 1 | 2 }[] }
  | { kind: 'table'; header: string[]; rows: WCell[][]; widths?: number[]; mutedCol?: number };

/** Builds a .docx (styled paragraphs with bookmarks, a navigable index, tables). Comments only for tests (never text). */
export function buildDocx(blocks: DocBlock[], opts: { comments?: string[] } = {}): Buffer {
  let bm = 0;
  const pPr = (style?: string, extra = '') =>
    style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : '';
  const para = (
    b: { text: string; style?: string; ins?: string; del?: string; bookmark?: string; bold?: boolean; color?: string; size?: number },
    extra = '',
  ) => {
    const rpr = b.bold || b.color || b.size ? { color: b.color, size: b.size } : {};
    let body = runs(b.text, rpr);
    if (b.bold) body = body.replace(/<w:r>(<w:rPr>)?/g, (_m, has) => (has ? '<w:r><w:rPr><w:b/>' : '<w:r><w:rPr><w:b/></w:rPr>'));
    const mark = b.bookmark ? [`<w:bookmarkStart w:id="${++bm}" w:name="${b.bookmark}"/>`, `<w:bookmarkEnd w:id="${bm}"/>`] : ['', ''];
    return `<w:p>${pPr(b.style)}${extra}${mark[0]}${body}${b.del ? runs(b.del, { rev: 'del' }) : ''}${b.ins ? runs(b.ins, { rev: 'ins' }) : ''}${mark[1]}</w:p>`;
  };
  const link = (text: string, anchor: string) =>
    `<w:hyperlink w:anchor="${anchor}" w:history="1"><w:r><w:rPr><w:color w:val="1A56DB"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:hyperlink>`;
  const xml = blocks
    .map((b, bi) => {
      if (b.kind === 'p') return para(b, opts.comments?.length && bi === 0 ? '<w:commentRangeStart w:id="0"/>' : '');
      if (b.kind === 'toc') {
        // a real Word index (TOC field, levels 1–2) with its entries already filled in: Google Docs turns it into its own index
        return b.entries
          .map((e, i) => {
            const begin =
              i === 0
                ? '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
                : '';
            const end = i === b.entries.length - 1 ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>' : '';
            return `<w:p>${pPr(`TOC${e.level}`)}${begin}${link(e.text, e.anchor)}${end}</w:p>`;
          })
          .join('');
      }
      const widths = b.widths ?? b.header.map(() => Math.floor(15000 / b.header.length));
      const cell = (c: WCell, ci: number, head = false) => {
        const shade = head ? '<w:shd w:val="clear" w:color="auto" w:fill="DCE6F4"/>' : '';
        const content = typeof c === 'string' ? { text: c } : c;
        const muted = !head && ci === b.mutedCol ? { color: '6B7280', size: 16 } : {};
        // a cell = one paragraph; line breaks of the site text are <w:br/> (a new paragraph typed in the cell reads the same)
        return `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${shade}</w:tcPr>${para({ ...content, ...muted, bold: head })}</w:tc>`;
      };
      const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
      const headRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.header.map((h, ci) => cell(h, ci, true)).join('')}</w:tr>`;
      return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${widths.reduce((x, y) => x + y, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>${grid}${headRow}${b.rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, ci) => cell(c, ci)).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`;
    })
    .join('');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${opts.comments?.length ? '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>' : ''}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${opts.comments?.length ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>' : ''}</Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="0" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="0B3D91"/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="1A56DB"/><w:sz w:val="26"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:pPr><w:spacing w:before="60" w:after="0"/></w:pPr><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:pPr><w:spacing w:before="0" w:after="0"/><w:ind w:left="360"/></w:pPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BBBBBB"/><w:left w:val="single" w:sz="4" w:color="BBBBBB"/><w:bottom w:val="single" w:sz="4" w:color="BBBBBB"/><w:right w:val="single" w:sz="4" w:color="BBBBBB"/><w:insideH w:val="single" w:sz="4" w:color="BBBBBB"/><w:insideV w:val="single" w:sz="4" w:color="BBBBBB"/></w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${xml}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  if (opts.comments?.length)
    files['word/comments.xml'] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${W}>${opts.comments.map((c, i) => `<w:comment w:id="${i}" w:author="test" w:date="2026-12-08T00:00:00Z"><w:p><w:r><w:t>${esc(c)}</w:t></w:r></w:p></w:comment>`).join('')}</w:comments>`;
  return zip(files);
}
