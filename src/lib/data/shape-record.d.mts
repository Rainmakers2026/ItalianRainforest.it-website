export type ShapeInputRow = {
  name?: unknown;
  website?: unknown;
  description?: unknown;
  type?: unknown;
  address?: unknown;
  region?: unknown;
  city?: unknown;
  industry?: unknown;
  status?: unknown;
  logoFlag?: unknown;
  /** SECONDARY TYPE (profile only): a string ("A; B") or a list. */
  secondaryType?: unknown;
  /** Source record id, used only to point at rows needing a check (never a value). */
  sourceId?: string;
};

export type ShapedRecord = {
  id: string;
  fields: {
    'COMPANY NAME': string;
    WEBSITE: string | null;
    'SHORT DESCRIPTION': string | null;
    'MAIN TYPE': string | null;
    'MAIN TYPE (EXPORT)': string | null;
    ADDRESS: string | null;
    'ADDRESS CHECK': 'ok' | 'region-mismatch' | 'unparsed' | null;
    REGION: string | null;
    PROVINCE: string | null;
    CITY: string | null;
    INDUSTRY: string[];
    STATUS: 'ACTIVE' | 'DA VERIFICARE';
    /** Official public types only, never the MAIN TYPE, never STARTUP(S). Profile only. */
    'SECONDARY TYPE': string[];
  };
  _key: string;
  _logoFlag: string | null;
};

export type ShapeReport = {
  empty: number;
  template: string[];
  header: number;
  secretLike: string[];
  duplicateRows: string[];
  startups: string[];
  inactive: string[];
  reCased: string[];
  junkDescription: string[];
  addressMismatch: string[];
  noRegion: string[];
  /** Abroad players: REGION holds a country ("name: Country"). */
  abroad: string[];
  retyped: string[];
};

export declare const clean: (v: unknown) => string | null;
export declare const normName: (s: string) => string;
export declare const slugify: (s: string) => string;
export declare const isStartupType: (normalisedType: string | null | undefined) => boolean;
export declare const ACTIVE_STATUS: RegExp;
export declare const INACTIVE_STATUS: RegExp;
export declare const looksLikeSecret: (v: unknown) => boolean;

export declare function createShaper(deps: {
  regions: readonly { slug: string; it: string; en: string }[];
  provinces: readonly { slug: string; name: string; code: string; region: string }[];
  displayText: Record<string, { name?: string | null; website?: string | null; description?: string | null; industry?: string[] }>;
  typeMap: { rename: Record<string, string>; byName: Record<string, string | string[]>; officialAliases?: string[] };
}): { shapeRows(rows: ShapeInputRow[]): { records: ShapedRecord[]; report: ShapeReport } };
