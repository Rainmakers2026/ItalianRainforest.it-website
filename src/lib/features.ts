/**
 * Map and database downloads (owner request 2026-12-10): blocked. The map, the database, their
 * filters, search, embeds and the infographic stay fully visible; only the files are off —
 * map PNG / PDF, database CSV / XLSX (complete and filtered) and the CSV of the
 * /database-preview prototype. The buttons are not rendered and /api/download refuses (403).
 *
 * Re-enable only with the owner's approval: NEXT_PUBLIC_DOWNLOADS_ENABLED=true at build time
 * (it is inlined in the browser bundle and read by the server route). Unset = blocked.
 * A function, not a constant, so the tests can switch it.
 */
export function downloadsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DOWNLOADS_ENABLED === 'true';
}
