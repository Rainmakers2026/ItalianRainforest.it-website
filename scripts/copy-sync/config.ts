/**
 * Italian Rainforest — Google Docs copy sync: allowlist and safety limits (docs/google-docs-copy-sync.md).
 *
 * The sync may change ONLY string literals of the two site dictionaries, and inside them ONLY the keys matched by
 * ALLOWED_KEYS (explicit allowlist: everything else is blocked). Never: components, layout, forms, consents, privacy,
 * newsletter / double opt-in texts, CRM, taxonomy, player data, snapshot, exports, KPI, counts, infographic data,
 * Airtable, Supabase, Brevo, short links, Rainmakers.
 */

/**
 * Official master document "Italian Rainforest - Master Copy Live" (keyed format, registered 2026-12-08 with the owner's
 * approval after `verify`: 374/374 identical to the site). Same Drive file as the earlier free-form copy, whose last
 * version is archived outside the repository. Changing it needs the owner's explicit authorisation.
 */
export const MASTER_DOC_ID = '1JOAoSyRDMNs5PNb-fVXLRoBWyaz3GTnn';
export const MASTER_DOC_URL = `https://docs.google.com/document/d/${MASTER_DOC_ID}/edit`;

/** The only source files the sync may write (besides its own state in content/copy-sync/). */
export const DICTIONARY_FILES = { it: 'src/lib/i18n/dictionaries/it.ts', en: 'src/lib/i18n/dictionaries/en.ts' } as const;
export const ALLOWED_FILES = /^src\/lib\/i18n\/dictionaries\/(it|en)\.ts$/;
/** Own state: approved snapshot (public site copy + hashes only) and sync history. */
export const STATE_DIR = 'content/copy-sync';

/**
 * Explicit allowlist of editable keys (path without the locale). Dynamic sections (map, database, explorer,
 * infographic, KPI) expose only their editorial texts; labels of filters, columns, counters, forms and statuses stay
 * out. A new dictionary key is editable only if it matches one of these patterns.
 */
const ALLOWED_KEYS: RegExp[] = [
  /^meta\.(title|description|ogAlt|embedMapTitle|embedDatabaseTitle)$/,
  /^nav\.(why|how|what|forWhom|who|partners|map|infographic|faq|newsletter|cta|ctaShort)$/,
  /^hero\.(title|titleLead|titleAccent|tagline|lead|ctaMap|ctaDatabase|ctaInfographic|cardTitle)$/,
  /^why\.(title|accent|definition|pillarsTitle|visualAlt)$/,
  /^why\.paragraphs\.\d+$/,
  /^why\.pillars\.\d+\.(title|text)$/,
  /^how\.(title|accent|line|text|visualAlt)$/,
  /^what\.(title|accent|lead|text|categoriesTitle|categoriesLead|explore|wheelHint|hoverHint)$/,
  /^forWhom\.(title|accent|lead|centre|imageAlt)$/,
  /^forWhom\.audiences\.\d+\.(title|text)$/,
  /^who\.(title|accent|abroad|abroadCta|cta|partnersTitle)$/,
  /^who\.paragraphs\.\d+$/,
  /^partners\.(title|accent|lead|placeholder|placeholderNote|cta|ecosystemTitle|contributorsTitle|moreTitle|moreText)$/,
  /^partners\.groups\.[A-Za-z]+$/,
  /^map\.(eyebrow|title|lead|sectionEyebrow|sectionTitle|sectionAccent|sectionLead|logosHint|categoriesHint)$/,
  /^database\.(eyebrow|title|lead|caption)$/,
  /^share\.(eyebrow|title|mapText|databaseText|free)$/,
  /^update\.(eyebrow|title|lead|cta)$/,
  /^infographic\.(eyebrow|title|accent|lead|download|hoverHint|note)$/,
  /^faq\.(eyebrow|title|chartTitle|chartNote)$/,
  /^faq\.items\.\d+\.(q|a)$/,
  /^proof\.(reviewsTitle|pressTitle)$/,
  /^contact\.(eyebrow|title|community|communityText|communityCta)$/,
  /^contact\.actions\.[A-Za-z]+$/,
  /^footer\.(tagline|initiative|explore|communityTitle|communityText|telegram|whatsapp|copyright|embedCredit)$/,
  /^footer\.nav\.[A-Za-z]+$/,
  /^newsletter\.(eyebrow|title|headline|intro|description|benefitsTitle|giveback|cta|newsCta)$/,
  /^newsletter\.benefits\.\d+$/,
  /^news\.(description|eyebrow|title|lead|empty|back|readMore|backToNews)$/,
  // "Diventa partner / Become a partner": the 7 EDITORIAL texts only (owner approval 2026-12-08). Field labels,
  // required / consent / privacy texts, errors and the email / phone fields of the form stay blocked.
  /^partnerForm\.(title|lead|organizationPlaceholder|rolePlaceholder|messagePlaceholder|successTitle|success)$/,
];

/** Never editable, even when an allowlist pattern matches (defence in depth). */
const DENIED_KEYS: RegExp[] = [
  /(^|\.)(privacy|consent|cookie|errors?|status|form|email|phone|firstName|lastName|required|icon|href|url|src|subject)([A-Z.]|$)/i,
  /^(a11y|lead|download|explorer|newsletterConfirm|newsletterUnsubscribe|privacy)\./,
];

/** Pure figures ("1136", "20+", "85 %") are data, not copy. */
const NUMERIC = /^[\s\d.,+%€$x×-]*$/;

export function isAllowedKey(id: string, currentText: string): boolean {
  const m = /^(it|en)\.(.+)$/.exec(id);
  if (!m) return false;
  const key = m[2] ?? '';
  if (DENIED_KEYS.some((r) => r.test(key))) return false;
  // an EMPTY text is a missing translation (e.g. it.partners.moreText), not a figure: editable if the key is allowed
  if (currentText.trim() !== '' && NUMERIC.test(currentText)) return false;
  return ALLOWED_KEYS.some((r) => r.test(key));
}

export const LIMITS = {
  /** a new text shorter than this share of the old one needs a human (truncated read or accidental deletion) */
  minLengthRatio: 0.25,
  /** more changed keys than this in one run → stop, nothing written */
  maxChangesPerRun: 40,
  /** a text longer than this is refused (pasted document, not a site string) */
  maxLength: 2000,
  /** the document must still contain at least this share of the approved rows (else: incomplete read, stop) */
  minRowsRatio: 0.5,
};
