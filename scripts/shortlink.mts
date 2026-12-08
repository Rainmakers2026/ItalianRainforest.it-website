/**
 * Native short links https://www.italianrainforest.org/r/<slug> (skill /irf-shortlink, docs/native-url-shortener.md).
 * No external service: the registry content/shortlinks.json goes online with an authorised deploy.
 *
 *   npm run shortlink -- plan <internal path> --slug <slug> [--channels ig,fb,…|all] [--campaign <name>]
 *        shows the links (main without tracking + channel variants with UTM); writes nothing
 *   npm run shortlink -- add  <internal path> --slug <slug> [--channels …] [--campaign …] [--note "…"]
 *        writes them in the registry (local); same slug + same destination = no-op; a slug pointing
 *        elsewhere is refused (change: --authorize "CHANGE <slug>", recorded in history)
 *   npm run shortlink -- list [--edition <id>]
 *   npm run shortlink -- lint                                       registry consistency
 *   npm run shortlink -- verify (<slug>… | --edition <id> | --all) [--origin https://www.italianrainforest.org]
 *        live check (307 to the expected path, 200, UTM kept, section present); recorded in the registry;
 *        OK in Production = usable + distributed (locked)
 *   npm run shortlink -- report [--edition <id>] [--out <file.csv>]  CSV for the editorial plan
 *
 * Destinations: internal paths only, e.g. "/#map", "/news", "/it/news/radar-2026-12" (no host, no
 * query except the UTM added by the channels). Channels: ig igs fb fbs li x tt email wa.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  CHANNEL_IDS,
  CHANNELS,
  linksCsv,
  mergeLinks,
  planLinks,
  registryIssues,
  shortUrl,
  SHORT_BASE_URL,
  type ChannelId,
} from '../src/lib/shortlinks.ts';
import { loadRegistry, lockRegistry, saveRegistry, verifyAndRecord } from './shortlink-store.mts';

const argv = process.argv.slice(2);
const cmd = argv[0];
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1]!.startsWith('--')));
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const fail = (m: string): never => {
  console.error(`✗ ${m}`);
  process.exit(1);
};
const channels = (): ChannelId[] => {
  const v = opt('channels');
  if (!v) return [];
  const list = v === 'all' ? CHANNEL_IDS : (v.split(',').map((s) => s.trim()) as ChannelId[]);
  const bad = list.filter((c) => !CHANNELS[c]);
  if (bad.length) fail(`unknown channel(s) ${bad.join(', ')} — valid: ${CHANNEL_IDS.join(' ')}`);
  return list;
};
const show = (e: {
  slug: string;
  destination: string;
  channel?: string | null;
  verified?: { ok: boolean; production: boolean } | null;
  distributedAt?: string | null;
}) =>
  `${shortUrl(e.slug).padEnd(46)} → ${e.destination}${e.channel ? `  [${e.channel}]` : ''}${e.verified ? (e.verified.ok ? (e.verified.production ? '  ✓ live' : '  ✓ checked outside Production') : '  ✗ check failed') : '  · not verified'}${e.distributedAt ? '  (distributed)' : ''}`;

switch (cmd) {
  case 'plan':
  case 'add': {
    const dest = positional[0] ?? fail('internal destination path required (e.g. "/#map")');
    if (/^[A-Za-z]:[\/].*Git[\/]/.test(dest))
      fail(
        'Git Bash rewrote the path: run with MSYS_NO_PATHCONV=1 (or from PowerShell), e.g. MSYS_NO_PATHCONV=1 npm run shortlink -- add "/#map" --slug map',
      );
    const slug = opt('slug') ?? fail('--slug required');
    let planned;
    try {
      planned = planLinks({ slug, destination: dest, kind: 'custom', channels: channels(), campaign: opt('campaign'), note: opt('note') });
    } catch (err) {
      fail((err as Error).message);
    }
    const reg = loadRegistry();
    const sameDest = reg.links.find((l) => l.destination === dest && l.slug !== slug && !l.channel);
    if (sameDest) console.log(`! /r/${sameDest.slug} already leads to ${dest} (a second slug is allowed but usually unnecessary)`);
    const auth = opt('authorize');
    const authorize = auth?.startsWith('CHANGE ') ? [auth.slice(7).trim()] : [];
    if (cmd === 'plan') {
      try {
        const r = mergeLinks(reg, planned!, { authorize });
        for (const e of planned!) console.log(`${r.added.includes(e.slug) ? '+' : r.changed.includes(e.slug) ? '~' : '='} ${show(e)}`);
        console.log('Dry run: registry not written. Then "add", commit, and the authorised deploy.');
      } catch (err) {
        fail((err as Error).message);
      }
      break;
    }
    const release = lockRegistry();
    try {
      const r = mergeLinks(reg, planned!, { authorize, authorization: auth });
      saveRegistry(r.registry);
      console.log(`✓ registry: ${r.added.length} added, ${r.changed.length} changed, ${r.unchanged.length} unchanged`);
      for (const e of planned!) console.log(`  ${show(r.registry.links.find((l) => l.slug === e.slug)!)}`);
      console.log('Not online yet: commit content/shortlinks.json, deploy (owner authorisation), then "verify".');
    } catch (err) {
      fail((err as Error).message);
    }
    release();
    break;
  }
  case 'list': {
    const ed = opt('edition');
    for (const e of loadRegistry().links.filter((l) => !ed || l.edition === ed)) console.log(show(e));
    break;
  }
  case 'lint': {
    const issues = registryIssues(loadRegistry());
    if (issues.length) fail(issues.join('\n  '));
    console.log(`✓ registry consistent (${loadRegistry().links.length} links)`);
    break;
  }
  case 'verify': {
    const reg = loadRegistry();
    const ed = opt('edition');
    const slugs = argv.includes('--all')
      ? reg.links.map((l) => l.slug)
      : ed
        ? reg.links.filter((l) => l.edition === ed).map((l) => l.slug)
        : positional;
    if (!slugs.length) fail('slug(s), --edition <id> or --all required');
    const origin = opt('origin') ?? SHORT_BASE_URL;
    if (!/^https?:\/\//.test(origin)) fail('--origin: http(s) origin');
    const release = lockRegistry();
    const { production, results } = await verifyAndRecord(slugs, origin);
    release();
    for (const r of results)
      console.log(`${r.ok ? '✓' : '✗'} /r/${r.slug}${r.problems.length ? `\n    - ${r.problems.join('\n    - ')}` : ''}`);
    const ko = results.filter((r) => !r.ok).length;
    console.log(
      production
        ? `Production ${origin}: ${results.length - ko} usable, ${ko} failed`
        : `Checked at ${origin} (not Production): no link is declared usable`,
    );
    if (ko) process.exit(1);
    break;
  }
  case 'report': {
    const ed = opt('edition');
    const csv = linksCsv(loadRegistry().links.filter((l) => !ed || l.edition === ed));
    const out =
      opt('out') ??
      path.join(
        'C:/Users/charl/ItalianRainforest-data/shortlinks',
        `shortlinks-${ed ?? 'all'}-${new Date().toISOString().slice(0, 10)}.csv`,
      );
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, csv);
    console.log(`✓ CSV (${csv.split('\r\n').length - 2} links): ${out}`);
    break;
  }
  default:
    fail('commands: plan | add | list | lint | verify | report');
}
