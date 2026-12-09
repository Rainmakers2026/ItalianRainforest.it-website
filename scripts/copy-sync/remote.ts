/**
 * Reading the master document, READ-ONLY.
 *
 * Cloud (GitHub Actions): a dedicated Google service account of Italian Rainforest (separate from the Rainmakers one)
 * that can see ONLY the master document, shared with it as Viewer. Scopes drive.readonly + documents.readonly (no
 * write scope exists in this code); tokens are never printed or stored.
 *  - preferred: Workload Identity Federation — GitHub's OIDC token is exchanged for a short-lived access token of the
 *    service account (env IRF_COPY_SYNC_GOOGLE_ACCESS_TOKEN); no key exists anywhere;
 *  - fallback: a JSON key in the repository secret IRF_COPY_SYNC_GOOGLE_SA_KEY.
 * Local: the global read-only reader ~/.rainmakers-google ("account tecnico di lettura"); its token is never read here.
 *
 *  - Word .docx in Drive → `alt=media` download, tracked changes parsed (docx.ts)
 *  - native Google Doc   → Docs API `PREVIEW_WITHOUT_SUGGESTIONS` with every tab (gdocs.ts); a second read
 *                          `SUGGESTIONS_INLINE` only flags cells with pending suggestions
 *  - comments            → Drive API, counted only (never text)
 */
import { createSign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDocx, type ParsedDoc } from './docx';
import { parseGoogleDoc, type GoogleDocJson } from './gdocs';

export interface RemoteMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  md5Checksum: string | null;
  version: string | null;
}

export type RemoteKind = 'auth' | 'permission' | 'not_found' | 'unreachable' | 'format';
export class RemoteError extends Error {
  readonly kind: RemoteKind;
  constructor(message: string, kind: RemoteKind) {
    super(message);
    this.kind = kind;
  }
}

export const SA_KEY_ENV = 'IRF_COPY_SYNC_GOOGLE_SA_KEY';
export const ACCESS_TOKEN_ENV = 'IRF_COPY_SYNC_GOOGLE_ACCESS_TOKEN';
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const GDOC = 'application/vnd.google-apps.document';
const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents.readonly';

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export async function serviceAccountToken(keyJson: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let key: { client_email?: string; private_key?: string; token_uri?: string };
  try {
    key = JSON.parse(keyJson);
  } catch {
    throw new RemoteError(`${SA_KEY_ENV} non è un JSON valido`, 'auth');
  }
  if (!key.client_email || !key.private_key) throw new RemoteError(`${SA_KEY_ENV} incompleto (client_email / private_key)`, 'auth');
  const now = Math.floor(Date.now() / 1000);
  const aud = key.token_uri ?? 'https://oauth2.googleapis.com/token';
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPES, aud, iat: now, exp: now + 3600 }));
  let sig: string;
  try {
    sig = b64url(createSign('RSA-SHA256').update(`${head}.${claims}`).sign(key.private_key));
  } catch {
    throw new RemoteError(`${SA_KEY_ENV}: chiave privata non valida`, 'auth');
  }
  const res = await fetchImpl(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${sig}` }),
  }).catch(() => {
    throw new RemoteError('Google OAuth non raggiungibile', 'unreachable');
  });
  if (res.status >= 500 || res.status === 429)
    throw new RemoteError(`Google OAuth temporaneamente non disponibile (HTTP ${res.status})`, 'unreachable');
  if (!res.ok)
    throw new RemoteError(
      `autenticazione Google rifiutata (HTTP ${res.status}): chiave revocata, scaduta o service account disattivato`,
      'auth',
    );
  const token = ((await res.json()) as { access_token?: string }).access_token;
  if (!token) throw new RemoteError('risposta OAuth senza access token', 'auth');
  return token;
}

/** GET only. Never logs the token, never logs response bodies. */
async function get(url: string, token: string, fetchImpl: typeof fetch): Promise<Response> {
  const res = await fetchImpl(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } }).catch(() => {
    throw new RemoteError('Google non raggiungibile', 'unreachable');
  });
  if (res.status === 401) throw new RemoteError('token Google non valido o scaduto', 'auth');
  if (res.status === 403) throw new RemoteError('il service account non ha accesso al documento (o API non abilitata)', 'permission');
  if (res.status === 404) throw new RemoteError('documento non trovato o non condiviso con il service account', 'not_found');
  if (res.status >= 500 || res.status === 429)
    throw new RemoteError(`Google temporaneamente non disponibile (HTTP ${res.status})`, 'unreachable');
  if (!res.ok) throw new RemoteError(`Google HTTP ${res.status}`, 'unreachable');
  return res;
}

export interface CloudAuth {
  /** Workload Identity Federation: short-lived access token of the service account (preferred) */
  accessToken?: string;
  /** fallback: JSON key of the service account */
  keyJson?: string;
}

export function cloudAuthFromEnv(env: NodeJS.ProcessEnv = process.env): CloudAuth {
  const a: CloudAuth = { accessToken: env[ACCESS_TOKEN_ENV] || undefined, keyJson: env[SA_KEY_ENV] || undefined };
  if (!a.accessToken && !a.keyJson)
    throw new RemoteError(`credenziale cloud mancante (Workload Identity Federation o ${SA_KEY_ENV})`, 'auth');
  return a;
}

/** Metadata first (cheap): the caller reads the document only when modifiedTime / md5 / version differ. */
export async function remoteMeta(
  docId: string,
  auth: CloudAuth | string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ meta: RemoteMeta; token: string }> {
  const a: CloudAuth = typeof auth === 'string' ? { keyJson: auth } : auth;
  const token = a.accessToken ?? (await serviceAccountToken(a.keyJson ?? '', fetchImpl));
  const res = await get(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}?fields=id,name,mimeType,modifiedTime,md5Checksum,version&supportsAllDrives=true`,
    token,
    fetchImpl,
  );
  const m = (await res.json()) as RemoteMeta;
  return { meta: { ...m, md5Checksum: m.md5Checksum ?? null, version: m.version ?? null }, token };
}

async function commentCount(docId: string, token: string, fetchImpl: typeof fetch): Promise<number> {
  try {
    const res = await get(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}/comments?fields=comments(id,resolved,deleted)&pageSize=100&includeDeleted=false`,
      token,
      fetchImpl,
    );
    const j = (await res.json()) as { comments?: { resolved?: boolean; deleted?: boolean }[] };
    return (j.comments ?? []).filter((c) => !c.deleted && !c.resolved).length;
  } catch {
    return -1; // comments are audit-only: their absence never blocks or changes the sync
  }
}

export async function remoteRead(meta: RemoteMeta, token: string, fetchImpl: typeof fetch = fetch): Promise<ParsedDoc> {
  if (meta.mimeType === GDOC) {
    const read = async (mode: 'PREVIEW_WITHOUT_SUGGESTIONS' | 'SUGGESTIONS_INLINE') =>
      (await (
        await get(
          `https://docs.googleapis.com/v1/documents/${encodeURIComponent(meta.id)}?includeTabsContent=true&suggestionsViewMode=${mode}`,
          token,
          fetchImpl,
        )
      ).json()) as GoogleDocJson;
    const preview = await read('PREVIEW_WITHOUT_SUGGESTIONS');
    return parseGoogleDoc(preview, await read('SUGGESTIONS_INLINE'), await commentCount(meta.id, token, fetchImpl));
  }
  if (meta.mimeType === DOCX) {
    const buf = Buffer.from(
      await (
        await get(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(meta.id)}?alt=media&supportsAllDrives=true`,
          token,
          fetchImpl,
        )
      ).arrayBuffer(),
    );
    if (buf.length < 1000) throw new RemoteError('documento scaricato vuoto o incompleto', 'format');
    let doc: ParsedDoc;
    try {
      doc = parseDocx(buf);
    } catch {
      throw new RemoteError('file .docx illeggibile', 'format');
    }
    return { ...doc, comments: await commentCount(meta.id, token, fetchImpl) };
  }
  throw new RemoteError(`formato non supportato: ${meta.mimeType}`, 'format');
}

/** Local: export through the global read-only reader; returns the parsed document and its Drive metadata. */
export function localRead(docId: string): { doc: ParsedDoc; meta: Partial<RemoteMeta>; exportDir: string } {
  const reader = path.join(os.homedir(), '.rainmakers-google', 'google_docs_reader.py');
  if (!fs.existsSync(reader)) throw new RemoteError('lettore Google locale non installato (~/.rainmakers-google)', 'auth');
  let out: string;
  try {
    // export folder = the reader's default, outside every repository
    out = execFileSync('python', ['-I', reader, 'read', docId], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const code = (e as { status?: number }).status;
    const kinds: Record<number, RemoteKind> = { 3: 'auth', 4: 'permission', 5: 'not_found' };
    throw new RemoteError(`lettore locale: uscita ${code}`, kinds[code ?? 0] ?? 'unreachable');
  }
  const line = out.trim().split('\n').pop() ?? '{}';
  const { output_dir: dir } = JSON.parse(line) as { output_dir: string };
  const raw = (f: string) => path.join(dir, 'raw', f);
  const meta = JSON.parse(fs.readFileSync(raw('drive-file.json'), 'utf8')) as Partial<RemoteMeta>;
  let comments = 0;
  try {
    const c = JSON.parse(fs.readFileSync(raw('drive-comments.json'), 'utf8')) as
      { comments?: { resolved?: boolean; deleted?: boolean }[] } | { resolved?: boolean }[];
    const list = Array.isArray(c) ? c : (c.comments ?? []);
    comments = list.filter((x) => !(x as { deleted?: boolean }).deleted && !x.resolved).length;
  } catch {
    comments = -1;
  }
  if (fs.existsSync(raw('document.docx')))
    return { doc: { ...parseDocx(fs.readFileSync(raw('document.docx'))), comments }, meta, exportDir: dir };
  if (fs.existsSync(raw('docs-preview-without-suggestions.json')))
    return {
      doc: parseGoogleDoc(
        JSON.parse(fs.readFileSync(raw('docs-preview-without-suggestions.json'), 'utf8')) as GoogleDocJson,
        fs.existsSync(raw('docs-inline.json')) ? (JSON.parse(fs.readFileSync(raw('docs-inline.json'), 'utf8')) as GoogleDocJson) : null,
        comments,
      ),
      meta,
      exportDir: dir,
    };
  throw new RemoteError('lettore locale: export senza documento', 'format');
}
