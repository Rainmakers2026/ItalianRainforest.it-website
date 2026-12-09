// THE record-shaping rules of the public dataset, shared by both sources so they can never
// drift (CLAUDE.md "Export pipeline", steps 2–5):
//   - scripts/import-irf-csv.mjs  (CSV export → data/snapshot/irf-records.json)
//   - src/lib/data/live-source.ts (Airtable RAINMAKERS OS, view "IRF Public", read-only)
//
// Pure module: no file system, no network. Territories, spelling references and the type map
// are passed in by the caller. Input rows carry only allowlisted public columns; reserved
// columns (REFERENCE, INFORMATION SOURCE, EMAIL, PHONE, LOGO, …) are never handed to it.
// SECONDARY TYPE is allowlisted for the player profile only (owner decision 2026-12-04).
//
// What it does (deterministic, nothing invented):
//   - drops empty rows, template rows ("Nome", "Nome azienda") and header rows pasted as
//     records ("COMPANY NAME" / "MAIN TYPE" …);
//   - drops any row where a public field looks like a credential (API token, key, JWT…):
//     such a value must never be published, even if someone pastes it into the master;
//   - dedupes by normalised company name (first occurrence wins);
//   - excludes MAIN TYPE exactly STARTUP or STARTUPS (spaces and case normalised; "VENTURE
//     BUILDERS / STARTUP STUDIOS" and every other type containing the word stay) and STATUS
//     INACTIVE / INATTIVO / NON ATTIVO;
//   - SECONDARY TYPE (owner-approved 2026-12-04, player profile only): mapped through the same
//     taxonomy as MAIN TYPE; kept only when it is an official public type, never STARTUP(S),
//     never the player's own MAIN TYPE. Never a classification, filter, count or export column;
//   - removes internal CRM notes ("| CHELONIA ITALIA — …") and scraper boilerplate from the
//     description;
//   - re-cases the upper-case export (display-text.json reference first, then a conservative
//     conversion keeping acronyms and place names);
//   - checks the address against REGION: an address in another region is kept for reference
//     but not used for the map;
//   - maps MAIN TYPE to the site taxonomy (player-type-overrides.json: "rename"; "byName"
//     refines legacy values only — an official PLAYER TYPE is the master's own choice).

import { createHash } from 'node:crypto';

const PLACEHOLDER = /^(da verificare|not answered|n\/?a|-|–|nome|sede|regione|tbd)$/i;
export const clean = (v) => {
  const s = (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
  return !s || PLACEHOLDER.test(s) ? null : s;
};
export const normName = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
export const slugify = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '-').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Boilerplate captured by the scraper instead of a real description.
const JUNK_DESCRIPTION = [
  /\buses? cookies\b/i,
  /\bcookies? (or|and) similar technologies\b/i,
  /unable to find the requested page/i,
  /requested page/i,
  /page (not found|has been moved)/i,
  // Contact details in the description (EMAIL / PHONE are reserved fields: never published,
  // not even inside another field) — the whole description is dropped, never partially kept.
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /(?:\+|00)\d{2}[\s./-]?\d{2,4}[\s./-]?\d{3,4}/,
  /\b(?:tel|telefono|phone|cell|cellulare|whatsapp)\b\.?\s*:?\s*\+?\d/i,
  // Scraped number runs ("Actualités récentes 578 630 1089 …").
  /(?:\b\d+\s+){12,}/,
];

/**
 * Credential-shaped values (Airtable PAT / legacy key, Supabase / Stripe / GitHub / Slack /
 * Brevo keys, AWS access keys, JWTs, PEM blocks). A record carrying one is never published.
 */
const SECRET_PATTERNS = [
  /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/i,
  /\bkey[A-Za-z0-9]{14}\b/,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/,
  /\bsb(?:p|_secret)_[A-Za-z0-9_]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bxox[abpors]-[A-Za-z0-9-]{10,}/,
  /\bxkeysib-[a-f0-9]{40,}/i,
  /\bxsmtpsib-[a-f0-9]{40,}/i,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
export const looksLikeSecret = (v) => typeof v === 'string' && SECRET_PATTERNS.some((re) => re.test(v));

/** Column names of the master: a row whose name or type is one of them is a pasted header. */
const HEADER_WORDS = new Set(['COMPANY NAME', 'MAIN TYPE', 'PLAYER TYPE', 'SHORT DESCRIPTION', 'WEBSITE', 'STATUS', 'REGION', 'CITY', 'ADDRESS', 'INDUSTRY']);
const isHeaderRow = (row) => HEADER_WORDS.has((row.name ?? '').replace(/\s+/g, ' ').trim().toUpperCase()) || HEADER_WORDS.has((row.type ?? '').replace(/\s+/g, ' ').trim().toUpperCase());

const CITY_ALIASES = {
  turin: 'Torino', rome: 'Roma', milan: 'Milano', genoa: 'Genova', florence: 'Firenze', naples: 'Napoli',
  venice: 'Venezia', vi: 'Vicenza', ca: 'Cagliari', ct: 'Catania', reggio: "Reggio nell'Emilia",
  'reggio-nell-emilia': "Reggio nell'Emilia", ascoli: 'Ascoli Piceno', pesaro: 'Pesaro', forli: 'Forlì',
  monza: 'Monza', peschiera: 'Peschiera Borromeo',
};
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function cleanCity(raw) {
  const s = clean(typeof raw === 'string' ? raw.replace(/^[–-]\s*/, '') : raw);
  if (!s) return null;
  if (/hoofdstedelijk|gewest|piamonte/i.test(s)) return null; // region names or foreign admin units
  return CITY_ALIASES[slugify(s)] ?? titleCase(s);
}

const isUpper = (s) => !!s && /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s);
const SMALL = new Set(['a', 'al', 'and', 'by', 'da', 'dal', 'de', 'dei', 'del', 'della', 'delle', 'di', 'e', 'ed', 'for', 'il', 'in', 'la', 'le', 'of', 'per', 'su', 'the', 'to']);
const ACRONYMS = new Map(
  'AI ICT VC CVC SGR SRL SPA SB EUR USD B2B B2C PMI SME CDP EU UE ESG HR CEO CTO UN USA UK MIT ETS APS ONLUS TRL IPO NFC QR CRM ERP GDPR API AR VR XR ESA ASI CNR EIT KIC BAN IAG FVG BPCO PST MVP PR 3D AIFM CSSF SICAF FIA ESCP DNA RNA EBN EEN IASP NME OGR LUISS UNIBO'
    .split(' ')
    .map((a) => [a.toLowerCase(), a]),
);
for (const [k, v] of Object.entries({ saas: 'SaaS', iot: 'IoT', smes: 'SMEs', euveca: 'EuVECA', consob: 'Consob', innovup: 'InnovUp' })) ACRONYMS.set(k, v);
const cap = (w) => w.replace(/(^|['’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const sameText = (a, b) => !!a && !!b && a.toUpperCase() === b.toUpperCase();
const typeKey = (s) => s.replace(/\s+/g, ' ').trim().toUpperCase().replace(/\s*\/\s*/g, '/');
/** Exact match only (normalised): "STARTUP" or the taxonomy's plural "STARTUPS". "VENTURE BUILDERS / STARTUP STUDIOS" is not a startup. */
export const isStartupType = (t) => t === 'STARTUP' || t === 'STARTUPS';
/** STATUS of the master: English (older exports) or Italian (ATTIVO / INATTIVO, current master). */
export const ACTIVE_STATUS = /^(ACTIVE|ATTIVO)\b/i;
export const INACTIVE_STATUS = /^(INACTIVE|INATTIVO|NON ATTIVO)\b/i;

/**
 * @param {{
 *   regions: { slug: string, it: string, en: string }[],
 *   provinces: { slug: string, name: string, code: string, region: string }[],
 *   displayText: Record<string, { name?: string, website?: string, description?: string, industry?: string[] }>,
 *   typeMap: { rename: Record<string, string>, byName: Record<string, string | string[]> },
 * }} deps
 */
export function createShaper({ regions, provinces, displayText, typeMap }) {
  const regionByName = new Map(regions.flatMap((r) => [[slugify(r.it), r], [slugify(r.en), r], [r.slug, r]]));
  regionByName.set('trentino-alto-adige-sudtirol', regionByName.get('trentino-alto-adige'));
  regionByName.set('piamonte', regionByName.get('piemonte'));
  const provByCode = new Map(provinces.map((p) => [p.code, p]));
  const provinceSlugs = new Set(provinces.map((p) => p.slug));
  /**
   * A REGION value that is not an Italian region is the player's country (owner, 2026-12-09: abroad
   * players carry their country in REGION, e.g. "FRANCE", "USA"). Plain names only; Italy itself,
   * Italian provinces and placeholders are not countries. "UNITED KINGDOM" → "United Kingdom", "USA" → "USA".
   */
  const countryOf = (raw) => {
    if (!raw || !/^\p{L}[\p{L} .'’-]{1,40}$/u.test(raw) || PLACEHOLDER.test(raw)) return null;
    const slug = slugify(raw);
    if (/^(italy|italia)$/.test(slug) || provinceSlugs.has(slug)) return null;
    return raw
      .split(/\s+/)
      .map((w) => ACRONYMS.get(w.toLowerCase()) ?? titleCase(w))
      .join(' ');
  };
  provByCode.set('SU', provinces.find((p) => p.slug === 'sulcis-iglesiente')); // Sud Sardegna (2016+)

  const PLACES = new Set(
    [...regions.flatMap((r) => [r.it, r.en]), ...provinces.map((p) => p.name), 'Italy', 'Italia', 'Italian', 'Italiane', 'Italiani', 'Italiana', 'Europe', 'European', 'Europa', 'Europea', 'Milan', 'Rome', 'Turin', 'Naples', 'Florence', 'Venice', 'Genoa', 'Padua', 'Sicily', 'Sardinia', 'Lombardy', 'Tuscany', 'Brussels', 'London', 'Paris']
      .flatMap((n) => n.split(/[\s/-]+/))
      .filter((w) => w.length > 3)
      .map((w) => w.toLowerCase()),
  );

  /** "Via X, 20123 Milano MI, Italy" → { city: 'Milano', province } */
  function parseAddress(addr) {
    if (!addr) return null;
    const m = addr.match(/\b(\d{5})\s+([^,\d]+?)\s+([A-Z]{2})\b/);
    if (!m) return { cap: null, city: null, province: null };
    return { cap: m[1], city: m[2].trim(), province: provByCode.get(m[3]) ?? null };
  }
  /** "CDP VENTURE CAPITAL DI ROMA" → "CDP Venture Capital di Roma" (words of ≤ 3 letters kept as acronyms). */
  function nameCase(s) {
    return s
      .split(' ')
      .map((w, i) => {
        const lw = w.toLowerCase();
        if (ACRONYMS.has(lw)) return ACRONYMS.get(lw);
        if (/\d/.test(w) || /^(\p{L}\.)+\p{L}?\.?$/u.test(w) || (w.replace(/[^\p{L}]/gu, '').length <= 3 && !SMALL.has(lw))) return w;
        return i > 0 && SMALL.has(lw) ? lw : cap(lw);
      })
      .join(' ');
  }
  /** Upper-case prose → sentence case, keeping acronyms, place names and the company's name. */
  function sentenceCase(s, name) {
    const own = new Set((name ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !SMALL.has(w)));
    let out = s.toLowerCase().replace(/(^|[.!?…]\s+|\(\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
    out = out.replace(/[\p{L}\d]+/gu, (w) => {
      const lw = w.toLowerCase();
      if (ACRONYMS.has(lw)) return ACRONYMS.get(lw);
      if (PLACES.has(lw) || own.has(lw)) return cap(w);
      return w;
    });
    return out;
  }
  function spelling(key, f) {
    const ref = displayText[key];
    const name = sameText(ref?.name, f.name) ? ref.name : isUpper(f.name) ? nameCase(f.name) : f.name;
    const website = !f.website ? null : sameText(ref?.website, f.website) ? ref.website : isUpper(f.website) ? f.website.toLowerCase() : f.website;
    const description = !f.description ? null : sameText(ref?.description, f.description) ? ref.description : isUpper(f.description) ? sentenceCase(f.description, name) : f.description;
    const refInd = new Map((ref?.industry ?? []).map((x) => [x.toUpperCase(), x]));
    const industry = f.industry.map((x) => refInd.get(x.toUpperCase()) ?? (isUpper(x) ? nameCase(x) : x));
    return { name, website, description, industry, nameFromRef: sameText(ref?.name, f.name) };
  }

  const rename = new Map(Object.entries(typeMap.rename).map(([k, v]) => [typeKey(k), v]));
  const official = new Set([...rename.values(), ...(typeMap.officialAliases ?? [])].map(typeKey));
  const byName = new Map(Object.entries(typeMap.byName).map(([k, v]) => [normName(k), Array.isArray(v) ? v[0] : v]));
  /**
   * SECONDARY TYPE → official public types. Allowlist: only values of the site taxonomy (the
   * values of typeMap.rename); STARTUP(S), unknown values, TO VERIFY / ABROAD and the player's own
   * MAIN TYPE are dropped. Display only (player profile).
   */
  const NOT_SECONDARY = new Set(['TO VERIFY', 'ABROAD']);
  function secondaryTypes(raw, siteType) {
    const vals = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(';') : []).map((v) => clean(typeof v === 'string' ? v : v?.name));
    const out = [];
    for (const v of vals) {
      if (!v) continue;
      const k = typeKey(v);
      if (isStartupType(k)) continue;
      const mapped = rename.get(k);
      if (!mapped || NOT_SECONDARY.has(typeKey(mapped)) || (siteType && typeKey(mapped) === typeKey(siteType))) continue;
      if (!out.includes(mapped)) out.push(mapped);
    }
    return out;
  }

  /**
   * @param {{ name?: unknown, website?: unknown, description?: unknown, type?: unknown, address?: unknown,
   *   region?: unknown, city?: unknown, industry?: unknown, status?: unknown, logoFlag?: unknown, secondaryType?: unknown, sourceId?: string }[]} rows
   *   Allowlisted public columns only. `industry` is a string ("A; B") or a list.
   */
  function shapeRows(rows) {
    const report = { empty: 0, template: [], header: 0, secretLike: [], duplicateRows: [], startups: [], inactive: [], reCased: [], junkDescription: [], addressMismatch: [], noRegion: [], abroad: [], retyped: [] };
    const seen = new Map();
    for (const row of rows) {
      const name = clean(row.name);
      if (!name) { report.empty++; continue; }
      if (/^nome( azienda)?$/i.test(name)) { report.template.push(name); continue; }
      if (isHeaderRow(row)) { report.header++; continue; }
      const values = [row.name, row.website, row.description, row.type, row.address, row.region, row.city, row.status, ...(Array.isArray(row.industry) ? row.industry : [row.industry])];
      if (values.some(looksLikeSecret)) {
        // Never echo the value: only where it was (the source record id, when there is one).
        report.secretLike.push(row.sourceId ?? '(row without id)');
        continue;
      }
      const key = normName(name);
      if (seen.has(key)) { report.duplicateRows.push(name); continue; }
      seen.set(key, row);
    }

    const records = [];
    for (const [key, r] of seen) {
      const rawName = clean(r.name);
      // MAIN TYPE, normalised. Old PLAYER TYPE exports could hold a list: only its first value
      // is used, the classification is always single.
      const typeRaw = Array.isArray(r.type) ? r.type[0] : r.type;
      const mainTypeExport = clean(typeof typeRaw === 'string' ? typeRaw.split(';')[0] : typeRaw)?.toUpperCase() ?? null;
      const mainType = mainTypeExport?.replace(/\s*\/\s*/g, '/') ?? null;
      // Exact match only. "VENTURE BUILDER/STARTUP STUDIO" is not a startup.
      if (isStartupType(mainType)) { report.startups.push(rawName); continue; }
      // Other publishability rule: organisations marked INACTIVE (master: INATTIVO) are not public.
      if (INACTIVE_STATUS.test(clean(r.status) ?? '')) { report.inactive.push(rawName); continue; }

      // Internal CRM notes ("| CHELONIA ITALIA — STATUS CONTATTO: …") are never published.
      let description = clean(typeof r.description === 'string' ? r.description.replace(/\s*\|?\s*CHELONIA ITALIA\b[\s\S]*$/i, '') : r.description);
      if (description && JUNK_DESCRIPTION.some((re) => re.test(description))) { report.junkDescription.push(rawName); description = null; }
      const industryText = Array.isArray(r.industry) ? r.industry.join(';') : typeof r.industry === 'string' ? r.industry : '';
      const industriesRaw = [...new Set(industryText.replace(/\s*\|[\s\S]*$/, '').split(/[;,]/).map((s) => clean(s)).filter((s) => s && !/^it$/i.test(s)))];
      const text = spelling(key, { name: rawName, website: clean(r.website), description, industry: industriesRaw });
      const name = text.name;
      if (!text.nameFromRef && isUpper(rawName)) report.reCased.push(`${rawName} → ${name}`);

      const regionRaw = clean(r.region);
      const regionMeta = regionRaw ? regionByName.get(slugify(regionRaw)) ?? null : null;
      // A country in REGION wins: the address is abroad, never read as an Italian province.
      const country = regionMeta ? null : countryOf(regionRaw);
      const address = clean(r.address);
      const parsed = parseAddress(address);
      const addrRegion = parsed?.province?.region ?? null;
      // The address is trusted for the map only when it agrees with REGION (or REGION is empty).
      const addressConsistent = !country && !!addrRegion && (!regionMeta || regionMeta.slug === addrRegion);
      if (address && addrRegion && regionMeta && !addressConsistent) report.addressMismatch.push(`${name}: REGION=${regionMeta.it}, address="${address}"`);
      const region = regionMeta ?? (addressConsistent ? regions.find((x) => x.slug === addrRegion) : null);
      const cityFromCol = cleanCity(r.city);
      const city = (addressConsistent ? cleanCity(parsed.city) : null) ?? cityFromCol;
      const province = addressConsistent ? parsed.province : null;
      if (country) report.abroad.push(`${name}: ${country}`);
      else if (!region) report.noRegion.push(name);

      const statusRaw = clean(r.status)?.toUpperCase() ?? null;
      // One type per player, from MAIN TYPE.
      const own = mainType && official.has(typeKey(mainType)) ? undefined : byName.get(key);
      const siteType = own ?? (mainType ? rename.get(typeKey(mainType)) ?? mainType : null);
      if (own) report.retyped.push(`${name}: ${mainTypeExport ?? '—'} → ${own}`);

      records.push({
        id: `irf_${sha256Hex14(key)}`,
        fields: {
          'COMPANY NAME': name,
          WEBSITE: text.website,
          'SHORT DESCRIPTION': text.description,
          'MAIN TYPE': siteType,
          'MAIN TYPE (EXPORT)': mainTypeExport,
          ADDRESS: address,
          'ADDRESS CHECK': address ? (addressConsistent ? 'ok' : addrRegion ? 'region-mismatch' : 'unparsed') : null,
          REGION: region?.it ?? null,
          // Country of an abroad player (REGION holding a country); absent = Italy.
          ...(country ? { COUNTRY: country } : {}),
          PROVINCE: province?.code ?? null,
          CITY: city,
          INDUSTRY: [...new Set(text.industry)],
          // "ACTIVE (SITO RAGGIUNGIBILE)" → ACTIVE; "PARTNER INNOVUP (SITO DA VERIFICARE)" → DA VERIFICARE.
          STATUS: ACTIVE_STATUS.test(statusRaw ?? '') ? 'ACTIVE' : 'DA VERIFICARE',
          // Owner-approved (2026-12-04): shown only in the player profile, never a filter/count/export.
          'SECONDARY TYPE': secondaryTypes(r.secondaryType, siteType),
        },
        _key: key,
        _logoFlag: clean(r.logoFlag)?.toUpperCase() ?? null,
      });
    }
    return { records, report };
  }

  return { shapeRows };
}

// Deterministic record id (same as the snapshot importer): sha256 of the normalised name.
const sha256Hex14 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 14);
