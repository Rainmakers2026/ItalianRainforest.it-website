/**
 * Definitive file layout (EXPORT_COLUMNS=public, owner decision): CSV / XLSX contain only
 * these approved public columns of the Rainmakers OS master, original names, master
 * relative order. Changing this list requires the owner's explicit authorisation.
 */
import { PUBLIC_EXPORT_COLUMNS, RESERVED_EXPORT_COLUMNS } from '@/lib/export';

export const PUBLIC_FILE_COLUMNS = [
  'COMPANY NAME',
  'WEBSITE',
  'SHORT DESCRIPTION',
  'MAIN TYPE',
  'ADDRESS',
  'REGION',
  'CITY',
  'INDUSTRY',
  'STATUS',
  'GOOGLE MAPS LINK',
] as const;

/** Columns that must never appear in a file (private by rule or by default). */
export const PRIVATE_FILE_COLUMNS = [...RESERVED_EXPORT_COLUMNS, 'REFERENCE SURNAME', 'REFERENCE NAME', 'LOGO', 'Pasted field 1'] as const;

const norm = (c: string) => c.replace(/\s+/g, ' ').trim().toUpperCase();
/** The columns a file built from `schema` must have: the approved ones, in the schema order. */
export const publicColumnsOf = (schema: readonly string[]) => schema.filter((c) => PUBLIC_EXPORT_COLUMNS.includes(norm(c)));
