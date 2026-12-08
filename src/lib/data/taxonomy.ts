import type { Locale } from '@/lib/i18n/config';

/**
 * Official Italian Rainforest taxonomy (owner update 2026-12-04): 4 kinds of enablers (macro) and
 * 21 public PLAYER TYPEs, plus TO VERIFY and ABROAD outside the families. STARTUPS belongs to the
 * owner's taxonomy but is never public (CLAUDE.md "Public data rules"): it has no entry here. The
 * public name of a type is its official ENGLISH name on both the Italian and the English site
 * (label it = label en, never abbreviated); the definitions follow the page language.
 * `source` lists the raw PLAYER TYPE values used in the database export and in the
 * Airtable base "Rainmakers OS" (plus legacy spellings); `key` is the stable public
 * identifier used in URLs. Colours follow the family (one hue per family, varied in
 * lightness) so map and charts read by family first; every colour is always paired
 * with a label.
 */
export const CATEGORIES = [
  // ── Personal enablers
  {
    key: 'university',
    family: 'personal',
    source: ["UNIVERSITY COURSES", "CORSI UNIVERSITARI", "CORSI UNIVERSITARI PUBBLICI"],
    color: '#C99400',
    label: { it: 'UNIVERSITY COURSES', en: 'UNIVERSITY COURSES' },
    short: { it: 'UNIVERSITY COURSES', en: 'UNIVERSITY COURSES' },
    definition: {
      it: "Corsi e programmi universitari dedicati all’imprenditorialità e all’innovazione.",
      en: "University courses and programmes on entrepreneurship and innovation.",
    },
  },
  {
    key: 'training',
    family: 'personal',
    source: ["INFORMAL EDUCATION", "FORMAZIONE INFORMALE", "PERCORSI FORMATIVI PRIVATI", "CORSI DI FORMAZIONE", "Training"],
    color: '#E5B000',
    label: { it: 'INFORMAL EDUCATION', en: 'INFORMAL EDUCATION' },
    short: { it: 'INFORMAL EDUCATION', en: 'INFORMAL EDUCATION' },
    definition: {
      it: "Percorsi formativi, corsi e programmi non universitari per chi fa o vuole fare impresa.",
      en: "Non-university courses and training programmes for current and would-be founders.",
    },
  },
  {
    key: 'mentors',
    family: 'personal',
    source: ["MENTORS GROUPS", "GRUPPI DI MENTOR", "EMPOWERMENT PROGRAM", "Empowerment Programs"],
    color: '#F2CA4C',
    label: { it: 'MENTORS GROUPS', en: 'MENTORS GROUPS' },
    short: { it: 'MENTORS GROUPS', en: 'MENTORS GROUPS' },
    definition: {
      it: "Gruppi e programmi di mentor che affiancano i founder con esperienza e contatti.",
      en: "Mentor groups and programmes supporting founders with experience and contacts.",
    },
  },
  {
    key: 'founders',
    family: 'personal',
    source: ["FOUNDERS GROUPS", "GRUPPI DI FOUNDERS"],
    color: '#A67C00',
    label: { it: 'FOUNDERS GROUPS', en: 'FOUNDERS GROUPS' },
    short: { it: 'FOUNDERS GROUPS', en: 'FOUNDERS GROUPS' },
    definition: {
      it: "Community e gruppi di founder che si confrontano e si aiutano a vicenda.",
      en: "Communities and groups of founders sharing experience and helping each other.",
    },
  },
  {
    key: 'events',
    family: 'personal',
    source: ["EVENTS / PRIZES AND AWARDS", "EVENTI / PREMI", "EVENTI", "PREMI", "EVENTS"],
    color: '#FFDA66',
    label: { it: 'EVENTS / PRIZES AND AWARDS', en: 'EVENTS / PRIZES AND AWARDS' },
    short: { it: 'EVENTS / PRIZES AND AWARDS', en: 'EVENTS / PRIZES AND AWARDS' },
    definition: {
      it: "Eventi, competizioni, premi e riconoscimenti per startup e innovatori.",
      en: "Events, competitions, prizes and awards for startups and innovators.",
    },
  },
  // ── Business enablers
  {
    key: 'incubator',
    family: 'business',
    source: ["PUBLIC INCUBATORS / ACCELERATORS", "INCUBATORS / ACCELERATORS", "INCUBATORI / ACCELERATORI PUBBLICI", "INCUBATOR / ACCELERATOR", "Incubator / Accelerator"],
    color: '#0FA3C4',
    label: { it: 'PUBLIC INCUBATORS / ACCELERATORS', en: 'PUBLIC INCUBATORS / ACCELERATORS' },
    short: { it: 'PUBLIC INCUBATORS / ACCELERATORS', en: 'PUBLIC INCUBATORS / ACCELERATORS' },
    definition: {
      it: "Incubatori e acceleratori pubblici che sostengono le startup con programmi, spazi e servizi.",
      en: "Public incubators and accelerators supporting startups with programmes, space and services.",
    },
  },
  {
    key: 'private-incubator',
    family: 'business',
    source: ["PRIVATE INCUBATORS / ACCELERATORS", "INCUBATORI / ACCELERATORI PRIVATI"],
    color: '#0B7E99',
    label: { it: 'PRIVATE INCUBATORS / ACCELERATORS', en: 'PRIVATE INCUBATORS / ACCELERATORS' },
    short: { it: 'PRIVATE INCUBATORS / ACCELERATORS', en: 'PRIVATE INCUBATORS / ACCELERATORS' },
    definition: {
      it: "Incubatori e acceleratori privati.",
      en: "Private incubators and accelerators.",
    },
  },
  {
    key: 'venture-builder',
    family: 'business',
    source: ["VENTURE BUILDERS / STARTUP STUDIOS", "VENTURE BUILDER / STARTUP STUDIO", "VENTURE BUILDER", "STARTUP STUDIO", "Startup Studio / Venture Builder"],
    color: '#4CC3DE',
    label: { it: 'VENTURE BUILDERS / STARTUP STUDIOS', en: 'VENTURE BUILDERS / STARTUP STUDIOS' },
    short: { it: 'VENTURE BUILDERS / STARTUP STUDIOS', en: 'VENTURE BUILDERS / STARTUP STUDIOS' },
    definition: {
      it: "Organizzazioni che creano startup dall’interno, con team, capitali e metodo propri.",
      en: "Organisations building startups from within, with their own teams, capital and method.",
    },
  },
  {
    key: 'venture-clients',
    family: 'business',
    source: ["VENTURE CLIENTS", "VENTURE CLIENT"],
    color: '#86DCEE',
    label: { it: 'VENTURE CLIENTS', en: 'VENTURE CLIENTS' },
    short: { it: 'VENTURE CLIENTS', en: 'VENTURE CLIENTS' },
    definition: {
      it: "Aziende che acquistano e adottano le soluzioni delle startup diventandone clienti.",
      en: "Companies that buy and adopt startups’ solutions, becoming their customers.",
    },
  },
  // ── Financial enablers
  {
    key: 'vc',
    family: 'financial',
    source: ["VC FUNDS", "VC", "INVESTOR", "Investor"],
    color: '#2E8B57',
    label: { it: 'VC FUNDS', en: 'VC FUNDS' },
    short: { it: 'VC FUNDS', en: 'VC FUNDS' },
    definition: {
      it: "Fondi che investono in equity in startup e scaleup.",
      en: "Funds investing equity in startups and scale-ups.",
    },
  },
  {
    key: 'angels',
    family: 'financial',
    source: ["BUSINESS ANGEL NETWORKS", "BUSINESS ANGEL NETWORK", "BAN", "BAN/CLUB DEAL", "BAN / Club Deal"],
    color: '#4CAF7A',
    label: { it: 'BUSINESS ANGEL NETWORKS', en: 'BUSINESS ANGEL NETWORKS' },
    short: { it: 'BUSINESS ANGEL NETWORKS', en: 'BUSINESS ANGEL NETWORKS' },
    definition: {
      it: "Network e club di business angel che investono capitali propri, spesso insieme, nelle prime fasi delle startup.",
      en: "Networks and clubs of business angels investing their own money, often together, in early-stage startups.",
    },
  },
  {
    key: 'regional-finance',
    family: 'financial',
    source: ["RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)", "FINANZIARIE REGIONALI"],
    color: '#1F6B41',
    label: { it: 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)', en: 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)' },
    short: { it: 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)', en: 'RDFIS (REGIONAL DEVELOPMENT FINANCIAL INSTITUTIONS)' },
    definition: {
      it: "Società finanziarie e di sviluppo delle Regioni che sostengono le startup del territorio con fondi, coinvestimenti e bandi.",
      en: "Financial and development companies of the Italian regions backing local startups through funds, co-investment and calls.",
    },
  },
  {
    key: 'cvc',
    family: 'financial',
    source: ["CORPORATE VENTURE CAPITAL", "CVC"],
    color: '#145232',
    label: { it: 'CORPORATE VENTURE CAPITAL', en: 'CORPORATE VENTURE CAPITAL' },
    short: { it: 'CORPORATE VENTURE CAPITAL', en: 'CORPORATE VENTURE CAPITAL' },
    definition: {
      it: "Veicoli di investimento di aziende che investono in startup.",
      en: "Investment arms of corporations that back startups.",
    },
  },
  {
    key: 'crowdfunding',
    family: 'financial',
    source: ["EQUITY CROWDFUNDING PLATFORMS", "PIATTAFORME EQUITY CROWDFUNDING", "CROWDFUNDING", "CROWDFUNDING PLATFORM", "Crowdfunding"],
    color: '#6CC497',
    label: { it: 'EQUITY CROWDFUNDING PLATFORMS', en: 'EQUITY CROWDFUNDING PLATFORMS' },
    short: { it: 'EQUITY CROWDFUNDING PLATFORMS', en: 'EQUITY CROWDFUNDING PLATFORMS' },
    definition: {
      it: "Piattaforme autorizzate di equity crowdfunding per raccogliere capitale da molti investitori.",
      en: "Authorised equity crowdfunding platforms for raising capital from many investors.",
    },
  },
  {
    key: 'family-office',
    family: 'financial',
    // Master value since 2026-12-04; FAMILY OFFICES / FAMILY OFFICE kept for older data.
    source: ["FAMILY OFFICES / HOLDINGS", "FAMILY OFFICES", "FAMILY OFFICE"],
    color: '#3A9D5F',
    label: { it: 'FAMILY OFFICES / HOLDINGS', en: 'FAMILY OFFICES / HOLDINGS' },
    short: { it: 'FAMILY OFFICES / HOLDINGS', en: 'FAMILY OFFICES / HOLDINGS' },
    definition: {
      it: "Family office e holding che gestiscono patrimoni familiari o partecipazioni e investono anche in startup.",
      en: "Family offices and holding companies managing family wealth or shareholdings that also invest in startups.",
    },
  },
  {
    key: 'banks',
    family: 'financial',
    source: ["STARTUP BANKS", "BANCHE PER STARTUP"],
    color: '#8BD3AC',
    label: { it: 'STARTUP BANKS', en: 'STARTUP BANKS' },
    short: { it: 'STARTUP BANKS', en: 'STARTUP BANKS' },
    definition: {
      it: "Banche con programmi, sportelli e strumenti di credito dedicati alle startup.",
      en: "Banks with programmes, desks and lending products dedicated to startups.",
    },
  },
  // ── Environmental enablers
  {
    key: 'institution',
    family: 'environmental',
    source: ["INSTITUTIONS", "ISTITUZIONI", "Institution"],
    color: '#E0782F',
    label: { it: 'INSTITUTIONS', en: 'INSTITUTIONS' },
    short: { it: 'INSTITUTIONS', en: 'INSTITUTIONS' },
    definition: {
      it: "Enti pubblici, agenzie e istituzioni che sostengono l’ecosistema dell’innovazione.",
      en: "Public bodies, agencies and institutions supporting the innovation ecosystem.",
    },
  },
  {
    key: 'media',
    family: 'environmental',
    source: ["MEDIA", "Media & Communities"],
    color: '#C2410C',
    label: { it: 'MEDIA', en: 'MEDIA' },
    short: { it: 'MEDIA', en: 'MEDIA' },
    definition: {
      it: "Testate, media e community che raccontano l’ecosistema e fanno cultura d’impresa.",
      en: "Outlets, media and communities covering the ecosystem and building business culture.",
    },
  },
  {
    key: 'associations',
    family: 'environmental',
    source: ["CATEGORY ASSOCIATIONS", "ASSOCIAZIONI DI CATEGORIA", "ASSOCIATIONS", "Association"],
    color: '#F39C5A',
    label: { it: 'CATEGORY ASSOCIATIONS', en: 'CATEGORY ASSOCIATIONS' },
    short: { it: 'CATEGORY ASSOCIATIONS', en: 'CATEGORY ASSOCIATIONS' },
    definition: {
      it: "Associazioni di categoria e organizzazioni che rappresentano chi fa impresa e innovazione.",
      en: "Trade associations and organisations representing businesses and innovators.",
    },
  },
  {
    key: 'science-parks',
    family: 'environmental',
    source: ["SCIENCE & TECHNOLOGY PARKS", "PARCHI SCIENTIFICI TECNOLOGICI", "PST", "Science Park"],
    color: '#9A3412',
    label: { it: 'SCIENCE & TECHNOLOGY PARKS', en: 'SCIENCE & TECHNOLOGY PARKS' },
    short: { it: 'SCIENCE & TECHNOLOGY PARKS', en: 'SCIENCE & TECHNOLOGY PARKS' },
    definition: {
      it: "Parchi scientifici e tecnologici che ospitano imprese, laboratori e servizi per l’innovazione.",
      en: "Science and technology parks hosting companies, labs and innovation services.",
    },
  },
  {
    key: 'coworking',
    family: 'environmental',
    source: ["COWORKING SPACES", "COWORKING", "CoWorking"],
    color: '#F7B27D',
    label: { it: 'COWORKING SPACES', en: 'COWORKING SPACES' },
    short: { it: 'COWORKING SPACES', en: 'COWORKING SPACES' },
    definition: {
      it: "Spazi di lavoro condiviso per startup, freelance e team.",
      en: "Shared workspaces for startups, freelancers and teams.",
    },
  },
  // ── Outside the four families
  {
    key: 'other',
    family: null,
    source: ['ALTRI ABILITATORI', 'Other'],
    color: '#6B7690',
    label: { it: 'Altri abilitatori', en: 'Other enablers' },
    short: { it: 'Altro', en: 'Other' },
    definition: {
      it: 'Altri soggetti che abilitano l’ecosistema.',
      en: 'Other organisations enabling the ecosystem.',
    },
  },
  {
    // MAIN TYPE "TO VERIFY" in the master, and any value not (yet) in the taxonomy.
    key: 'unclassified',
    family: null,
    source: ['TO VERIFY'],
    color: '#A3ACBF',
    label: { it: 'TO VERIFY', en: 'TO VERIFY' },
    short: { it: 'TO VERIFY', en: 'TO VERIFY' },
    definition: {
      it: 'Player la cui tipologia è in corso di verifica.',
      en: 'Players whose type is being verified.',
    },
  },
  {
    key: 'abroad',
    family: null,
    source: ['ABROAD'],
    color: '#C3C9D6',
    label: { it: 'ABROAD', en: 'ABROAD' },
    short: { it: 'ABROAD', en: 'ABROAD' },
    definition: {
      it: 'Player con sede all’estero.',
      en: 'Players based outside Italy.',
    },
  },
] as const;

export type CategoryKey = (typeof CATEGORIES)[number]['key'];
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as CategoryKey[];
export const CATEGORY_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c])) as Record<CategoryKey, Category>;

/**
 * Italian names of the player types, used ONLY by the two-ring chart of the Italian page
 * ("Le categorie della Rainforest", owner request 2026-12-08). Everywhere else — map, database,
 * filters, downloads, infographic — the public name stays the official English `label`.
 * Based on the Italian spellings of the master where it has one (see `source`).
 */
export const RING_NAME_IT: Record<CategoryKey, string> = {
  university: 'CORSI UNIVERSITARI',
  training: 'FORMAZIONE INFORMALE',
  mentors: 'GRUPPI DI MENTOR',
  founders: 'GRUPPI DI FOUNDER',
  events: 'EVENTI / PREMI E RICONOSCIMENTI',
  incubator: 'INCUBATORI / ACCELERATORI PUBBLICI',
  'private-incubator': 'INCUBATORI / ACCELERATORI PRIVATI',
  'venture-builder': 'VENTURE BUILDER / STARTUP STUDIO',
  'venture-clients': 'VENTURE CLIENT',
  vc: 'FONDI DI VENTURE CAPITAL',
  angels: 'RETI DI BUSINESS ANGEL',
  'regional-finance': 'FINANZIARIE REGIONALI',
  cvc: 'CORPORATE VENTURE CAPITAL',
  crowdfunding: 'PIATTAFORME DI EQUITY CROWDFUNDING',
  'family-office': 'FAMILY OFFICE / HOLDING',
  banks: 'BANCHE PER STARTUP',
  institution: 'ISTITUZIONI',
  media: 'MEDIA',
  associations: 'ASSOCIAZIONI DI CATEGORIA',
  'science-parks': 'PARCHI SCIENTIFICI E TECNOLOGICI',
  coworking: 'SPAZI DI COWORKING',
  other: 'ALTRI ABILITATORI',
  unclassified: 'DA VERIFICARE',
  abroad: 'ESTERO',
};
/** Name of a player type in the two-ring chart: Italian on the Italian page, else the official label. */
export const ringName = (key: CategoryKey, locale: Locale) =>
  locale === 'it' ? RING_NAME_IT[key] : CATEGORY_BY_KEY[key].short[locale];

const sourceKey = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\s*\/\s*/g, '/');
const SOURCE_TO_KEY = new Map<string, CategoryKey>(
  CATEGORIES.flatMap((c) => c.source.map((s) => [sourceKey(s), c.key] as const)),
);

/** MAIN TYPE value → category (spaces and case normalised). STARTUP(S) and unknown values return null. */
export function categoryFromSource(raw: string): CategoryKey | null {
  return SOURCE_TO_KEY.get(sourceKey(raw)) ?? null;
}

export const categoryLabel = (key: CategoryKey, locale: Locale) => CATEGORY_BY_KEY[key].label[locale];

/**
 * The four kinds of enablers (same model as the ecosystem infographic). "other",
 * "unclassified" (TO VERIFY) and "abroad" stay outside them. Labels live in the dictionaries (what.families).
 */
// Order: personal, business, financial, environmental — the order in which a founder meets them.
export const CATEGORY_FAMILIES = [
  { key: 'personal', icon: 'book', color: '#E5B000', categories: ['university', 'training', 'mentors', 'founders', 'events'] },
  { key: 'business', icon: 'rocket', color: '#0FA3C4', categories: ['incubator', 'private-incubator', 'venture-builder', 'venture-clients'] },
  { key: 'financial', icon: 'coins', color: '#2E8B57', categories: ['vc', 'angels', 'regional-finance', 'cvc', 'crowdfunding', 'family-office', 'banks'] },
  { key: 'environmental', icon: 'landmark', color: '#E0782F', categories: ['institution', 'media', 'associations', 'science-parks', 'coworking'] },
] as const satisfies readonly { key: string; icon: string; color: string; categories: readonly CategoryKey[] }[];
export type FamilyKey = (typeof CATEGORY_FAMILIES)[number]['key'];
export const FAMILY_BY_KEY = Object.fromEntries(CATEGORY_FAMILIES.map((f) => [f.key, f])) as Record<
  FamilyKey,
  (typeof CATEGORY_FAMILIES)[number]
>;

/** Status values of the STATUS column. Most rows are still being verified. */
export const STATUSES = ['active', 'unverified', 'inactive'] as const;
export type StatusKey = (typeof STATUSES)[number];
