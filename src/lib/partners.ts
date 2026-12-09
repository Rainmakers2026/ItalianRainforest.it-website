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
 * circle is shown. `bio`: short bio per language (provided by the owner 2026-12-09; the card keeps the
 * space for it meanwhile). Paolo Landoni: not published until the owner confirms (copy note).
 */
export type Contributor = { key: string; name: string; photo?: string; bio?: { it?: string; en?: string } };
/** Bios: Italian as provided by the owner (2026-12-09); English is a faithful translation for /en. */
const BIOS: Record<string, { it: string; en: string }> = {
  'Andrea Orlando': {
    it: 'Fondatore e amministratore delegato di VADO. Ex socio amministratore per l’Italia di Startup Wise Guys.',
    en: 'Founder and CEO of VADO. Former Managing Partner for Italy at Startup Wise Guys.',
  },
  'Andrea Romoli': {
    it: 'Facilitatore strategico per amministratori delegati e gruppi dirigenziali. Specializzato nell’allineamento dei team, nei processi decisionali complessi e nel cambiamento organizzativo.',
    en: 'Strategic facilitator for CEOs and leadership teams. Specialised in team alignment, complex decision-making and organisational change.',
  },
  'Emil Abirascid': {
    it: 'Giornalista, fondatore e direttore editoriale di Startupbusiness. Cofondatore di Designtech.',
    en: 'Journalist, founder and editorial director of Startupbusiness. Co-founder of Designtech.',
  },
  'Federica Pasini': {
    it: 'federica.ai | Coordinatrice del programma Lake Como Venture Lab | Relatrice TEDx | Startup Dogs Podcast.',
    en: 'federica.ai | Programme coordinator of Lake Como Venture Lab | TEDx speaker | Startup Dogs Podcast.',
  },
  'Francesca Capella': {
    it: 'Ricercatrice e codirettrice scientifica dell’Osservatorio Open Innovation Lookout.',
    en: 'Researcher and scientific co-director of the Open Innovation Lookout Observatory.',
  },
  'Francesco Cerruti': {
    it: 'Direttore generale di Italian Tech Alliance.',
    en: 'Director General of Italian Tech Alliance.',
  },
  'Giorgio Ciron': {
    it: 'Direttore dell’area Scienze della vita, Sanità e Startup presso Assolombarda, direttore di InnovUp, membro del consiglio di amministrazione di FASI, professore a contratto presso l’Università degli Studi di Milano, giovane membro di Aspen, leader emergente presso ISPI, incluso nella classifica 100 Under 30 di Forbes.',
    en: 'Director of Life Sciences, Healthcare and Startups at Assolombarda, director of InnovUp, board member of FASI, adjunct professor at the University of Milan, Aspen young member, ISPI emerging leader, included in the Forbes 100 Under 30 list.',
  },
  'Giovanni Iozzia': {
    it: 'Giornalista e consulente editoriale, direttore di EconomyUp e vicepresidente della Fondazione Pensiero Solido.',
    en: 'Journalist and editorial consultant, editor-in-chief of EconomyUp and vice-president of Fondazione Pensiero Solido.',
  },
  'Luciano De Propris': {
    it: 'Responsabile dell’innovazione aperta e della sostenibilità presso ELIS.',
    en: 'Head of Open Innovation and Sustainability at ELIS.',
  },
  'Stefano Onofri': {
    it: 'Fondatore e co-amministratore delegato di Cubbit, il primo abilitatore di soluzioni cloud geograficamente distribuite.',
    en: 'Founder and co-CEO of Cubbit, the first enabler of geo-distributed cloud solutions.',
  },
};

export const CONTRIBUTORS: Contributor[] = Object.keys(BIOS).map((name) => {
  const key = name.toLowerCase().replace(/[^a-z]+/g, '-');
  return { key, name, photo: `/contributors/${key}.webp`, bio: BIOS[name] };
});
