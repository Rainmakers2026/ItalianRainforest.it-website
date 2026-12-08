import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';
import { notificationAllowed } from '@/lib/integrations/guard';

/**
 * Internal notifications: website backend → Brevo SMTP → INTERNAL_NOTIFICATION_EMAIL.
 * Six triggers (download filtered / full, Sharing is Caring, update request, RAINFOREST
 * RADAR request, BECOME A PARTNER), sent only AFTER the backend validated and stored a NEW submission — never
 * for an invalid / automated / duplicated request (the routes call it after their checks).
 * Independent of the CRM flows (Supabase → Airtable / Brevo) and of the user welcome emails.
 *
 *   BREVO_SMTP_HOST · BREVO_SMTP_PORT (587, STARTTLS required) · BREVO_SMTP_USER ·
 *   BREVO_SMTP_PASSWORD · BREVO_SMTP_FROM (sender) · INTERNAL_NOTIFICATION_EMAIL (recipient)
 *   INTERNAL_NOTIFICATIONS_DISABLED=true  kill switch
 *
 * Sender and recipient come from the server env only, never from the request. The visitor's
 * validated email is the Reply-To. Every value is escaped (HTML) and stripped of control
 * characters; subjects are fixed. Outside Production the subject starts with
 * "[TEST PREVIEW]". The send is awaited (serverless-safe) with timeouts; a failure is logged
 * (type + SMTP code, never an email or a credential) and never changes the visitor's answer.
 * Limitation (no persistence, by design): a notification that fails is not retried — except
 * BECOME A PARTNER, tracked on partner_requests (src/lib/supabase/partner-notifications.ts),
 * which uses `delivery` to tell a certain failure (retried) from an ambiguous one (never resent).
 */

export type NotificationKind = 'download_filtered' | 'download_full' | 'sharing' | 'update' | 'radar_request' | 'partner';

export type NotificationInput = {
  kind: NotificationKind;
  /** Validated by the route schema. */
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  locale: 'it' | 'en';
  origin?: { page: string; section: string; cta: string } | null;
  /** Request-specific details, already in Italian labels → values (only collected data). */
  details?: [string, string | null | undefined][];
};

const SUBJECT: Record<NotificationKind, string> = {
  download_filtered: '[ITALIAN RAINFOREST] Nuova registrazione – Download Filtered Database',
  download_full: '[ITALIAN RAINFOREST] Nuova registrazione – Download Full Database',
  sharing: '[ITALIAN RAINFOREST] Nuova registrazione – Sharing is Caring',
  update: '[ITALIAN RAINFOREST] Nuova richiesta – Aggiornamento database',
  // Every sign-up waits for the double opt-in: never announced as a confirmed subscriber.
  radar_request: '[ITALIAN RAINFOREST] Nuova richiesta di iscrizione – Rainforest Radar',
  // Owner decision 2026-12-08: this exact subject (plus the "[TEST PREVIEW] " prefix outside Production).
  partner: 'ITALIAN RAINFOREST – BECOME A PARTNER',
};
const TITLE: Record<NotificationKind, string> = {
  download_filtered: 'Download Filtered Database',
  download_full: 'Download Full Database',
  sharing: 'Sharing is Caring – Embed code',
  update: 'Aggiorna il database',
  radar_request: 'Rainforest Radar – Richiesta di iscrizione',
  partner: 'Diventa partner – Become a partner',
};
const INTRO: Record<NotificationKind, string> = {
  download_filtered:
    'Un nuovo utente si è registrato a Italian Rainforest per scaricare una selezione filtrata del database dell’ecosistema italiano dell’innovazione.',
  download_full:
    'Un nuovo utente si è registrato a Italian Rainforest per scaricare il database completo dell’ecosistema italiano dell’innovazione.',
  sharing:
    'Un nuovo utente si è registrato a Italian Rainforest per utilizzare il codice embed e condividere gli strumenti dell’ecosistema italiano dell’innovazione.',
  update: 'Un utente ha inviato una richiesta di aggiornamento del database di Italian Rainforest.',
  radar_request:
    'Un nuovo utente ha chiesto di iscriversi alla newsletter Rainforest Radar attraverso il sito ItalianRainforest.it. L’iscrizione è in attesa di conferma (double opt-in): non è ancora attiva.',
  partner:
    'Una nuova organizzazione ha chiesto di diventare partner di Italian Rainforest attraverso il modulo «Diventa partner / Become a partner» del sito.',
};

const env = (k: string) => process.env[k]?.trim() ?? '';
const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]+$/;

type Config = { host: string; port: number; user: string; pass: string; from: string; to: string };
function config(): Config | null {
  if (env('INTERNAL_NOTIFICATIONS_DISABLED').toLowerCase() === 'true') return null;
  const port = Number(env('BREVO_SMTP_PORT'));
  const c = {
    host: env('BREVO_SMTP_HOST'),
    port,
    user: env('BREVO_SMTP_USER'),
    pass: env('BREVO_SMTP_PASSWORD'),
    from: env('BREVO_SMTP_FROM'),
    to: env('INTERNAL_NOTIFICATION_EMAIL'),
  };
  if (!c.host || !Number.isInteger(port) || port <= 0 || !c.user || !c.pass || !c.from || !EMAIL.test(c.to)) return null;
  return c;
}
export const notificationsConfigured = () => config() !== null;

let transport: Transporter | null = null;
let testTransport: Transporter | null = null;
/** Tests only: a fake transport (e.g. nodemailer jsonTransport). Never used in production. */
export function setNotificationTransportForTests(t: Transporter | null) {
  testTransport = t;
}
function getTransport(c: Config): Transporter {
  if (testTransport) return testTransport;
  transport ??= nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: false, // 587
    requireTLS: true, // STARTTLS mandatory: never plain text
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 10_000,
  });
  return transport;
}

/** Abuse cap per server instance: at most 30 notifications per 10 minutes (routes are rate limited too). */
const sent: number[] = [];
/** Tests only: empties the per-instance cap (a long suite would otherwise hit it). */
export function resetNotificationCapForTests() {
  sent.length = 0;
}
function capped(): boolean {
  const now = Date.now();
  while (sent.length && now - sent[0]! > 10 * 60_000) sent.shift();
  if (sent.length >= 30) return true;
  sent.push(now);
  return false;
}

const clean = (v: unknown, max = 2000) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const environment = () =>
  env('VERCEL_ENV') === 'production' ? 'Production' : env('VERCEL_ENV') === 'preview' ? 'Preview' : 'Locale (sviluppo)';
const siteOrigin = () => {
  if (env('VERCEL_ENV') === 'preview' && env('VERCEL_BRANCH_URL')) return `https://${env('VERCEL_BRANCH_URL')}`;
  return (env('NEXT_PUBLIC_SITE_URL') || 'https://www.italianrainforest.org').replace(/\/$/, '');
};
const romeTime = (d: Date) =>
  new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d) + ' (Europe/Rome)';

/** The message (pure: no I/O). Exported for tests. */
export function buildNotification(n: NotificationInput, at = new Date()) {
  const prefix = env('VERCEL_ENV') === 'production' ? '' : '[TEST PREVIEW] ';
  const name = [clean(n.firstName, 100), clean(n.lastName, 100)].filter(Boolean).join(' ');
  const origin = n.origin
    ? [clean(n.origin.page, 200), clean(n.origin.section, 60), clean(n.origin.cta, 60)].filter(Boolean).join(' · ')
    : '';
  const rows: [string, string][] = [
    ['Data e ora', romeTime(at)],
    ...(name ? ([['Nome e cognome', name]] as [string, string][]) : []),
    ['Email', clean(n.email, 200)],
    ...(n.details ?? []).filter(([, v]) => clean(v) !== '').map(([k, v]) => [clean(k, 80), clean(v)] as [string, string]),
    ['Lingua del sito', n.locale === 'en' ? 'Inglese (EN)' : 'Italiano (IT)'],
    ...(origin ? ([['Provenienza', origin]] as [string, string][]) : []),
    ['Ambiente', environment()],
  ];
  const subject = prefix + SUBJECT[n.kind];
  const logo = `${siteOrigin()}/brand/irf-logo-blue.png`;
  const text = [
    TITLE[n.kind],
    '',
    INTRO[n.kind],
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    '—',
    'Notifica automatica del sito ItalianRainforest.it.',
  ].join('\n');
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f6fd;font-family:Arial,Helvetica,sans-serif;color:#14304f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fd;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dfe5f5">
<tr><td style="padding:24px 28px 8px"><img src="${esc(logo)}" alt="Italian Rainforest" height="40" style="display:block;height:40px;width:auto;border:0"></td></tr>
<tr><td style="padding:8px 28px 0"><p style="margin:0;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#4b61d1;font-weight:bold">${esc(environment())}</p>
<h1 style="margin:6px 0 0;font-size:22px;line-height:1.25;color:#14304f">${esc(TITLE[n.kind])}</h1>
<p style="margin:12px 0 0;font-size:15px;line-height:1.55;color:#4b5876">${esc(INTRO[n.kind])}</p></td></tr>
<tr><td style="padding:20px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
${rows.map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-top:1px solid #edf0f8;color:#6b7690;vertical-align:top;width:38%">${esc(k)}</td><td style="padding:9px 0;border-top:1px solid #edf0f8;color:#14304f;vertical-align:top;white-space:pre-wrap;word-break:break-word">${esc(v)}</td></tr>`).join('\n')}
</table></td></tr>
<tr><td style="padding:16px 28px 24px;font-size:12px;color:#8a93a8">Notifica automatica del sito ItalianRainforest.it. Rispondendo a questa email scrivi direttamente all’utente.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/**
 * `delivery` of an SMTP failure: "not_sent" = certainly not delivered (no connection, TLS / auth
 * failure, envelope or message refused by the server with an SMTP reply) → safe to retry;
 * "unknown" = the outcome is not known (timeout, socket closed, no reply after the message
 * was handed over) → the message may have been delivered: never resent automatically.
 */
export type NotifyResult =
  | { ok: true; messageId: string }
  | {
      ok: false;
      reason: 'not_configured' | 'invalid_recipient' | 'not_allowlisted' | 'capped' | 'smtp_error';
      code?: string;
      delivery?: 'not_sent' | 'unknown';
    };

/**
 * Nodemailer failures that prove the message was NOT delivered. Deliberately narrow: a closed
 * connection ("Connection closed unexpectedly", ECONNECTION / ESOCKET on CONN) or a socket
 * timeout can happen after the message was transmitted, so they stay "unknown".
 */
const REFUSED = new Set(['EENVELOPE', 'EMESSAGE', 'EAUTH', 'ENOAUTH', 'ETLS', 'EDNS']); // a refusal or a pre-send stage
const NEVER_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);
const SETUP_TIMEOUTS = new Set(['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT']);
/** SMTP commands whose 4xx / 5xx reply is a refusal of the message (DATA included: the server answered "no"). */
const REFUSING_COMMAND = /^(EHLO|HELO|LHLO|STARTTLS|AUTH|MAIL FROM|RCPT TO|DATA)\b/i;
export function smtpDelivery(err: {
  code?: string;
  originalCode?: string;
  responseCode?: number;
  command?: string;
  timeoutType?: string;
}): 'not_sent' | 'unknown' {
  if (err.code && REFUSED.has(err.code)) return 'not_sent';
  if (err.originalCode && NEVER_CONNECTED.has(err.originalCode)) return 'not_sent';
  if (err.code === 'ETIMEDOUT' && err.timeoutType && SETUP_TIMEOUTS.has(err.timeoutType)) return 'not_sent';
  if (typeof err.responseCode === 'number' && err.responseCode >= 400 && err.command && REFUSING_COMMAND.test(err.command))
    return 'not_sent';
  return 'unknown';
}

/** Sends one internal notification. Never throws; awaited by the caller (serverless-safe). */
export async function notifyInternal(n: NotificationInput): Promise<NotifyResult> {
  const c = config();
  if (!c) return { ok: false, reason: 'not_configured' };
  const replyTo = clean(n.email, 200);
  if (!EMAIL.test(replyTo)) return { ok: false, reason: 'invalid_recipient' };
  // Preview: only submissions from the authorised test addresses are notified.
  if (!notificationAllowed(replyTo)) return { ok: false, reason: 'not_allowlisted' };
  if (capped()) {
    console.error(`[notify:${n.kind}] skipped: rate cap reached`);
    return { ok: false, reason: 'capped' };
  }
  const msg = buildNotification(n);
  try {
    const info = await Promise.race([
      getTransport(c).sendMail({
        from: { name: 'Italian Rainforest Website', address: c.from },
        to: c.to,
        replyTo,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), 15_000)),
    ]);
    const rejected = (info as { rejected?: unknown[] }).rejected ?? [];
    if (rejected.length) {
      console.error(`[notify:${n.kind}] rejected by SMTP`);
      return { ok: false, reason: 'smtp_error', code: 'rejected', delivery: 'not_sent' };
    }
    const messageId = String((info as { messageId?: string }).messageId ?? '');
    console.info(`[notify:${n.kind}] accepted by SMTP`);
    return { ok: true, messageId };
  } catch (err) {
    const e = err as { code?: string; originalCode?: string; responseCode?: number; command?: string; timeoutType?: string };
    const code = `${e.code ?? 'error'}${e.responseCode ? ` ${e.responseCode}` : ''}`.slice(0, 40);
    console.error(`[notify:${n.kind}] failed (${code})`);
    return { ok: false, reason: 'smtp_error', code, delivery: smtpDelivery(e) };
  }
}
