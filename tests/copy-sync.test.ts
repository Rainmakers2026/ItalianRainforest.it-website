/**
 * Google Docs live copy sync — synthetic fixtures only (no network, no Google account, no real document, no real
 * dictionary written). The CLI runs on a temporary copy of a fixture site (COPY_SYNC_ROOT).
 */
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDocx, parseDocx, type DocBlock } from '../scripts/copy-sync/docx';
import { parseGoogleDoc } from '../scripts/copy-sync/gdocs';
import { buildCatalog } from '../scripts/copy-sync/catalog';
import { computeKeyedChanges, docHash } from '../scripts/copy-sync/mapping';
import { applyChanges } from '../scripts/copy-sync/apply';
import { editDictionary, encode, indexDictionary } from '../scripts/copy-sync/dictionary';
import { cloudAuthFromEnv, remoteMeta, remoteRead, RemoteError } from '../scripts/copy-sync/remote';
import { ALLOWED_FILES, DICTIONARY_FILES, MASTER_DOC_ID, isAllowedKey } from '../scripts/copy-sync/config';

/** The 7 editorial keys of the partner form approved for the copy sync (owner, 2026-12-08). */
const PARTNER_EDITORIAL = /^partnerForm\.(title|lead|organizationPlaceholder|rolePlaceholder|messagePlaceholder|successTitle|success)$/;
import realIt from '../src/lib/i18n/dictionaries/it';
import realEn from '../src/lib/i18n/dictionaries/en';

const REPO = path.resolve(__dirname, '..');

// ── fixture site ──
type Dict = Record<string, unknown>;
const faqItems = (n: number, lang: 'it' | 'en') =>
  Array.from({ length: n }, (_, i) => ({
    q: lang === 'it' ? `Domanda ${'abcdefghijklmnopqrstuvwxyz'[i]}?` : `Question ${'abcdefghijklmnopqrstuvwxyz'[i]}?`,
    a: lang === 'it' ? `Risposta ${'abcdefghijklmnopqrstuvwxyz'[i]}.` : `Answer ${'abcdefghijklmnopqrstuvwxyz'[i]}.`,
  }));
const IT: Dict = {
  meta: { description: 'Tutti gli abilitatori dell’innovazione italiana.' },
  nav: { cta: 'Vedi la mappa', ctaShort: 'Mappa' },
  hero: {
    title: 'Mappa della Rainforest',
    lead: 'Qui trovi la **mappa** aggiornata.\nSempre gratuita.',
    ctaMap: 'Naviga la mappa',
    statOrgs: 'abilitatori mappati',
  },
  what: { familyCount: '{n} player', categoriesTitle: 'Le categorie' },
  map: { title: 'Mappa', sectionLead: 'Ottieni una visione d’insieme.' },
  faq: { title: 'Domande Frequenti', items: [{ q: 'Cos’è?', a: 'Raccoglie {active} abilitatori.' }, ...faqItems(25, 'it')] },
  explorer: { search: 'Cerca' },
  lead: { consent: 'Ho letto l’{privacy}.' },
  privacy: { title: 'Informativa privacy' },
  partners: { moreText: '' },
};
const EN: Dict = {
  meta: { description: 'Every enabler of Italian innovation.' },
  nav: { cta: 'See the map', ctaShort: 'Map' },
  hero: {
    title: 'Rainforest map',
    lead: 'Here is the up-to-date **map**.\nAlways free.',
    ctaMap: 'Explore the map',
    statOrgs: 'mapped enablers',
  },
  what: { familyCount: '{n} players', categoriesTitle: 'The categories' },
  map: { title: 'Map', sectionLead: 'Get the big picture.' },
  faq: { title: 'FAQ', items: [{ q: 'What is it?', a: 'It lists {active} enablers.' }, ...faqItems(25, 'en')] },
  explorer: { search: 'Search' },
  lead: { consent: 'I have read the {privacy}.' },
  privacy: { title: 'Privacy notice' },
  partners: { moreText: 'More soon' },
};

function src(v: unknown, ind = '  '): string {
  if (typeof v === 'string') return encode(v);
  if (Array.isArray(v)) return `[\n${v.map((x) => `${ind}  ${src(x, ind + '  ')},`).join('\n')}\n${ind}]`;
  return `{\n${Object.entries(v as Dict)
    .map(([k, x]) => `${ind}${k}: ${src(x, ind + '  ')},`)
    .join('\n')}\n${ind.slice(2)}}`;
}
const dictSource = (loc: 'it' | 'en', d: Dict) =>
  loc === 'it'
    ? `// Italian copy — fixture. {placeholders} are filled with live data.\nconst it = ${src(d)};\n\nexport default it;\nexport type Dictionary = typeof it;\n`
    : `import type { Dictionary } from './it';\n\n// English copy — fixture.\nconst en: Dictionary = ${src(d)};\n\nexport default en;\n`;

function site(over: { it?: Dict; en?: Dict } = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'irf-copy-sync-'));
  for (const loc of ['it', 'en'] as const) {
    const f = path.join(root, DICTIONARY_FILES[loc]);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, dictSource(loc, over[loc] ?? (loc === 'it' ? IT : EN)), 'utf8');
  }
  // dynamic data and CRM files that must never change
  for (const [rel, body] of <[string, string][]>[
    ['data/snapshot/players.json', '[{"name":"Acme"}]'],
    ['src/lib/data/taxonomy.ts', 'export const T = 1;\n'],
    ['src/lib/supabase/client.ts', 'export {};\n'],
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}
const snapshotOf = (root: string) =>
  Object.fromEntries(
    buildCatalog(root)
      .filter((e) => e.editable)
      .map((e) => [e.id, e.text]),
  );
const fileHashes = (root: string) => {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else out[path.relative(root, p).replace(/\\/g, '/')] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(root);
  return out;
};

type CellOver = string | { text: string; ins?: string; del?: string };
const KEYS = [
  'meta.description',
  'nav.cta',
  'hero.title',
  'hero.lead',
  'hero.ctaMap',
  'map.sectionLead',
  'faq.title',
  ...Array.from({ length: 26 }, (_, i) => [`faq.items.${i}.q`, `faq.items.${i}.a`]).flat(),
];
const get = (d: Dict, p: string) => p.split('.').reduce<unknown>((o, k) => (o as Dict)[k], d) as string;
function keyedBlocks(
  over: Record<string, CellOver> = {},
  opts: { drop?: string[]; extraRows?: CellOver[][]; keys?: string[] } = {},
): DocBlock[] {
  const rows = (opts.keys ?? KEYS)
    .filter((k) => !opts.drop?.includes(k))
    .map((k) => [k, over[`it.${k}`] ?? get(IT, k), over[`en.${k}`] ?? get(EN, k)]);
  return [
    { kind: 'p', style: 'Title', text: 'Italian Rainforest — Copy del sito' },
    { kind: 'p', text: 'NOTA INTERNA: non pubblicare questo paragrafo.' },
    { kind: 'p', style: 'Heading1', text: 'Testi' },
    { kind: 'table', header: ['ID', 'Italiano', 'English'], rows: [...rows, ...(opts.extraRows ?? [])] },
  ];
}
const keyedDoc = (over: Record<string, CellOver> = {}, opts: Parameters<typeof keyedBlocks>[1] = {}, comments?: string[]) =>
  parseDocx(buildDocx(keyedBlocks(over, opts), { comments }));

function cli(root: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, ['--import', './scripts/register-ts.mjs', 'scripts/copy-sync/sync.ts', ...args], {
    cwd: REPO,
    env: {
      ...process.env,
      COPY_SYNC_ROOT: root,
      IRF_COPY_SYNC_GOOGLE_SA_KEY: '',
      IRF_COPY_SYNC_GOOGLE_ACCESS_TOKEN: '',
      IRF_COPY_SYNC_DOC_ID: '',
      GITHUB_ACTIONS: '',
      ...env,
    },
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function writeDocx(root: string, blocks: DocBlock[], name = 'doc.docx', comments?: string[]): string {
  const f = path.join(path.dirname(root), `${path.basename(root)}-${name}`);
  fs.writeFileSync(f, buildDocx(blocks, { comments }));
  return f;
}

// ───────────────────────────── reading the document ─────────────────────────────

describe('copy sync — reading the master document', () => {
  it('uses accepted text only: pending insertions excluded, pending deletions kept, comments never text', () => {
    const d = keyedDoc(
      { 'it.hero.title': { text: 'Mappa della Rainforest', ins: ' NUOVO' }, 'en.hero.title': { text: 'Rainforest', del: ' map' } },
      {},
      ['Cambiate questo titolo!'],
    );
    expect(d.keyed['it.hero.title']).toBe('Mappa della Rainforest');
    expect(d.keyed['en.hero.title']).toBe('Rainforest map');
    expect(d.keyedPending.sort()).toEqual(['en.hero.title', 'it.hero.title']);
    expect(d.comments).toBe(1);
    expect(Object.values(d.keyed).join(' ')).not.toContain('Cambiate');
  });

  it('reads a native Google Doc: every tab and child tab, PREVIEW_WITHOUT_SUGGESTIONS, Shift+Enter line breaks', () => {
    const cell = (text: string, extra: object = {}) => ({
      content: [{ paragraph: { elements: [{ textRun: { content: text, ...extra } }] } }],
    });
    const table = (rows: [string, string, string][]) => ({
      table: {
        tableRows: [
          { tableCells: [cell('ID'), cell('Italiano'), cell('English')] },
          ...rows.map((r) => ({ tableCells: r.map((t) => cell(t)) })),
        ],
      },
    });
    const doc = {
      tabs: [
        {
          documentTab: {
            body: {
              content: [
                { paragraph: { elements: [{ textRun: { content: 'Copy\n' } }], paragraphStyle: { namedStyleType: 'TITLE' } } },
                table([['hero.title', 'Titolo', 'Title']]),
              ],
            },
          },
          childTabs: [{ documentTab: { body: { content: [table([['hero.lead', 'Riga uno\u000bRiga due', 'Line one\u000bLine two']])] } } }],
        },
        {
          documentTab: {
            body: {
              content: [
                {
                  table: {
                    tableRows: [
                      { tableCells: [cell('ID'), cell('Italiano'), cell('English')] },
                      {
                        tableCells: [
                          cell('nav.cta'),
                          {
                            content: [
                              {
                                paragraph: {
                                  elements: [
                                    { textRun: { content: 'Vedi ' } },
                                    { textRun: { content: 'subito ', suggestedInsertionIds: ['s1'] } },
                                    { textRun: { content: 'la mappa', suggestedDeletionIds: ['s2'] } },
                                  ],
                                },
                              },
                            ],
                          },
                          cell('See the map'),
                        ],
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
    };
    const p = parseGoogleDoc(doc, null, 2);
    expect(p.tabs).toBe(3);
    expect(p.keyed).toEqual({
      'it.hero.title': 'Titolo',
      'en.hero.title': 'Title',
      'it.hero.lead': 'Riga uno\nRiga due',
      'en.hero.lead': 'Line one\nLine two',
      'it.nav.cta': 'Vedi la mappa',
      'en.nav.cta': 'See the map',
    });
    expect(p.keyedPending).toEqual(['it.nav.cta']);
    expect(p.comments).toBe(2);
  });

  it('reports an ID used in several rows instead of guessing which one wins', () => {
    const d = keyedDoc({}, { extraRows: [['hero.title', 'Altro titolo', 'Other title']] });
    expect(d.keyedDuplicates).toEqual(['hero.title']);
    const root = site();
    const k = computeKeyedChanges(snapshotOf(root), d.keyed, buildCatalog(root), { keyedDuplicates: d.keyedDuplicates });
    expect(k.changes).toEqual([]);
    expect(
      k.issues
        .filter((i) => i.kind === 'duplicate')
        .map((i) => i.id)
        .sort(),
    ).toEqual(['en.hero.title', 'it.hero.title']);
  });
});

// ───────────────────────────── changes and guards ─────────────────────────────

describe('copy sync — changes and guards', () => {
  const run = (
    over: Record<string, CellOver>,
    opts: Parameters<typeof keyedBlocks>[1] = {},
    kopts: Parameters<typeof computeKeyedChanges>[3] = {},
    root = site(),
  ) => {
    const d = keyedDoc(over, opts);
    return {
      root,
      d,
      ...computeKeyedChanges(snapshotOf(root), d.keyed, buildCatalog(root), {
        keyedPending: d.keyedPending,
        keyedDuplicates: d.keyedDuplicates,
        ...kopts,
      }),
    };
  };

  it('unchanged document → no change, nothing held', () => {
    const r = run({});
    expect(r.changes).toEqual([]);
    expect(r.issues.filter((i) => i.blocking)).toEqual([]);
  });

  it('title, paragraph (bold + line break), CTA and FAQ changes in both languages are proposed and applied to their keys only', () => {
    const r = run({
      'it.hero.title': 'Mappa viva della Rainforest',
      'en.hero.title': 'Living Rainforest map',
      'it.hero.lead': 'Qui trovi la **mappa** sempre aggiornata.\nGratuita.',
      'en.hero.lead': 'Here is the always up-to-date **map**.\nFree.',
      'it.nav.cta': 'Apri la mappa',
      'en.nav.cta': 'Open the map',
      'it.faq.items.0.q': 'Che cos’è Italian Rainforest?',
      'en.faq.items.0.q': 'What is Italian Rainforest?',
    });
    expect(r.changes.map((c) => c.id).sort()).toEqual([
      'en.faq.items.0.q',
      'en.hero.lead',
      'en.hero.title',
      'en.nav.cta',
      'it.faq.items.0.q',
      'it.hero.lead',
      'it.hero.title',
      'it.nav.cta',
    ]);
    const before = fileHashes(r.root);
    const res = applyChanges(r.root, r.changes, { write: true });
    expect(res.conflicts).toEqual([]);
    expect(res.files.sort()).toEqual([DICTIONARY_FILES.en, DICTIONARY_FILES.it]);
    const after = fileHashes(r.root);
    for (const f of Object.keys(before)) if (!Object.values(DICTIONARY_FILES).includes(f as never)) expect(after[f]).toBe(before[f]);
    const cat = new Map(buildCatalog(r.root).map((e) => [e.id, e.text]));
    expect(cat.get('it.hero.lead')).toBe('Qui trovi la **mappa** sempre aggiornata.\nGratuita.');
    expect(cat.get('it.nav.cta')).toBe('Apri la mappa');
    expect(cat.get('it.nav.ctaShort')).toBe('Mappa'); // same text elsewhere: untouched
    expect(cat.get('it.map.title')).toBe('Mappa');
    expect(cat.get('it.faq.items.0.a')).toBe('Raccoglie {active} abilitatori.');
  });

  it('edits by different collaborators and several updates between two syncs collapse into the final accepted state', () => {
    const root = site();
    const snap = snapshotOf(root);
    const v1 = keyedDoc({ 'it.hero.title': 'Bozza 1', 'en.hero.title': 'Draft 1' }); // collaborator A
    const v2 = keyedDoc({
      'it.hero.title': 'Titolo finale',
      'en.hero.title': 'Final title',
      'it.faq.title': 'Le domande',
      'en.faq.title': 'Questions',
    }); // A again + collaborator B, before the next sync
    expect(v1.keyed['it.hero.title']).toBe('Bozza 1');
    const k = computeKeyedChanges(snap, v2.keyed, buildCatalog(root));
    expect(Object.fromEntries(k.changes.map((c) => [c.id, c.newText]))).toEqual({
      'it.hero.title': 'Titolo finale',
      'en.hero.title': 'Final title',
      'it.faq.title': 'Le domande',
      'en.faq.title': 'Questions',
    });
  });

  it('an unaccepted suggestion is never published; once accepted it is', () => {
    const pending = run({
      'it.hero.title': { text: 'Mappa della Rainforest', ins: ' (nuova)' },
      'en.hero.title': { text: 'Rainforest map', ins: ' (new)' },
    });
    expect(pending.changes).toEqual([]);
    expect(pending.issues.some((i) => i.kind === 'pending' && !i.blocking)).toBe(true);
    const accepted = run({ 'it.hero.title': 'Mappa della Rainforest (nuova)', 'en.hero.title': 'Rainforest map (new)' });
    expect(accepted.changes.map((c) => c.newText).sort()).toEqual(['Mappa della Rainforest (nuova)', 'Rainforest map (new)']);
  });

  it('an unresolved comment changes nothing', () => {
    const root = site();
    const d = keyedDoc({}, {}, ['Proposta: cambiare il titolo in "Nuovo titolo"']);
    const k = computeKeyedChanges(snapshotOf(root), d.keyed, buildCatalog(root));
    expect(k.changes).toEqual([]);
  });

  it('an Italian-only change is held for the translation (no automatic translation), unless explicitly approved', () => {
    const r = run({ 'it.hero.title': 'Solo in italiano' });
    expect(r.changes).toEqual([]);
    expect(r.issues.find((i) => i.id === 'it.hero.title')?.kind).toBe('translation');
    const ok = run({ 'it.hero.title': 'Solo in italiano' }, {}, { allowSingleLanguage: new Set(['it.hero.title']) });
    expect(ok.changes.map((c) => c.id)).toEqual(['it.hero.title']);
  });

  it('a language whose pair is blocked by another guard waits too', () => {
    const r = run({ 'it.hero.title': 'Nuovo titolo', 'en.hero.title': '' });
    expect(r.changes).toEqual([]);
    expect(r.issues.find((i) => i.id === 'en.hero.title')?.kind).toBe('empty');
    expect(r.issues.find((i) => i.id === 'it.hero.title')?.kind).toBe('translation');
  });

  it('unmapped rows are ignored; blocked keys (forms, consents, privacy, dynamic labels, figures) are never written', () => {
    const r = run(
      {},
      {
        extraRows: [
          ['hero.nuovoTesto', 'Testo nuovo', 'New text'],
          ['lead.consent', 'Acconsento a tutto.', 'I agree to everything.'],
          ['explorer.search', 'Trova', 'Find'],
          ['what.familyCount', '820 player', '820 players'],
          ['privacy.title', 'Altro', 'Other'],
          ['hero.statOrgs', 'organizzazioni', 'organisations'],
        ],
      },
    );
    expect(r.changes).toEqual([]);
    expect(
      r.issues
        .filter((i) => i.kind === 'unmapped')
        .map((i) => i.id)
        .sort(),
    ).toEqual(['en.hero.nuovoTesto', 'it.hero.nuovoTesto']);
    expect(
      r.issues
        .filter((i) => i.kind === 'denied')
        .map((i) => i.id.slice(3))
        .sort(),
    ).toEqual([
      'explorer.search',
      'explorer.search',
      'hero.statOrgs',
      'hero.statOrgs',
      'lead.consent',
      'lead.consent',
      'privacy.title',
      'privacy.title',
      'what.familyCount',
      'what.familyCount',
    ]);
  });

  it('empty text, accidental deletion and removed rows never erase site copy', () => {
    const r = run(
      { 'it.hero.lead': '', 'en.hero.lead': '', 'it.meta.description': 'Tutti.', 'en.meta.description': 'All.' },
      { drop: ['faq.items.1.q'] },
    );
    expect(r.changes).toEqual([]);
    const kinds = Object.fromEntries(r.issues.map((i) => [i.id, i.kind]));
    expect(kinds['it.hero.lead']).toBe('empty');
    expect(kinds['it.meta.description']).toBe('shrunk');
    expect(kinds['faq.items.1.q']).toBe('removed');
  });

  it('dynamic numbers stay dynamic: placeholders must be kept, new figures are held', () => {
    const r = run({
      'it.faq.items.0.a': 'Raccoglie 820 abilitatori.',
      'en.faq.items.0.a': 'It lists 820 enablers.',
      'it.faq.items.1.a': 'Risposta b, con {active} player e 1136 enti.',
      'en.faq.items.1.a': 'Answer b, with {active} players and 1136 bodies.',
    });
    expect(r.changes).toEqual([]);
    expect(r.issues.find((i) => i.id === 'it.faq.items.0.a')?.kind).toBe('placeholder');
    expect(r.issues.find((i) => i.id === 'it.faq.items.1.a')?.kind).toBe('placeholder');
    const n = run({ 'it.faq.items.2.a': 'Risposta c: 1136 enti.', 'en.faq.items.2.a': 'Answer c: 1136 bodies.' });
    expect(n.issues.find((i) => i.id === 'it.faq.items.2.a')?.kind).toBe('numeric');
    expect(n.changes).toEqual([]);
  });

  it('markup, internal notes and placeholder text are held', () => {
    const r = run({
      'it.hero.title': 'Titolo <script>alert(1)</script>',
      'en.hero.title': 'Title',
      'it.faq.title': 'NOTA: da rivedere con il team',
      'en.faq.title': 'Note: check',
      'it.map.sectionLead': 'TODO testo',
      'en.map.sectionLead': 'TBD',
      'it.nav.cta': '**Apri la mappa',
      'en.nav.cta': 'Open the map',
    });
    const kinds = Object.fromEntries(r.issues.filter((i) => i.blocking).map((i) => [i.id, i.kind]));
    expect(kinds['it.hero.title']).toBe('unsafe');
    expect(kinds['it.faq.title']).toBe('note');
    expect(kinds['it.map.sectionLead']).toBe('incomplete');
    expect(kinds['it.nav.cta']).toBe('unsafe');
    expect(r.changes).toEqual([]);
  });

  it('email addresses and phone numbers typed into a cell are held (personal data never published automatically)', () => {
    for (const t of ['Scrivi a mario.rossi@example.com', 'Chiama +39 333 123 4567', 'Telefono 333 1234567']) {
      const r = run({ 'it.hero.title': t, 'en.hero.title': 'Same in English' });
      expect(r.changes.map((c) => c.id)).not.toContain('it.hero.title');
      expect(r.issues.find((i) => i.id === 'it.hero.title')?.kind).toBe('personal');
    }
  });

  it('a missing translation (empty on the site) can be filled in one language; emptying a text never erases it', () => {
    const root = site();
    const d = parseDocx(
      buildDocx([
        {
          kind: 'table',
          header: ['ID', 'Italiano', 'English'],
          rows: [...KEYS.map((k) => [k, get(IT, k), get(EN, k)]), ['partners.moreText', 'Nuovi partner in arrivo!', 'More soon']],
        },
      ]),
    );
    const k = computeKeyedChanges(snapshotOf(root), d.keyed, buildCatalog(root));
    expect(k.changes.map((c) => c.id)).toEqual(['it.partners.moreText']);
    expect(k.issues.filter((i) => i.blocking)).toEqual([]);
    const back = run({ 'en.partners.moreText': '' }, { extraRows: [['partners.moreText', '', '']] }, {}, root);
    expect(back.changes).toEqual([]);
  });

  it('conflict: a site text changed after the snapshot is never overwritten', () => {
    const root = site();
    const snap = snapshotOf(root);
    const f = path.join(root, DICTIONARY_FILES.it);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("'Mappa della Rainforest'", "'Titolo cambiato nel codice'"));
    const d = keyedDoc({ 'it.hero.title': 'Titolo dal documento', 'en.hero.title': 'Title from the doc' });
    const k = computeKeyedChanges(snap, d.keyed, buildCatalog(root));
    expect(k.issues.find((i) => i.id === 'it.hero.title')?.kind).toBe('conflict');
    expect(k.changes.map((c) => c.id)).not.toContain('it.hero.title');
  });

  it('apply refuses files outside the allowlist and stale values; issue details never quote document text', () => {
    const root = site();
    const res = applyChanges(
      root,
      [
        { id: 'it.x', locale: 'it', section: 'x', path: 'name', file: 'data/snapshot/players.json', oldText: 'Acme', newText: 'Hacked' },
        { id: 'it.y', locale: 'it', section: 'x', path: 'T', file: 'src/lib/data/taxonomy.ts', oldText: '1', newText: '2' },
        {
          id: 'it.z',
          locale: 'it',
          section: 'x',
          path: 'x',
          file: 'src/lib/i18n/dictionaries/../../supabase/client.ts',
          oldText: 'a',
          newText: 'b',
        },
        {
          id: 'it.hero.title',
          locale: 'it',
          section: 'hero',
          path: 'hero.title',
          file: DICTIONARY_FILES.it,
          oldText: 'Non è il testo attuale',
          newText: 'Nuovo',
        },
      ],
      { write: true },
    );
    expect(res.applied).toEqual([]);
    expect(res.conflicts).toHaveLength(4);
    expect(fs.readFileSync(path.join(root, 'data/snapshot/players.json'), 'utf8')).toBe('[{"name":"Acme"}]');
    const r = run({ 'it.hero.title': 'SEGRETO-NON-PUBBLICATO <b>', 'en.hero.title': 'x' });
    expect(JSON.stringify(r.issues)).not.toContain('SEGRETO');
  });
});

// ───────────────────────────── dictionaries and allowlist ─────────────────────────────

describe('copy sync — dictionaries and allowlist', () => {
  const flat = (d: unknown, p: string[] = [], out = new Map<string, string>()) => {
    if (typeof d === 'string') out.set(p.join('.'), d);
    else if (Array.isArray(d)) d.forEach((x, i) => flat(x, [...p, String(i)], out));
    else if (d && typeof d === 'object') for (const [k, x] of Object.entries(d)) flat(x, [...p, k], out);
    return out;
  };

  it('the source parser reads exactly the runtime dictionaries (every key, every value)', () => {
    for (const [loc, d] of [
      ['it', realIt],
      ['en', realEn],
    ] as const) {
      const idx = indexDictionary(fs.readFileSync(path.join(REPO, DICTIONARY_FILES[loc]), 'utf8'));
      const rt = flat(d);
      expect(idx.size).toBe(rt.size);
      for (const [p, v] of rt) expect(idx.get(p)?.value).toBe(v);
    }
  });

  it('an edit changes one key path and nothing else, even when the same text appears elsewhere', () => {
    const s = fs.readFileSync(path.join(REPO, DICTIONARY_FILES.it), 'utf8');
    const before = indexDictionary(s);
    const out = editDictionary(s, [{ path: 'nav.ctaShort', expected: 'Mappa', value: "Mappa ‘nuova’ e l'altra\nriga" }]);
    const after = indexDictionary(out);
    for (const [p, l] of before) expect(after.get(p)?.value).toBe(p === 'nav.ctaShort' ? "Mappa ‘nuova’ e l'altra\nriga" : l.value);
    expect(() => editDictionary(s, [{ path: 'nav.ctaShort', expected: 'Altro', value: 'x' }])).toThrow();
    expect(() => editDictionary(s, [{ path: 'nav.inesistente', expected: 'x', value: 'y' }])).toThrow();
  });

  it('the real allowlist: only the two dictionaries; forms, consents, privacy, newsletter flows, dynamic labels and figures blocked', () => {
    const cat = buildCatalog(REPO);
    const editable = cat.filter((e) => e.editable);
    expect(editable.length).toBeGreaterThan(300);
    expect(new Set(editable.map((e) => e.file))).toEqual(new Set(Object.values(DICTIONARY_FILES)));
    for (const e of editable) {
      expect(e.section).not.toMatch(/^(a11y|lead|download|explorer|newsletterConfirm|newsletterUnsubscribe|privacy)$/);
      // The 7 approved editorial texts of the partner form are the only "form" keys (docs/copy-sync-partnerForm-keys.md).
      if (!PARTNER_EDITORIAL.test(e.path))
        expect(e.path).not.toMatch(/(consent|privacy|errors|status|firstName|lastName|email|phone|form)/i);
      expect(e.path).not.toMatch(
        /^(hero\.stat|hero\.card(More|Updated)|what\.(familyCount|typesCount|share|families)|how\.focus|faq\.chartTotal|database\.(columns|pdfColumns|downloadDialog))/,
      );
      if (e.text.trim() !== '') expect(e.text).not.toMatch(/^[\s\d.,+%]*$/);
    }
    // partnerForm: exactly the 7 editorial keys in each language; labels, consents, errors, contact fields blocked.
    const partner = editable.filter((e) => e.path.startsWith('partnerForm.'));
    expect(partner.map((e) => `${e.locale}.${e.path}`).sort()).toEqual(
      ['title', 'lead', 'organizationPlaceholder', 'rolePlaceholder', 'messagePlaceholder', 'successTitle', 'success']
        .flatMap((k) => [`it.partnerForm.${k}`, `en.partnerForm.${k}`])
        .sort(),
    );
    for (const blocked of [
      'required',
      'firstName',
      'email',
      'emailPlaceholder',
      'phone',
      'phonePlaceholder',
      'privacy',
      'consent',
      'submit',
      'error',
    ])
      expect(isAllowedKey(`it.partnerForm.${blocked}`, 'Testo')).toBe(false);
    for (const f of [
      'data/snapshot/players.json',
      'src/lib/data/taxonomy.ts',
      'src/lib/data/normalize.ts',
      'public/infographic/x.png',
      'content/news/2701.json',
      'content/shortlinks.json',
      'src/lib/supabase/x.ts',
      'src/lib/integrations/guard.ts',
      'src/app/[locale]/privacy/page.tsx',
      'src/components/Footer.tsx',
    ])
      expect(ALLOWED_FILES.test(f)).toBe(false);
  });

  it('compatible with the monthly Airtable data sync: disjoint files, separate concurrency group, workflow inactive by default', () => {
    const copy = fs.readFileSync(path.join(REPO, '.github/workflows/copy-sync.yml'), 'utf8');
    const monthly = fs.readFileSync(path.join(REPO, '.github/workflows/monthly-data-sync.yml'), 'utf8');
    expect(copy).toMatch(/if: vars\.IRF_COPY_SYNC_ENABLED == 'true'/);
    expect(copy).toMatch(/group: irf-copy-sync/);
    expect(monthly).toMatch(/group: data-sync/);
    expect(copy).not.toMatch(/--prod|--force|push -f|gh pr merge|target production/i);
    expect(copy).toMatch(/--target preview/);
    // the monthly sync commits data, public/infographic, public/logos, docs; the copy sync only dictionaries + its state
    const added = /git add ([^\n]+)/.exec(copy)![1]!.split(/\s+/);
    expect(added).toEqual(['src/lib/i18n/dictionaries/it.ts', 'src/lib/i18n/dictionaries/en.ts', 'content/copy-sync']);
    for (const p of /git add ([^\n]+)/.exec(monthly)![1]!.split(/\s+/))
      expect(added.some((a) => a.startsWith(p) || p.startsWith(a))).toBe(false);
  });
});

// ───────────────────────────── Google access ─────────────────────────────

describe('copy sync — Google access (mocked, read-only)', () => {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const key = JSON.stringify({ client_email: 'irf-copy-sync@example.iam.gserviceaccount.com', private_key: privateKey });
  const calls: { url: string; method: string; scope?: string }[] = [];
  const mock =
    (handler: (url: string) => Response | Promise<Response>): typeof fetch =>
    async (input, init) => {
      const url = String(input);
      let scope: string | undefined;
      if (url.includes('oauth2')) {
        const a = new URLSearchParams(String(init?.body)).get('assertion')!;
        scope = JSON.parse(Buffer.from(a.split('.')[1] ?? '', 'base64url').toString()).scope;
      }
      calls.push({ url, method: init?.method ?? 'GET', scope });
      return handler(url);
    };
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const token = () => json({ access_token: 'ya29.test' });

  it('native Doc: read-only scopes, GET only, Docs API without suggestions and with tabs, comments counted only', async () => {
    calls.length = 0;
    const f = mock((u) => {
      if (u.includes('oauth2')) return token();
      if (u.includes('/comments')) return json({ comments: [{ resolved: false }, { resolved: true }] });
      if (u.includes('docs.googleapis.com')) return json({ tabs: [{ documentTab: { body: { content: [] } } }] });
      return json({
        id: MASTER_DOC_ID,
        name: 'Copy',
        mimeType: 'application/vnd.google-apps.document',
        modifiedTime: '2026-12-08T10:00:00Z',
      });
    });
    const { meta, token: t } = await remoteMeta(MASTER_DOC_ID, key, f);
    const doc = await remoteRead(meta, t, f);
    expect(doc.comments).toBe(1);
    expect(calls[0]?.scope).toBe('https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents.readonly');
    expect(calls.filter((c) => !c.url.includes('oauth2')).every((c) => c.method === 'GET')).toBe(true);
    const docs = calls.filter((c) => c.url.includes('docs.googleapis.com')).map((c) => c.url);
    expect(docs).toHaveLength(2); // accepted text, then a second read only to flag cells with pending suggestions
    expect(docs[0]).toContain('suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
    expect(docs[1]).toContain('suggestionsViewMode=SUGGESTIONS_INLINE');
    for (const u of docs) expect(u).toContain('includeTabsContent=true');
  });

  it('Workload Identity Federation: a short-lived access token is used as is (no key, no OAuth exchange), GET only', async () => {
    calls.length = 0;
    const seen: string[] = [];
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(String((init?.headers as Record<string, string> | undefined)?.Authorization ?? ''));
      return mock((u) => {
        if (u.includes('oauth2')) return token();
        if (u.includes('/comments')) return json({ comments: [] });
        if (u.includes('docs.googleapis.com')) return json({ tabs: [{ documentTab: { body: { content: [] } } }] });
        return json({
          id: MASTER_DOC_ID,
          name: 'Copy',
          mimeType: 'application/vnd.google-apps.document',
          modifiedTime: '2026-12-08T10:00:00Z',
        });
      })(input, init);
    }) as typeof fetch;
    const { meta, token: t } = await remoteMeta(MASTER_DOC_ID, { accessToken: 'wif-short-lived' }, f);
    expect(t).toBe('wif-short-lived');
    await remoteRead(meta, t, f);
    expect(calls.some((c) => c.url.includes('oauth2'))).toBe(false);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(seen.every((h) => h === 'Bearer wif-short-lived')).toBe(true);
    expect(() => cloudAuthFromEnv({} as NodeJS.ProcessEnv)).toThrow(/credenziale cloud mancante/);
    expect(cloudAuthFromEnv({ IRF_COPY_SYNC_GOOGLE_ACCESS_TOKEN: 'x' } as unknown as NodeJS.ProcessEnv)).toEqual({
      accessToken: 'x',
      keyJson: undefined,
    });
  });

  it('native Doc: pending suggestions are taken from the inline read, the text from the accepted read', () => {
    const cell = (text: string, extra: object = {}) => ({
      content: [{ paragraph: { elements: [{ textRun: { content: text, ...extra } }] } }],
    });
    const docOf = (it: object[]) => ({
      tabs: [
        {
          documentTab: {
            body: {
              content: [
                {
                  table: {
                    tableRows: [
                      { tableCells: [cell('ID'), cell('Italiano'), cell('English')] },
                      { tableCells: [cell('hero.title'), { content: [{ paragraph: { elements: it } }] }, cell('Title')] },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
    });
    const preview = docOf([{ textRun: { content: 'Titolo' } }]);
    const inline = docOf([{ textRun: { content: 'Titolo' } }, { textRun: { content: ' nuovo', suggestedInsertionIds: ['s1'] } }]);
    const p = parseGoogleDoc(preview, inline, 0);
    expect(p.keyed['it.hero.title']).toBe('Titolo');
    expect(p.keyedPending).toEqual(['it.hero.title']);
    expect(p.pendingSuggestions).toBeGreaterThan(0);
    expect(parseGoogleDoc(preview, null, 0).keyedPending).toEqual([]);
  });

  it('expired / revoked key, missing permission, unshared document and outages are typed errors (nothing is written)', async () => {
    const kind = async (f: typeof fetch) => {
      try {
        const { meta, token: t } = await remoteMeta(MASTER_DOC_ID, key, f);
        await remoteRead(meta, t, f);
        return 'ok';
      } catch (e) {
        return (e as RemoteError).kind;
      }
    };
    expect(await kind(mock(() => json({ error: 'invalid_grant' }, 400)))).toBe('auth');
    expect(await kind(mock((u) => (u.includes('oauth2') ? token() : json({}, 401))))).toBe('auth');
    expect(await kind(mock((u) => (u.includes('oauth2') ? token() : json({}, 403))))).toBe('permission');
    expect(await kind(mock((u) => (u.includes('oauth2') ? token() : json({}, 404))))).toBe('not_found');
    expect(await kind(mock((u) => (u.includes('oauth2') ? token() : json({}, 503))))).toBe('unreachable');
    expect(
      await kind(async () => {
        throw new TypeError('fetch failed');
      }),
    ).toBe('unreachable');
    await expect(remoteMeta(MASTER_DOC_ID, 'not json')).rejects.toMatchObject({ kind: 'auth' });
  });
});

// ───────────────────────────── CLI end to end (fixture site) ─────────────────────────────

describe('copy sync — CLI on a fixture site', () => {
  it('init → apply → idempotent rerun → rollback; snapshot and history hold only public site copy', () => {
    const root = site();
    expect(cli(root, ['init', '--write']).code).toBe(0);
    const snap0 = JSON.parse(fs.readFileSync(path.join(root, 'content/copy-sync/snapshot.json'), 'utf8'));
    expect(snap0.keyed['it.hero.title']).toBe('Mappa della Rainforest');
    expect(snap0.keyed['it.lead.consent']).toBeUndefined();
    expect(cli(root, ['init', '--write']).code).toBe(1); // never silently re-baselined

    const doc = writeDocx(
      root,
      keyedBlocks({ 'it.hero.title': 'Nuovo titolo', 'en.hero.title': 'New title', 'it.faq.title': 'Solo italiano' }),
    );
    const ghOut = path.join(path.dirname(root), `${path.basename(root)}-gh.txt`);
    const pr = path.join(path.dirname(root), `${path.basename(root)}-pr.md`);
    const iss = path.join(path.dirname(root), `${path.basename(root)}-issues.md`);
    const before = fileHashes(root);
    const dry = cli(root, ['diff', '--docx', doc]);
    expect(dry.code).toBe(0);
    expect(fileHashes(root)).toEqual(before); // dry run writes nothing

    const a = cli(root, ['apply', '--docx', doc, '--pr-body', pr, '--issues-out', iss], { GITHUB_OUTPUT: ghOut });
    expect(a.code).toBe(0);
    expect(fs.readFileSync(ghOut, 'utf8')).toMatch(/applied=2\nheld=1\n/);
    const cat = new Map(buildCatalog(root).map((e) => [e.id, e.text]));
    expect(cat.get('it.hero.title')).toBe('Nuovo titolo');
    expect(cat.get('it.faq.title')).toBe('Domande Frequenti'); // IT-only: held
    const body = fs.readFileSync(pr, 'utf8');
    expect(body).toContain('| hero | IT | `hero.title` | Mappa della Rainforest | Nuovo titolo |');
    expect(body).toContain('translation');
    expect(body).not.toContain('Solo italiano'); // held text is not quoted (public repository)
    expect(body).not.toContain('NOTA INTERNA');
    expect(fs.readFileSync(iss, 'utf8')).toContain('it.faq.title');
    const state =
      fs.readFileSync(path.join(root, 'content/copy-sync/snapshot.json'), 'utf8') +
      fs.readFileSync(path.join(root, 'content/copy-sync/history.jsonl'), 'utf8');
    expect(state).not.toContain('Solo italiano');
    expect(state).not.toContain('NOTA INTERNA');
    const changedFiles = Object.entries(fileHashes(root))
      .filter(([f, c]) => before[f] !== c)
      .map(([f]) => f)
      .sort();
    expect(changedFiles).toEqual(
      ['content/copy-sync/history.jsonl', 'content/copy-sync/snapshot.json', DICTIONARY_FILES.en, DICTIONARY_FILES.it].sort(),
    );

    // same document again (next 15-minute run, or a PR still open): nothing new applied, no duplicate change
    fs.rmSync(ghOut, { force: true });
    expect(cli(root, ['apply', '--docx', doc], { GITHUB_OUTPUT: ghOut }).code).toBe(0);
    expect(fs.readFileSync(ghOut, 'utf8')).toMatch(/applied=0/);
    const fixed = writeDocx(root, keyedBlocks({ 'it.hero.title': 'Nuovo titolo', 'en.hero.title': 'New title' }), 'doc2.docx');
    fs.rmSync(ghOut, { force: true });
    expect(cli(root, ['apply', '--docx', fixed], { GITHUB_OUTPUT: ghOut }).code).toBe(0);
    expect(fs.readFileSync(ghOut, 'utf8')).toMatch(/applied=0\nheld=0/);
    fs.rmSync(ghOut, { force: true });
    expect(cli(root, ['apply', '--docx', fixed], { GITHUB_OUTPUT: ghOut }).out).toContain('"changed": false');

    const syncId = JSON.parse(fs.readFileSync(path.join(root, 'content/copy-sync/history.jsonl'), 'utf8').split('\n')[0] ?? '{}').syncId;
    const rb = cli(root, ['rollback', '--sync', syncId, '--write']);
    expect(rb.code).toBe(0);
    expect(new Map(buildCatalog(root).map((e) => [e.id, e.text])).get('it.hero.title')).toBe('Mappa della Rainforest');
  });

  it('stops without writing: too many changes, document without ID tables, truncated read, active lock', () => {
    const root = site();
    cli(root, ['init', '--write']);
    const before = fileHashes(root);
    const many: Record<string, string> = {};
    for (let i = 1; i <= 25; i++)
      for (const l of ['it', 'en']) many[`${l}.faq.items.${i}.a`] = `Testo riscritto numero ${'abcdefghijklmnopqrstuvwxyz'[i]} / ${l}`;
    const big = cli(root, ['apply', '--docx', writeDocx(root, keyedBlocks(many), 'big.docx')]);
    expect(big.code).toBe(1);
    expect(big.err).toMatch(/fermato per sicurezza/);
    const free = cli(root, ['apply', '--docx', writeDocx(root, [{ kind: 'p', text: 'Solo testo libero' }], 'free.docx')]);
    expect(free.code).toBe(1);
    expect(free.err).toMatch(/ID \| Italiano \| English/);
    const cut = cli(root, ['apply', '--docx', writeDocx(root, keyedBlocks({}, { keys: ['hero.title', 'hero.lead'] }), 'cut.docx')]);
    expect(cut.code).toBe(1);
    expect(cut.err).toMatch(/incompleto/);
    const lockFile = path.join(os.tmpdir(), `irf-copy-sync-${Buffer.from(path.resolve(root)).toString('base64url').slice(-24)}.lock`);
    fs.writeFileSync(lockFile, '1');
    try {
      const locked = cli(root, ['apply', '--docx', writeDocx(root, keyedBlocks({ 'it.hero.title': 'A', 'en.hero.title': 'B' }), 'l.docx')]);
      expect(locked.code).toBe(1);
      expect(locked.err).toMatch(/lock attivo/);
    } finally {
      fs.rmSync(lockFile, { force: true });
    }
    expect(fileHashes(root)).toEqual(before);
  });

  it('Google unreachable or not authorised → the site is unchanged; document text never written inside the repository', () => {
    const root = site();
    cli(root, ['init', '--write']);
    const before = fileHashes(root);
    const noKey = cli(root, ['apply', '--remote']);
    expect(noKey.code).toBe(3);
    const badKey = cli(root, ['check-remote'], { IRF_COPY_SYNC_GOOGLE_SA_KEY: '{"client_email":"x"}' });
    expect(badKey.code).toBe(3);
    expect(badKey.err + badKey.out).not.toMatch(/private_key"\s*:/);
    expect(fileHashes(root)).toEqual(before);
    expect(cli(root, ['template', '--out', path.join(root, 'template.docx')]).code).toBe(1);
    expect(cli(root, ['audit', '--docx', writeDocx(root, keyedBlocks()), '--out', path.join(root, 'audit.md')]).code).toBe(1);
    expect(fs.existsSync(path.join(root, 'template.docx'))).toBe(false);
  });

  it('the master template: title, guide and index outside the tables, 100 % coverage, empty cells reported, no change on first read', () => {
    const root = site();
    cli(root, ['init', '--write']);
    const out = path.join(os.tmpdir(), `irf-template-${process.pid}.docx`);
    const r = cli(root, ['template', '--out', out, '--date', '2026-12-08']);
    expect(r.code).toBe(0);
    const info = JSON.parse(r.out);
    expect(info.title).toBe('Italian Rainforest - Master Copy Live');
    expect(info.coveredTexts).toBe(info.editableTexts);
    expect(info.coverage).toBe('100.0 %');
    expect(info.emptyCellsOnTheSite).toEqual(['it.partners.moreText']); // reported, never filled in
    const buf = fs.readFileSync(out);
    const t = parseDocx(buf);
    fs.rmSync(out, { force: true });
    const editable = buildCatalog(root).filter((e) => e.editable);
    for (const e of editable) expect(t.keyed[e.id]).toBe(e.text);
    expect(Object.keys(t.keyed).sort()).toEqual(editable.map((e) => e.id).sort());
    const text = t.paragraphs.map((p) => p.text).join('\n');
    expect(text).toContain('Guida editoriale');
    expect(text).toContain('Indice');
    expect(t.keyedDuplicates).toEqual([]);
    const k = computeKeyedChanges(snapshotOf(root), t.keyed, buildCatalog(root));
    expect(k.changes).toEqual([]);
    expect(k.issues.filter((i) => i.blocking)).toEqual([]);
    expect(docHash(t.keyed)).toMatch(/^[0-9a-f]{64}$/);

    // verify: the template matches the site; a changed cell is reported (ids only) and fails
    const tpl = path.join(path.dirname(root), `${path.basename(root)}-tpl.docx`);
    fs.writeFileSync(tpl, buf);
    const v = cli(root, ['verify', '--docx', tpl]);
    expect(v.code).toBe(0);
    expect(JSON.parse(v.out)).toMatchObject({ ok: true, differentFromSite: [], unknownIds: [], duplicates: [] });
    const changed = writeDocx(root, keyedBlocks({ 'it.hero.title': 'Altro' }), 'changed.docx');
    const v2 = cli(root, ['verify', '--docx', changed]);
    expect(v2.code).toBe(1);
    expect(JSON.parse(v2.out).differentFromSite).toContain('it.hero.title');
  });

  it('another document (--doc / IRF_COPY_SYNC_DOC_ID) is read-only: apply, init, rollback and check-remote refused', () => {
    const root = site();
    cli(root, ['init', '--write']);
    const before = fileHashes(root);
    const doc = writeDocx(root, keyedBlocks({ 'it.hero.title': 'Nuovo', 'en.hero.title': 'New' }));
    for (const a of [
      ['apply', '--docx', doc],
      ['init', '--refresh', '--write'],
      ['rollback', '--sync', 'x', '--write'],
      ['check-remote'],
    ]) {
      expect(cli(root, [...a, '--doc', 'another-document-id']).code).toBe(1);
      expect(cli(root, a, { IRF_COPY_SYNC_DOC_ID: 'another-document-id' }).code).toBe(1);
    }
    expect(fileHashes(root)).toEqual(before);
  });

  it('GitHub Actions logs carry ids only, never document or site text (public repository)', () => {
    const root = site();
    cli(root, ['init', '--write']);
    const doc = writeDocx(
      root,
      keyedBlocks({ 'it.hero.title': 'Testo riservato', 'en.hero.title': 'Reserved text', 'it.faq.title': 'Solo IT segreto' }),
    );
    const a = cli(root, ['diff', '--docx', doc], { GITHUB_ACTIONS: 'true' });
    expect(a.code).toBe(0);
    expect(a.out + a.err).toContain('it.hero.title');
    for (const t of ['Testo riservato', 'Reserved text', 'Solo IT segreto', 'Mappa della Rainforest'])
      expect(a.out + a.err).not.toContain(t);
  });
});

// the real repository is never touched by these tests
const realBefore = Object.values(DICTIONARY_FILES).map((f) => fs.readFileSync(path.join(REPO, f), 'utf8'));
afterAll(() => {
  expect(Object.values(DICTIONARY_FILES).map((f) => fs.readFileSync(path.join(REPO, f), 'utf8'))).toEqual(realBefore);
});
