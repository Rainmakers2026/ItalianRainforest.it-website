/**
 * Italian Rainforest — Google Docs live copy sync (docs/google-docs-copy-sync.md). `npm run copy:sync -- <command>`
 *
 *   status                                     snapshot, last syncs, editable keys
 *   protections                                allowlist summary (files, editable / blocked keys)
 *   check-access   [--remote]                  can the document be read? (metadata and counts only, no text)
 *   check-remote                               cloud, cheap: has the document changed since the snapshot?
 *   verify|mapping [source] [--doc <id>]       keyed document vs site: ID integrity, coverage, differences, pending
 *   audit          [source] --out <file.md>    free-form comparison document ↔ site (written OUTSIDE the repository)
 *   template       --out <file.docx>           "Italian Rainforest - Master Copy Live" from the CURRENT site copy (outside repo)
 *   init           [--write]                   approved baseline = current site copy (no document text stored)
 *   diff           [source]                    dry run: what would change, what is held and why
 *   apply          [source] [--pr-body f] [--issues-out f] [--allow-single-language id,..] [--allow-numeric id,..]
 *   rollback       --sync <id> [--write]
 *
 *   source = --local (default: global read-only reader) | --remote (service account) | --docx <f> | --gdoc-json <f>
 *   --doc <id> (or IRF_COPY_SYNC_DOC_ID): READ-ONLY check of another document (e.g. the new master before its
 *   registration); refused by apply / check-remote / init — only the registered MASTER_DOC_ID can change the site.
 *
 * Writes only: the two dictionaries (allowlisted keys) and its own state in content/copy-sync/.
 * Never: the Google document (read-only scopes), components, data, snapshot of players, CRM, legal texts, numbers.
 * If the document cannot be read, nothing changes (the site keeps its last valid copy).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCatalog, norm, type CatalogEntry } from './catalog';
import { ALLOWED_FILES, LIMITS, MASTER_DOC_ID, STATE_DIR } from './config';
import { parseDocx, type ParsedDoc } from './docx';
import { parseGoogleDoc, type GoogleDocJson } from './gdocs';
import { computeKeyedChanges, docHash, type Change, type Issue, type Snapshot } from './mapping';
import { applyChanges } from './apply';
import { cloudAuthFromEnv, localRead, remoteMeta, remoteRead, RemoteError } from './remote';
import { MASTER_TITLE, templateDocx } from './template';

const ROOT = path.resolve(process.env.COPY_SYNC_ROOT ?? process.cwd());
const STATE = path.join(ROOT, STATE_DIR);
const SNAP = path.join(STATE, 'snapshot.json');
const HISTORY = path.join(STATE, 'history.jsonl');

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
/** read-only check of another document: --doc <id> or IRF_COPY_SYNC_DOC_ID (never used to write the site) */
const DOC_ID = opt('doc') || process.env.IRF_COPY_SYNC_DOC_ID || MASTER_DOC_ID;
const OVERRIDE = DOC_ID !== MASTER_DOC_ID;
const DOC_URL = `https://docs.google.com/document/d/${DOC_ID}/edit`;
/** GitHub Actions logs are public: only ids and counts, never texts */
const CI = process.env.GITHUB_ACTIONS === 'true';
const list = (n: string) =>
  new Set(
    (opt(n) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
const out = (o: unknown) => console.log(JSON.stringify(o, null, 1));
const ghOutput = (kv: Record<string, string | number>) => {
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(kv)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(''),
    );
};

interface Loaded extends ParsedDoc {
  modifiedTime: string | null;
  md5: string | null;
  version: string | null;
  mimeType: string | null;
  source: string;
}

async function loadDoc(): Promise<Loaded> {
  const file = opt('docx');
  if (file)
    return {
      ...parseDocx(fs.readFileSync(file)),
      modifiedTime: opt('modified') ?? null,
      md5: null,
      version: null,
      mimeType: 'docx',
      source: `file ${path.basename(file)}`,
    };
  const json = opt('gdoc-json');
  if (json)
    return {
      ...parseGoogleDoc(JSON.parse(fs.readFileSync(json, 'utf8')) as GoogleDocJson),
      modifiedTime: opt('modified') ?? null,
      md5: null,
      version: null,
      mimeType: 'gdoc',
      source: `file ${path.basename(json)}`,
    };
  if (flag('remote')) {
    const { meta, token } = await remoteMeta(DOC_ID, cloudAuthFromEnv());
    const d = await remoteRead(meta, token);
    return {
      ...d,
      modifiedTime: meta.modifiedTime,
      md5: meta.md5Checksum,
      version: meta.version,
      mimeType: meta.mimeType,
      source: 'Google (service account)',
    };
  }
  const { doc, meta } = localRead(DOC_ID);
  return {
    ...doc,
    modifiedTime: meta.modifiedTime ?? null,
    md5: meta.md5Checksum ?? null,
    version: meta.version ?? null,
    mimeType: meta.mimeType ?? null,
    source: 'Google (lettore locale)',
  };
}

const readSnap = (): Snapshot | null => (fs.existsSync(SNAP) ? (JSON.parse(fs.readFileSync(SNAP, 'utf8')) as Snapshot) : null);
const writeSnap = (s: Snapshot) => {
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(SNAP, JSON.stringify(s, null, 1) + '\n', 'utf8');
};
const readHistory = () =>
  fs.existsSync(HISTORY)
    ? fs
        .readFileSync(HISTORY, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];

/** One run at a time on this machine (the cloud workflow has its own concurrency group). */
function lock(): () => void {
  const f = path.join(os.tmpdir(), `irf-copy-sync-${Buffer.from(ROOT).toString('base64url').slice(-24)}.lock`);
  try {
    const fd = fs.openSync(f, 'wx');
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
  } catch {
    const age = Date.now() - fs.statSync(f).mtimeMs;
    if (age < 10 * 60_000) throw new Error('un’altra sincronizzazione è in corso (lock attivo)');
    fs.writeFileSync(f, String(process.pid)); // stale lock (> 10 min)
  }
  return () => fs.rmSync(f, { force: true });
}

/** Files containing document text (audit, template) never go inside the repository: it is public. */
function outsideRepo(file: string | undefined, what: string): string {
  if (!file) throw new Error(`--out <file> obbligatorio per ${what}`);
  const abs = path.resolve(file);
  const rel = path.relative(ROOT, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel))
    throw new Error(
      `${what}: il file contiene testo del documento e il repository è pubblico — scegliere una cartella fuori dal repository`,
    );
  return abs;
}

const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ⏎ ');

function similarity(a: string, b: string): number {
  const ta = new Set(
    norm(a)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2),
  );
  const tb = new Set(
    norm(b)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2),
  );
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / Math.max(ta.size, tb.size);
}

/** Free-form audit (the current document has no ID tables): identical, similar and unmatched paragraphs. */
function audit(doc: Loaded, catalog: CatalogEntry[]): string {
  const site = catalog.filter((e) => e.text.trim().length > 2);
  const L: string[] = [];
  const identical: string[] = [];
  const similar: string[] = [];
  const unmatched: string[] = [];
  const seenIds = new Set<string>();
  for (const p of doc.paragraphs) {
    const t = p.text.trim();
    if (t.length < 3) continue;
    const exact = site.filter((e) => norm(e.text) === norm(t));
    if (exact.length) {
      exact.forEach((e) => seenIds.add(e.id));
      identical.push(`| ${p.index} | ${exact.map((e) => `\`${e.id}\``).join(', ')} | ${clip(t, 100)} |`);
      continue;
    }
    let best: CatalogEntry | null = null;
    let score = 0;
    for (const e of site) {
      const sc = Math.max(similarity(t, e.text), similarity(p.suggestedText, e.text));
      if (sc > score) [best, score] = [e, sc];
    }
    if (best && score >= 0.45) {
      seenIds.add(best.id);
      similar.push(
        `| ${p.index} | \`${best.id}\`${best.editable ? '' : ' 🔒'} | ${score.toFixed(2)} | ${clip(best.text)} | ${clip(t)} |${p.hasPendingSuggestions ? ` ${clip(p.suggestedText)}` : ''} |`,
      );
    } else unmatched.push(`| ${p.index} | ${p.headingLevel ? `H${p.headingLevel}` : ''} | ${clip(t, 200)} |`);
  }
  const editable = catalog.filter((e) => e.editable);
  const missing = editable.filter((e) => !seenIds.has(e.id));
  L.push(
    `# Audit copy sync Italian Rainforest — ${new Date().toISOString().slice(0, 16)}Z`,
    '',
    `Documento: ${DOC_URL} · fonte: ${doc.source} · formato: ${doc.mimeType ?? 'n/d'} · ultima modifica: ${doc.modifiedTime ?? 'n/d'}`,
    '',
    '| Indicatore | Valore |',
    '|---|---|',
    `| Schede (tab) | ${doc.tabs} |`,
    `| Paragrafi non vuoti | ${doc.paragraphs.filter((p) => p.text).length} |`,
    `| Righe ID (formato a chiavi) | ${Object.keys(doc.keyed).length} |`,
    `| Suggerimenti in sospeso | ${doc.pendingSuggestions} |`,
    `| Commenti aperti | ${doc.comments < 0 ? 'n/d' : doc.comments} |`,
    `| Paragrafi identici a un testo del sito | ${identical.length} |`,
    `| Paragrafi simili (differenze) | ${similar.length} |`,
    `| Paragrafi senza corrispondenza | ${unmatched.length} |`,
    `| Chiavi modificabili del sito | ${editable.length} (senza corrispondenza nel documento: ${missing.length}) |`,
    '',
    '## Differenze (testo accettato del documento ≠ sito) — NON applicate',
    '',
    '🔒 = chiave fuori dalla allowlist (non sincronizzabile).',
    '',
    '| § | Chiave probabile | Somiglianza | Sito | Documento (accettato) | Con suggerimenti |',
    '|---|---|---|---|---|---|',
    ...similar,
    '',
    '## Paragrafi senza corrispondenza (note, etichette, dati, testi non presenti sul sito)',
    '',
    '| § | Stile | Testo |',
    '|---|---|---|',
    ...unmatched,
    '',
    '## Paragrafi identici al sito',
    '',
    '| § | Chiavi | Testo |',
    '|---|---|---|',
    ...identical,
    '',
    `## Chiavi modificabili del sito senza corrispondenza nel documento: ${missing.length}`,
    '',
    ...missing.map((e) => `- \`${e.id}\` — ${clip(e.text, 120)}`),
  );
  return L.join('\n') + '\n';
}

function prBody(
  doc: Loaded,
  applied: Change[],
  issues: Issue[],
  conflicts: { change: Change; reason: string }[],
  syncId: string,
  files: string[],
): string {
  const blocking = [
    ...issues.filter((i) => i.blocking).map((i) => `- **${i.kind}** \`${i.id}\` — ${i.detail}`),
    ...conflicts.map((c) => `- **conflict** \`${c.change.id}\` — ${c.reason}`),
  ];
  const notes = issues.filter((i) => !i.blocking).map((i) => `- ${i.kind} \`${i.id}\` — ${i.detail}`);
  const o = [
    '## Aggiornamento copy dal documento master',
    '',
    `- Documento: ${DOC_URL}`,
    `- Ultima modifica del documento: ${doc.modifiedTime ?? 'n/d'}`,
    `- Rilevato il: ${new Date().toISOString()}`,
    `- Sincronizzazione: \`${syncId}\``,
    `- File modificati: ${files.map((f) => `\`${f}\``).join(', ') || 'nessuno'}`,
    '- Preview: _vedi il commento del workflow_',
    '- Test: _vedi sotto e i controlli della PR_',
    '',
    '| Sezione | Lingua | Chiave | Testo attuale | Nuovo testo |',
    '|---|---|---|---|---|',
    ...applied.map(
      (c) => `| ${c.section} | ${c.locale.toUpperCase()} | \`${c.path}\` | ${clip(c.oldText, 400)} | ${clip(c.newText, 400)} |`,
    ),
  ];
  if (blocking.length) o.push('', '### In attesa (non applicato)', '', ...blocking);
  if (notes.length) o.push('', '<details><summary>Note</summary>', '', ...notes.slice(0, 200), '', '</details>');
  o.push(
    '',
    'Approvare = **Merge** di questa PR (anche da smartphone). Nessun merge automatico; la pubblicazione segue la procedura di rilascio (docs/production-release.md).',
  );
  return o.join('\n') + '\n';
}

function issuesBody(doc: Loaded, issues: Issue[], hash: string): string {
  return (
    [
      '## Modifiche del documento master in attesa',
      '',
      `- Documento: ${DOC_URL}`,
      `- Ultima modifica: ${doc.modifiedTime ?? 'n/d'} · rilevato il ${new Date().toISOString()}`,
      `- Stato del documento: \`${hash.slice(0, 16)}\``,
      '',
      ...issues.filter((i) => i.blocking).map((i) => `- **${i.kind}** \`${i.id}\` — ${i.detail}`),
      '',
      'Nessun testo è stato pubblicato. Correggere il documento (o approvare esplicitamente) e la sincronizzazione successiva riprova.',
    ].join('\n') + '\n'
  );
}

async function main() {
  const catalog = buildCatalog(ROOT);
  const editable = catalog.filter((e) => e.editable);

  if (cmd === 'status') {
    const s = readSnap();
    const hist = readHistory();
    return out({
      masterDoc: DOC_URL,
      snapshot: s
        ? {
            approvedAt: s.approvedAt,
            docModifiedTime: s.docModifiedTime,
            keys: Object.keys(s.keyed).length,
            docHash: s.docHash.slice(0, 16),
          }
        : null,
      syncs: hist.length,
      last: hist.at(-1) ? { syncId: hist.at(-1).syncId, at: hist.at(-1).at, changes: hist.at(-1).changes.length } : null,
      editableKeys: editable.length,
      blockedKeys: catalog.length - editable.length,
    });
  }
  if (cmd === 'protections') {
    return out({
      writableFiles: String(ALLOWED_FILES),
      stateDir: STATE_DIR,
      editableKeys: editable.length,
      blockedKeys: catalog.length - editable.length,
      editableSections: [...new Set(editable.map((e) => e.section))],
      blockedSections: [...new Set(catalog.filter((e) => !e.editable).map((e) => e.section))].filter(
        (s) => !editable.some((e) => e.section === s),
      ),
      limits: LIMITS,
      neverWritten: [
        'src/lib/data/**',
        'data/**',
        'public/**',
        'supabase/**',
        'src/lib/supabase/**',
        'src/lib/integrations/**',
        'content/news/**',
        'content/shortlinks.json',
        'components',
        'Google Doc',
      ],
    });
  }
  if (cmd === 'rollback') {
    const id = opt('sync');
    const rec = readHistory().find((r: { syncId: string }) => r.syncId === id);
    if (!rec) throw new Error(`sincronizzazione ${id} non trovata in history.jsonl`);
    const reverse: Change[] = (rec.changes as Change[]).map((c) => ({ ...c, oldText: c.newText, newText: c.oldText }));
    const r = applyChanges(ROOT, reverse, { write: flag('write') });
    out({
      rollback: id,
      write: flag('write'),
      restored: r.applied.map((c) => c.id),
      conflicts: r.conflicts.map((c) => `${c.change.id}: ${c.reason}`),
    });
    if (flag('write') && r.applied.length) {
      const s = readSnap();
      if (s) {
        for (const c of r.applied) s.keyed[c.id] = c.newText;
        writeSnap(s);
      }
      fs.appendFileSync(
        HISTORY,
        JSON.stringify({ syncId: `rollback-${id}-${Date.now()}`, at: new Date().toISOString(), rollbackOf: id, changes: r.applied }) + '\n',
      );
    }
    if (r.conflicts.length) process.exitCode = 1;
    return;
  }
  if (OVERRIDE && ['apply', 'check-remote', 'init', 'rollback'].includes(cmd ?? ''))
    throw new Error(
      `--doc ${DOC_ID}: documento non registrato — solo verifiche in lettura finché il nuovo ID non è approvato e registrato in config.ts`,
    );
  if (cmd === 'check-remote' || (cmd === 'check-access' && flag('remote'))) {
    const { meta } = await remoteMeta(DOC_ID, cloudAuthFromEnv());
    const s = readSnap();
    const changed =
      !s ||
      meta.modifiedTime !== s.docModifiedTime ||
      (meta.md5Checksum !== null && meta.md5Checksum !== s.docMd5) ||
      (meta.version !== null && meta.version !== s.docVersion);
    out({ access: 'ok', mimeType: meta.mimeType, modifiedTime: meta.modifiedTime, changed });
    ghOutput({ changed: String(changed) });
    return;
  }
  if (cmd === 'template') {
    const file = outsideRepo(opt('out'), 'template');
    const t = templateDocx(catalog, opt('date') ?? new Date().toISOString().slice(0, 10));
    fs.writeFileSync(file, t.buf);
    return out({
      out: file,
      title: MASTER_TITLE,
      rows: t.rows,
      coveredTexts: t.covered,
      editableTexts: t.editable,
      coverage: `${((t.covered / t.editable) * 100).toFixed(1)} %`,
      emptyCellsOnTheSite: t.emptyCells,
      bytes: t.buf.length,
    });
  }
  if (cmd === 'init') {
    const prev = readSnap();
    if (prev && !flag('refresh'))
      throw new Error('snapshot già presente: usare "init --refresh --write" solo per riallineare la base al sito (con approvazione)');
    const snap: Snapshot = {
      version: 2,
      docId: MASTER_DOC_ID,
      docModifiedTime: null,
      docMd5: null,
      docVersion: null,
      docHash: '',
      approvedAt: new Date().toISOString(),
      keyed: Object.fromEntries(editable.map((e) => [e.id, e.text])),
    };
    out({
      write: flag('write'),
      keys: Object.keys(snap.keyed).length,
      note: 'base approvata = copy attuale del sito; nessun testo del documento salvato',
    });
    if (flag('write')) writeSnap(snap);
    return;
  }

  const unlock = lock();
  try {
    const doc = await loadDoc();
    if (cmd === 'check-access') {
      return out({
        access: 'ok',
        source: doc.source,
        mimeType: doc.mimeType,
        modifiedTime: doc.modifiedTime,
        tabs: doc.tabs,
        paragraphs: doc.paragraphs.filter((p) => p.text).length,
        keyedRows: Object.keys(doc.keyed).length / 2,
        pendingSuggestions: doc.pendingSuggestions,
        openComments: doc.comments,
      });
    }
    if (cmd === 'audit') {
      const file = outsideRepo(opt('out'), 'audit');
      fs.writeFileSync(file, audit(doc, catalog), 'utf8');
      return out({ out: file, paragraphs: doc.paragraphs.length, keyedRows: Object.keys(doc.keyed).length });
    }
    const ids = Object.keys(doc.keyed);
    if (cmd === 'mapping' || cmd === 'verify') {
      const byId = new Map(catalog.map((e) => [e.id, e]));
      const unknownIds = ids.filter((id) => !byId.has(id));
      const blockedIds = ids.filter((id) => byId.has(id) && !byId.get(id)!.editable);
      const missing = editable.filter((e) => !(e.id in doc.keyed)).map((e) => e.id);
      const different = ids.filter((id) => byId.get(id)?.editable && byId.get(id)!.text !== doc.keyed[id]);
      const covered = editable.length - missing.length;
      const ok =
        ids.length > 0 && !unknownIds.length && !blockedIds.length && !missing.length && !doc.keyedDuplicates.length && !different.length;
      out({
        document: opt('docx') || opt('gdoc-json') ? doc.source : DOC_URL,
        registered: !OVERRIDE,
        format: doc.mimeType,
        tabs: doc.tabs,
        keyedCells: ids.length,
        coverage: `${covered}/${editable.length} (${editable.length ? ((covered / editable.length) * 100).toFixed(1) : '0'} %)`,
        identicalToSite: ids.length - different.length - unknownIds.length - blockedIds.length,
        differentFromSite: different,
        editableMissingFromDoc: missing,
        unknownIds,
        blockedIds,
        duplicates: doc.keyedDuplicates,
        pendingSuggestionCells: doc.keyedPending,
        pendingSuggestions: doc.pendingSuggestions,
        openComments: doc.comments,
        ok,
      });
      if (cmd === 'verify' && !ok) process.exitCode = 1;
      return;
    }
    if (cmd !== 'diff' && cmd !== 'apply') throw new Error(`comando sconosciuto: ${cmd ?? '(nessuno)'}`);

    const snap = readSnap();
    if (!snap) throw new Error('nessuno snapshot approvato: eseguire prima "init --write"');
    if (!ids.length)
      throw new RemoteError(
        'il documento non contiene tabelle "ID | Italiano | English": formato a chiavi non ancora adottato, nessuna modifica',
        'format',
      );
    const snapIds = Object.keys(snap.keyed).length;
    if (ids.length < snapIds * LIMITS.minRowsRatio)
      throw new RemoteError(`documento letto in modo incompleto (${ids.length} celle su ${snapIds}): nessuna modifica`, 'format');
    const hash = docHash(doc.keyed);
    if (hash === snap.docHash) {
      out({ changed: false, reason: 'documento invariato rispetto all’ultima sincronizzazione' });
      ghOutput({ applied: 0, held: 0 });
      return;
    }
    const k = computeKeyedChanges(snap.keyed, doc.keyed, catalog, {
      allowSingleLanguage: list('allow-single-language'),
      allowNumeric: list('allow-numeric'),
      keyedPending: doc.keyedPending,
      keyedDuplicates: doc.keyedDuplicates,
    });
    if (k.changes.length > LIMITS.maxChangesPerRun)
      throw new Error(
        `${k.changes.length} modifiche in una volta (> ${LIMITS.maxChangesPerRun}): fermato per sicurezza, serve una verifica manuale`,
      );
    const res = applyChanges(ROOT, k.changes, { write: cmd === 'apply' });
    const syncId = `sync-${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`;
    const blocking = k.issues.filter((i) => i.blocking).length + res.conflicts.length;
    out({
      cmd,
      syncId,
      source: doc.source,
      docModifiedTime: doc.modifiedTime,
      applied: res.applied.map((c) => (CI ? c.id : { id: c.id, old: clip(c.oldText, 80), new: clip(c.newText, 80) })),
      conflicts: res.conflicts.map((c) => `${c.change.id}: ${c.reason}`),
      held: k.issues.filter((i) => i.blocking).map((i) => (CI ? `${i.kind}: ${i.id}` : `${i.kind}: ${i.id} — ${i.detail}`)),
      notes: k.issues.filter((i) => !i.blocking).length,
      files: res.files,
    });
    if (cmd === 'apply') {
      // approved state = previous snapshot + the changes actually written (held cells keep their approved value)
      const keyed = { ...Object.fromEntries(editable.map((e) => [e.id, e.text])), ...snap.keyed };
      for (const c of res.applied) keyed[c.id] = c.newText;
      writeSnap({
        version: 2,
        docId: MASTER_DOC_ID,
        docModifiedTime: doc.modifiedTime,
        docMd5: doc.md5,
        docVersion: doc.version,
        // a held change must be detected again at the next run: the stored hash marks the state as not fully processed
        docHash: blocking ? `held-${hash}` : hash,
        approvedAt: new Date().toISOString(),
        keyed,
      });
      if (res.applied.length)
        fs.appendFileSync(
          HISTORY,
          JSON.stringify({ syncId, at: new Date().toISOString(), docModifiedTime: doc.modifiedTime, changes: res.applied }) + '\n',
        );
      const body = opt('pr-body');
      if (body) fs.writeFileSync(body, prBody(doc, res.applied, k.issues, res.conflicts, syncId, res.files), 'utf8');
      const ib = opt('issues-out');
      if (ib && blocking)
        fs.writeFileSync(
          ib,
          issuesBody(
            doc,
            [...k.issues, ...res.conflicts.map((c): Issue => ({ kind: 'conflict', id: c.change.id, detail: c.reason, blocking: true }))],
            hash,
          ),
          'utf8',
        );
      ghOutput({ applied: res.applied.length, held: blocking, sync_id: syncId, doc_hash: hash.slice(0, 16) });
    }
  } finally {
    unlock();
  }
}

main().catch((e) => {
  const kind = e instanceof RemoteError ? e.kind : 'error';
  console.error(`[copy-sync] ${kind}: ${(e as Error).message}`);
  // unreachable / temporary: the site keeps its last valid copy and the next run retries (no failure spam)
  process.exit(kind === 'unreachable' ? 0 : kind === 'auth' || kind === 'permission' || kind === 'not_found' ? 3 : 1);
});
