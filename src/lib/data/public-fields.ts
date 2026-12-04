/**
 * THE server-side allowlist of the live source (Airtable RAINMAKERS OS, view "IRF Public").
 *
 * Private by default: a column of the master is requested from Airtable, and kept after the
 * response, only when it is listed in LIVE_PUBLIC_FIELDS. Every other column — the private
 * ones listed below and any column added in the future — is never requested, and dropped again
 * if a source returns it anyway (second filter, `keepAllowlisted`). Hiding a field in the
 * Airtable view is NOT a protection: the API returns hidden fields unless `fields[]` limits
 * them, so the allowlist is enforced here, in code, on every read.
 *
 * EMAIL and PHONE are visible in the Airtable view but stay private on the site: they are
 * reserved fields (CLAUDE.md "Public data rules"), never requested, never published; the
 * downloadable files do not carry them. GOOGLE MAPS LINK is not requested either: the site
 * builds its own public link from the public location.
 *
 * SECONDARY TYPE is requested since the owner's decision of 2026-12-04: it is shown only in the
 * player profile (map / database), mapped to the public taxonomy — never a filter, count,
 * search term or column of the downloadable files.
 *
 * Changing this list publishes a field: explicit, approved code change only (frozen by
 * tests/live-source.test.ts).
 */
export const LIVE_PUBLIC_FIELDS = Object.freeze([
  'COMPANY NAME',
  'WEBSITE',
  'SHORT DESCRIPTION',
  'MAIN TYPE',
  'ADDRESS',
  'REGION',
  'CITY',
  'INDUSTRY',
  'STATUS',
  'SECONDARY TYPE',
] as const);
export type LivePublicField = (typeof LIVE_PUBLIC_FIELDS)[number];

/** Columns of the master known to be private (documentation and tests; everything not allowlisted is private). */
export const KNOWN_PRIVATE_FIELDS = Object.freeze([
  'REFERENCE',
  'REFERENCE SURNAME',
  'REFERENCE NAME',
  'INFORMATION SOURCE',
  'EMAIL',
  'PHONE',
  'LOGO',
  'Pasted field 1',
] as const);

/** Fields without which the live view is unusable (the read is refused, the last good dataset stays). */
export const LIVE_REQUIRED_FIELDS = Object.freeze(['COMPANY NAME', 'MAIN TYPE'] as const);

const ALLOWED = new Set<string>(LIVE_PUBLIC_FIELDS);

/**
 * Fields to request: the allowlist, exact names (Airtable field names are case-sensitive),
 * restricted to the columns the table really has when they are known.
 */
export function liveRequestFields(columns: readonly string[] | null): string[] {
  return columns ? LIVE_PUBLIC_FIELDS.filter((f) => columns.includes(f)) : [...LIVE_PUBLIC_FIELDS];
}

/** Second filter: a record keeps only allowlisted fields, whatever the source returned. */
export function keepAllowlisted(fields: Record<string, unknown>): Partial<Record<LivePublicField, unknown>> {
  const out: Partial<Record<LivePublicField, unknown>> = {};
  for (const [k, v] of Object.entries(fields)) if (ALLOWED.has(k)) out[k as LivePublicField] = v;
  return out;
}
