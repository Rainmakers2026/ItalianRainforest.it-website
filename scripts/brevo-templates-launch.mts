/**
 * Launch-day helper: replaces the Preview origin with the official site in the Italian
 * Rainforest Brevo templates ONLY (2 RADAR welcome, 10 SIGNUP welcome, 11 RADAR double opt-in).
 * Dry run by default: lists what would change, writes nothing.
 *
 *   npm run brevo:launch-links                                  # dry run
 *   npm run brevo:launch-links -- --apply --backup-dir=<dir>    # at the official launch only
 *
 * --apply needs a backup folder OUTSIDE the repository (the current HTML of each template is
 * saved there first). Never touches another template (Rainmakers, GOCCE…), the sender, the
 * subject or the copy: only the origin inside links. Refuses to put Brevo's {{ unsubscribe }}
 * back in template 2 (it only blocks transactional emails — see docs/production-release.md).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const TEMPLATES = [2, 10, 11] as const;
const PREVIEW = 'https://italian-rainforest-it-website-git-preview-it-8179d9-rainmakers3.vercel.app';
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const TARGET = (arg('to') ?? 'https://www.italianrainforest.org').replace(/\/$/, '');
const apply = process.argv.includes('--apply');

if (existsSync('.env.local'))
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
  }
const key = process.env.BREVO_API_KEY;
if (!key) throw new Error('BREVO_API_KEY missing');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(TARGET)) throw new Error('--to must be an https origin');
const backupDir = arg('backup-dir');
if (apply) {
  if (!backupDir) throw new Error('--apply needs --backup-dir=<folder outside the repository>');
  if (resolve(backupDir).startsWith(resolve('.'))) throw new Error('backup folder must be outside the repository');
  mkdirSync(backupDir, { recursive: true });
}

const api = async (method: 'GET' | 'PUT', id: number, body?: unknown) => {
  const res = await fetch(`https://api.brevo.com/v3/smtp/templates/${id}`, {
    method,
    headers: { 'api-key': key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`template ${id}: HTTP ${res.status}`);
  return method === 'GET' ? ((await res.json()) as { name: string; htmlContent: string; sender?: { email?: string } }) : null;
};

for (const id of TEMPLATES) {
  const t = (await api('GET', id))!;
  const count = t.htmlContent.split(PREVIEW).length - 1;
  console.log(`template ${id} "${t.name}" (sender ${t.sender?.email}): ${count} Preview link(s)`);
  if (id === 2 && /\{\{\s*unsubscribe\s*\}\}/.test(t.htmlContent)) throw new Error('template 2 contains {{ unsubscribe }}: use {{ params.UNSUBSCRIBE_URL }}');
  if (!count || !apply) continue;
  writeFileSync(join(backupDir!, `template-${id}-before-launch.json`), JSON.stringify(t, null, 1));
  await api('PUT', id, { htmlContent: t.htmlContent.split(PREVIEW).join(TARGET) });
  const after = (await api('GET', id))!;
  console.log(`  → replaced with ${TARGET}; Preview links left: ${after.htmlContent.split(PREVIEW).length - 1}`);
}
console.log(apply ? 'Applied.' : 'Dry run: nothing written (use --apply --backup-dir=… at the launch).');
