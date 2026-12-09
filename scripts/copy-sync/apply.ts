/**
 * Writes approved copy changes into the two dictionaries, nothing else.
 * Every change goes to its own key path (dictionary.ts); a file outside the allowlist, a missing path or a current
 * value different from the one the change was computed from is a conflict and nothing is written for it.
 * A file is written only after the whole edited source re-parses with every other key unchanged.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ALLOWED_FILES } from './config';
import { editDictionary, indexDictionary } from './dictionary';
import type { Change } from './mapping';

export interface ApplyResult {
  applied: Change[];
  conflicts: { change: Change; reason: string }[];
  files: string[];
}

export function applyChanges(root: string, changes: Change[], opts: { write: boolean }): ApplyResult {
  const res: ApplyResult = { applied: [], conflicts: [], files: [] };
  const byFile = new Map<string, Change[]>();
  for (const ch of changes) {
    const rel = ch.file.replace(/\\/g, '/');
    if (!ALLOWED_FILES.test(rel) || rel.includes('..')) {
      res.conflicts.push({ change: ch, reason: `file non autorizzato: ${rel}` });
      continue;
    }
    byFile.set(rel, [...(byFile.get(rel) ?? []), ch]);
  }
  for (const [rel, list] of byFile) {
    const abs = path.join(root, rel);
    const src = fs.readFileSync(abs, 'utf8');
    const index = indexDictionary(src);
    const ok: Change[] = [];
    for (const ch of list) {
      const lit = index.get(ch.path);
      if (!lit) res.conflicts.push({ change: ch, reason: `chiave ${ch.path} non trovata in ${rel}` });
      else if (lit.value !== ch.oldText) res.conflicts.push({ change: ch, reason: `testo attuale di ${ch.path} cambiato nel frattempo` });
      else ok.push(ch);
    }
    if (!ok.length) continue;
    const out = editDictionary(
      src,
      ok.map((c) => ({ path: c.path, expected: c.oldText, value: c.newText })),
    );
    res.applied.push(...ok);
    res.files.push(rel);
    if (opts.write) fs.writeFileSync(abs, out, 'utf8');
  }
  return res;
}
