/**
 * Real test of the Brevo marketing webhook (event "unsubscribed" → /api/newsletter/brevo-webhook)
 * with ONE authorised test contact. Before the launch only: the campaign goes to the RAINFOREST
 * RADAR list, so the script refuses to create or send it unless that list contains exactly the
 * test contact (checked again immediately before the send).
 *
 *   npm run brevo:webhook-test                       status only (read-only, default)
 *   npm run brevo:webhook-test -- create             campaign DRAFT "[IRF TEST] webhook …" (not sent)
 *   npm run brevo:webhook-test -- create --brevo-only  same, with ONLY the Brevo unsubscribe link (unambiguous click)
 *   npm run brevo:webhook-test -- send <campaignId>  re-checks the list, then sends it
 *   npm run brevo:webhook-test -- unblock            after the test: lifts the Brevo blocklist of the test contact only
 *
 * Options: --to <email> (default info@italianrainforest.org; must be the authorised test address or in
 * INTEGRATIONS_EMAIL_ALLOWLIST). Reads BREVO_API_KEY / BREVO_LIST_ID from .env.local, never prints them.
 * The procedure and the checks after the click are in docs/production-release.md (§ "Webhook test").
 */
import { existsSync, readFileSync } from 'node:fs';
import { campaignFooter } from '../src/lib/news.ts';

const env: Record<string, string> = { ...(process.env as Record<string, string>) };
if (existsSync('.env.local'))
  for (const l of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l);
    if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.trim().replace(/^"|"$/g, '');
  }

const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'status';
const toIdx = args.indexOf('--to');
const TEST = (toIdx >= 0 ? args[toIdx + 1] : 'info@italianrainforest.org')?.trim().toLowerCase() ?? '';
const fail = (msg: string): never => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};
const allow = (env.INTEGRATIONS_EMAIL_ALLOWLIST || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
if (TEST !== 'info@italianrainforest.org' && !allow.includes(TEST)) fail(`${TEST} is not an authorised test address`);
const LIST = Number(env.BREVO_LIST_ID || 7);
if (LIST !== 7) fail(`unexpected RADAR list ${LIST}`);

async function brevo<T>(method: string, p: string, body?: unknown): Promise<T> {
  const off = (env.INTEGRATIONS_DISABLED || '').toLowerCase().split(',').map((s) => s.trim());
  if (off.includes('all') || off.includes('brevo_radar')) fail('Brevo disabled by INTEGRATIONS_DISABLED: nothing done');
  const key = env.BREVO_API_KEY || fail('BREVO_API_KEY missing in .env.local');
  const res = await fetch(`https://api.brevo.com${p}`, {
    method,
    headers: { 'api-key': key, accept: 'application/json', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) fail(`Brevo ${method} ${p.split('?')[0]} → ${res.status} ${(JSON.parse(text || '{}') as { code?: string }).code ?? ''}`);
  return (text ? JSON.parse(text) : {}) as T;
}

type Member = { email: string; emailBlacklisted: boolean; listUnsubscribed?: number[] };
/** Members of the RADAR list; refuses unless it is exactly the test contact. */
async function onlyTestContact(): Promise<Member> {
  const r = await brevo<{ contacts: Member[]; count: number }>('GET', `/v3/contacts/lists/${LIST}/contacts?limit=50&offset=0`);
  const others = r.contacts.filter((c) => c.email.toLowerCase() !== TEST).length;
  console.log(`RADAR list ${LIST}: ${r.count} contact(s) — test contact ${r.contacts.length - others ? 'present' : 'absent'}, others ${others}`);
  if (others || r.count !== 1) fail('the RADAR list must contain the test contact ONLY (no campaign to real subscribers)');
  const c = r.contacts[0]!;
  if (c.emailBlacklisted) fail('the test contact is blocklisted: run "unblock" first');
  return c;
}

switch (cmd) {
  case 'status': {
    const r = await brevo<{ contacts: Member[]; count: number }>('GET', `/v3/contacts/lists/${LIST}/contacts?limit=50&offset=0`);
    const others = r.contacts.filter((c) => c.email.toLowerCase() !== TEST).length;
    console.log(`RADAR list ${LIST}: ${r.count} contact(s), test contact ${r.count - others ? 'present' : 'absent'}, others ${others}`);
    console.log(others || r.count !== 1 ? '→ not ready: subscribe the test contact (double opt-in) and nobody else' : '→ ready: "create", then "send <id>"');
    break;
  }
  case 'create': {
    await onlyTestContact();
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>[IRF TEST] Webhook</title></head>
<body style="margin:0;background:#f3f6fd;font-family:Arial,Helvetica,sans-serif;color:#2c3a55;font-size:15px;line-height:1.6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border-radius:16px;padding:28px"><tr><td>
<p style="margin:0;font-size:12px;letter-spacing:.14em;color:#4b61d1;font-weight:bold">RAINFOREST RADAR — TEST TECNICO</p>
<h1 style="font-size:24px;margin:8px 0 18px;color:#14304f">Test del webhook di disiscrizione</h1>
${
  // --brevo-only: a single link (Brevo's), so the click cannot hit the list-only site link by mistake.
  args.includes('--brevo-only')
    ? `<p>Email di prova inviata solo all'indirizzo di test autorizzato. Contiene un solo link: quello standard di Brevo.</p>
<p style="margin:24px 0 0"><a href="{{ unsubscribe }}" style="display:inline-block;background:#14304f;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Disiscriviti (link standard Brevo)</a></p>`
    : `<p>Email di prova inviata solo all'indirizzo di test autorizzato. Per il test clicca il link Brevo in fondo ("Disiscriviti da tutte le email marketing").</p>
${campaignFooter('it')}`
}
</td></tr></table></td></tr></table></body></html>`;
    const r = await brevo<{ id: number }>('POST', '/v3/emailCampaigns', {
      name: `[IRF TEST] webhook unsubscribe ${stamp}`,
      subject: '[IRF TEST] Webhook disiscrizione Rainforest Radar',
      sender: { name: 'Italian Rainforest', email: 'info@italianrainforest.org' },
      htmlContent: html,
      recipients: { listIds: [LIST] },
    });
    console.log(`✓ campaign DRAFT ${r.id} created (not sent). Next: npm run brevo:webhook-test -- send ${r.id}`);
    break;
  }
  case 'send': {
    const id = Number(args[1]);
    if (!Number.isInteger(id) || id <= 0) fail('campaign id required');
    const c = await brevo<{ name: string; status: string; recipients?: { lists?: number[]; listIds?: number[] } }>('GET', `/v3/emailCampaigns/${id}`);
    if (!c.name.startsWith('[IRF TEST] webhook')) fail(`campaign ${id} is not an IRF webhook test campaign`);
    if (c.status !== 'draft') fail(`campaign ${id} is ${c.status}, not a draft`);
    await onlyTestContact(); // immediately before the send
    await brevo('POST', `/v3/emailCampaigns/${id}/sendNow`);
    console.log(`✓ campaign ${id} sent to the test contact only. Click the Brevo unsubscribe link in it, then run the checks.`);
    break;
  }
  case 'unblock': {
    const c = await brevo<{ email: string; emailBlacklisted: boolean }>('GET', `/v3/contacts/${encodeURIComponent(TEST)}`);
    if (!c.emailBlacklisted) {
      console.log('= test contact not blocklisted: nothing to do');
      break;
    }
    await brevo('PUT', `/v3/contacts/${encodeURIComponent(TEST)}`, { emailBlacklisted: false });
    console.log('✓ blocklist lifted for the test contact only (its lists are not changed)');
    break;
  }
  default:
    fail('commands: status | create | send <id> | unblock');
}
