import type { Locale } from '@/lib/i18n/config';

type Text = Record<Locale, string>;

/** Infographic grouping of the partners with a logo: content partners (associations, observatories, …) and media partners. */
export type PartnerGroup = 'content' | 'media';
export const PARTNER_GROUPS: readonly PartnerGroup[] = ['content', 'media'];

export type Partner = {
  key: string;
  name: string;
  group: PartnerGroup;
  /** Website, type and description are shown only when known (never invented). */
  url?: string;
  /** Logo in public/partners; without one the partner is shown by name (never an invented logo). */
  logo?: string;
  /** Logo intrinsic size (public/partners, trimmed). */
  w?: number;
  h?: number;
  kind?: Text;
  since?: number;
  description?: Text;
};

const ASSOCIATION: Text = { it: 'Associazione', en: 'Association' };
const MEDIA: Text = { it: 'Media', en: 'Media' };

/**
 * Ecosystem Partners of the initiative, in the order of the site copy (Google Doc "Italian
 * Rainforest - Copy del sito", 2026-12-04). Italian texts as provided; English for /en.
 * Social Innovation Monitor: not published until the owner confirms (copy note).
 */
export const PARTNERS: Partner[] = [
  { key: 'bologna-the-gathering', group: 'content', name: 'Bologna The Gathering', kind: ASSOCIATION },
  {
    key: 'economyup',
    group: 'media',
    name: 'EconomyUp',
    url: 'https://www.economyup.it/',
    logo: '/partners/economyup.webp',
    w: 480,
    h: 116,
    kind: MEDIA,
    description: {
      it: 'Media di riferimento per il mondo PMI e corporate interessate all’innovazione.',
      en: 'The reference media outlet for SMEs and corporates interested in innovation.',
    },
  },
  { key: 'elis-open-italy', group: 'content', name: 'Elis Open Italy', kind: ASSOCIATION },
  {
    key: 'innovup',
    group: 'content',
    name: 'InnovUp',
    url: 'https://innovup.net/',
    logo: '/partners/innovup.webp',
    w: 480,
    h: 163,
    kind: ASSOCIATION,
    since: 2012,
    description: {
      it: 'Associazione di riferimento per tutti gli abilitatori dell’ecosistema attiva dal 2012.',
      en: 'The reference association for all the enablers of the ecosystem, active since 2012.',
    },
  },
  {
    key: 'italian-tech-alliance',
    group: 'content',
    name: 'Italian Tech Alliance',
    url: 'https://www.italiantechalliance.com/',
    logo: '/partners/italian-tech-alliance.webp',
    w: 167,
    h: 50,
    kind: ASSOCIATION,
    since: 2019,
    description: {
      it: 'Associazione di riferimento per tutti i fondi VC e scaleup dell’ecosistema attiva dal 2019.',
      en: 'The reference association for the ecosystem’s VC funds and scale-ups, active since 2019.',
    },
  },
  {
    // Logo provided by Rainmakers (upscaled to 1280 px, transparent corners).
    key: 'junior-jedi',
    group: 'content',
    name: 'Junior Jedi',
    logo: '/partners/junior-jedi.webp',
    w: 1280,
    h: 1280,
    kind: ASSOCIATION,
  },
  { key: 'politecnico-di-milano', group: 'content', name: 'Politecnico di Milano', kind: { it: 'Osservatorio', en: 'Observatory' } },
  {
    key: 'startupbusiness',
    group: 'media',
    name: 'Startupbusiness',
    url: 'https://www.startupbusiness.it/',
    logo: '/partners/startupbusiness.webp',
    w: 480,
    h: 90,
    kind: MEDIA,
    since: 2009,
    description: {
      it: 'Media di riferimento dell’ecosistema startup e innovazione dal 2009.',
      en: 'The reference media outlet for the startup and innovation ecosystem since 2009.',
    },
  },
  {
    // Official logo from startupwiseguys.com (white SVG) in its black monochrome version, so it reads on the white card.
    key: 'startup-wise-guys',
    group: 'content',
    name: 'Startup Wise Guys',
    url: 'https://startupwiseguys.com/',
    logo: '/partners/startup-wise-guys.webp',
    w: 480,
    h: 155,
    kind: { it: 'Acceleratore', en: 'Accelerator' },
  },
];

/** Partners with a logo, by infographic group. */
export const partnersOf = (group: PartnerGroup) => PARTNERS.filter((p) => p.group === group && p.logo);

/**
 * Personal contributors of the initiative, in the order of the site copy. `photo`: a square
 * portrait in public/contributors/<key>.webp: the ORIGINAL photo cropped to a face-centred square
 * (scripts/prepare-contributor-photos.py, ORIGINAL=1, owner request 2026-12-08); without it an empty
 * circle is shown. `bio`: short bio per language (to be provided by the owner; the card keeps the
 * space for it meanwhile). Paolo Landoni: not published until the owner confirms (copy note).
 */
export type Contributor = { key: string; name: string; photo?: string; bio?: { it?: string; en?: string } };
export const CONTRIBUTORS: Contributor[] = [
  'Andrea Orlando',
  'Andrea Romoli',
  'Emil Abirascid',
  'Federica Pasini',
  'Francesca Capella',
  'Francesco Cerruti',
  'Giorgio Ciron',
  'Giovanni Iozzia',
  'Luciano De Propris',
  'Stefano Onofri',
].map((name) => {
  const key = name.toLowerCase().replace(/[^a-z]+/g, '-');
  return { key, name, photo: `/contributors/${key}.webp` };
});
