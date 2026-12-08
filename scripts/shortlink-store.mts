/**
 * Registry I/O of the native short links (content/shortlinks.json) for scripts/shortlink.mts and
 * scripts/news.mts: validated before every write, one process at a time, live verification recorded
 * in the registry (a link verified OK in Production becomes DISTRIBUTED: destination locked).
 */
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  isProductionOrigin,
  registryIssues,
  verifyShortLink,
  type ManualGet,
  type ShortLinkEntry,
  type ShortLinkRegistry,
} from '../src/lib/shortlinks.ts';

export const REGISTRY_FILE = path.join(process.cwd(), 'content', 'shortlinks.json');

export function loadRegistry(): ShortLinkRegistry {
  if (!existsSync(REGISTRY_FILE)) return { version: 1, links: [] };
  return JSON.parse(readFileSync(REGISTRY_FILE, 'utf8')) as ShortLinkRegistry;
}

export function saveRegistry(reg: ShortLinkRegistry) {
  const issues = registryIssues(reg);
  if (issues.length) throw new Error(`registry not written: ${issues.join('; ')}`);
  // One entry per line: readable diffs in Git.
  const body = reg.links.map((l) => `    ${JSON.stringify(l)}`).join(',\n');
  writeFileSync(REGISTRY_FILE, `{\n  "version": 1,\n  "links": [\n${body}\n  ]\n}\n`);
}

/** Exclusive lock on the registry (two terminals never write it at the same time). */
export function lockRegistry() {
  const p = path.join(process.cwd(), 'content', '.shortlinks.lock');
  try {
    closeSync(openSync(p, 'wx'));
  } catch {
    throw new Error(`registry locked by another run (${p}); delete it only if no other run is active`);
  }
  const release = () => existsSync(p) && rmSync(p);
  process.on('exit', release);
  return release;
}

/** fetch without following redirects (the checks follow them one by one). */
export const manualGet: ManualGet = async (url, headers) => {
  const r = await fetch(url, { redirect: 'manual', headers });
  return { status: r.status, headers: r.headers, text: () => r.text(), url: r.url };
};

/**
 * Verifies the entries at `origin` and records the result in the registry. Production = https
 * italianrainforest.org (or www): only there a link becomes usable (and distributed / locked).
 */
export async function verifyAndRecord(slugs: string[], origin: string, get: ManualGet = manualGet) {
  const reg = loadRegistry();
  const production = isProductionOrigin(origin);
  const results: { slug: string; ok: boolean; problems: string[] }[] = [];
  const now = new Date().toISOString();
  for (const slug of slugs) {
    const entry = reg.links.find((l) => l.slug === slug);
    if (!entry) {
      results.push({ slug, ok: false, problems: ['not in the registry'] });
      continue;
    }
    let problems: string[];
    try {
      problems = await verifyShortLink(entry, origin, get);
    } catch (err) {
      problems = [(err as Error).message];
    }
    entry.verified = {
      at: now,
      origin: origin.replace(/\/$/, ''),
      production,
      ok: !problems.length,
      ...(problems.length ? { detail: problems.join(' | ').slice(0, 300) } : {}),
    };
    if (!problems.length && production && !entry.distributedAt) entry.distributedAt = now;
    results.push({ slug, ok: !problems.length, problems });
  }
  saveRegistry(reg);
  return { production, results };
}

export const entriesOf = (reg: ShortLinkRegistry, pred: (l: ShortLinkEntry) => boolean) => reg.links.filter(pred);
