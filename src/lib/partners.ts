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
  }, // Partners added by the owner 2026-12-09 (name, website and group as provided; logos provided by the owner,
  // trimmed; federica.ai and Future Fashion without a logo; Future Fashion has no active website).
  {
    key: 'startup-dogs-podcast',
    group: 'media',
    name: 'Startup Dogs Podcast',
    url: 'https://vois.fm/podcast/startup-dogs/',
    logo: '/partners/startup-dogs-podcast.webp',
    w: 640,
    h: 640,
    kind: MEDIA,
  },
  {
    key: 'the-bologna-gathering',
    group: 'content',
    name: 'The Bologna Gathering',
    url: 'https://www.bolognagathering.com/',
    logo: '/partners/the-bologna-gathering.webp',
    w: 200,
    h: 200,
  },
  {
    key: 'startyouup',
    group: 'content',
    name: 'StartYouUp',
    url: 'https://www.startyouup.eu/',
    logo: '/partners/startyouup.webp',
    w: 640,
    h: 439,
  },
  {
    key: 'open-advisory',
    group: 'content',
    name: 'Open Advisory',
    url: 'https://www.openadvisory.eu/',
    logo: '/partners/open-advisory.webp',
    w: 195,
    h: 200,
  },
  {
    key: 'politecnico-di-milano',
    group: 'content',
    name: 'Politecnico di Milano',
    url: 'https://www.polimi.it/',
    logo: '/partners/politecnico-di-milano.webp',
    w: 480,
    h: 155,
  },
  {
    key: 'lake-como-venture-lab',
    group: 'content',
    name: 'Lake Como Venture Lab',
    url: 'https://lakecomoventurelab.com/',
    logo: '/partners/lake-como-venture-lab.webp',
    w: 480,
    h: 135,
  },
  {
    key: 'team-building-selvatico',
    group: 'content',
    name: 'Team Building Selvatico',
    url: 'https://www.teambuildingselvatico.com/',
    logo: '/partners/team-building-selvatico.webp',
    w: 480,
    h: 103,
  },
  { key: 'federica-ai', group: 'content', name: 'federica.ai', url: 'https://www.federica.ai/' },
  {
    key: 'hacking-talents',
    group: 'content',
    name: 'Hacking Talents',
    url: 'https://www.linkedin.com/company/hacking-talents/',
    logo: '/partners/hacking-talents.webp',
    w: 156,
    h: 126,
  },
  { key: 'sprint', group: 'content', name: 'Sprint Srl', url: 'https://in-sprint.com/', logo: '/partners/sprint.webp', w: 480, h: 171 },
  {
    key: 'lego-serious-play',
    group: 'content',
    name: 'LEGO® SERIOUS PLAY®',
    url: 'https://www.lego.com/it-it/themes/serious-play',
    logo: '/partners/lego-serious-play.webp',
    w: 640,
    h: 640,
  },
  {
    key: 'aba-invest-in-austria',
    group: 'content',
    name: 'ABA - Invest in Austria',
    url: 'https://investinaustria.at/',
    logo: '/partners/aba-invest-in-austria.webp',
    w: 480,
    h: 164,
  },
  {
    key: 'tpa-research',
    group: 'content',
    name: 'TPA Research',
    url: 'https://www.tparesearch.com/',
    logo: '/partners/tpa-research.webp',
    w: 165,
    h: 166,
  },
  { key: 'fasi', group: 'content', name: 'Fasi', url: 'https://www.fasi.it/', logo: '/partners/fasi.webp', w: 394, h: 120 },
  {
    key: 'aspen-institute',
    group: 'content',
    name: 'The Aspen Institute',
    url: 'https://www.aspeninstitute.it/',
    logo: '/partners/aspen-institute.webp',
    w: 626,
    h: 640,
  },
  {
    key: 'fondazione-pensiero-solido',
    group: 'content',
    name: 'Fondazione Pensiero Solido',
    url: 'https://fondazionepensierosolido.it/',
    logo: '/partners/fondazione-pensiero-solido.webp',
    w: 480,
    h: 111,
  },
  { key: 'vado-one', group: 'content', name: 'Vado.one', url: 'https://www.vado.one/', logo: '/partners/vado-one.webp', w: 170, h: 170 },
  { key: 'future-fashion', group: 'content', name: 'Future Fashion' },
  { key: 'calton', group: 'content', name: 'Calton', url: 'https://www.calton.io/', logo: '/partners/calton.webp', w: 95, h: 156 },
];

/** Partners by infographic group (logo, or the name when no logo is available). */
export const partnersOf = (group: PartnerGroup) => PARTNERS.filter((p) => p.group === group);

/**
 * Personal contributors of the initiative, in the order of the site copy. `photo`: a square
 * portrait in public/contributors/<key>.webp: the ORIGINAL photo cropped to a face-centred square
 * (scripts/prepare-contributor-photos.py, ORIGINAL=1, owner request 2026-12-08); without it an empty
 * circle is shown. `bio`: short bio per language (provided by the owner 2026-12-09; the card keeps the
 * space for it meanwhile). Paolo Landoni: not published until the owner confirms (copy note).
 */
export type Contributor = { key: string; name: string; photo?: string; bio?: { it?: string; en?: string } };
/** Bios: Italian as provided by the owner (2026-12-09, roles updated 2026-12-09); English is a faithful translation for /en. */
const BIOS: Record<string, { it: string; en: string }> = {
  'Andrea Orlando': {
    it: 'Interim CEO presso Vado.one, Amministratore Delegato - Partner (Italy) presso Startup Wise Guys, Professor a Contratto presso Università degli Studi di Napoli "Parthenope", Board Member presso Future Fashion, Board Member presso Calton.',
    en: 'Interim CEO at Vado.one, Managing Director - Partner (Italy) at Startup Wise Guys, Adjunct Professor at the University of Naples "Parthenope", Board Member at Future Fashion, Board Member at Calton.',
  },
  'Andrea Romoli': {
    it: 'Founder e Partner | Strategic Facilitator for CEOs e Leadership Teams presso Sprint Srl | Team Alignment, Complex Decisions and Organisational Change presso LEGO® SERIOUS PLAY®.',
    en: 'Founder and Partner | Strategic Facilitator for CEOs and Leadership Teams at Sprint Srl | Team Alignment, Complex Decisions and Organisational Change at LEGO® SERIOUS PLAY®.',
  },
  'Emil Abirascid': {
    it: 'Founder e Director di Startupbusiness, Co-Founder presso Designtech, Advisor presso ABA - Invest in Austria (Austrian Business Agency), Professor presso Domus Academy, Contributor presso Wired Italia.',
    en: 'Founder and Director of Startupbusiness, Co-Founder at Designtech, Advisor at ABA - Invest in Austria (Austrian Business Agency), Professor at Domus Academy, Contributor at Wired Italia.',
  },
  'Federica Pasini': {
    it: 'DeepTech Startup Program Coordinator presso Lake Como Venture Lab, Strategic Advisor presso Team Building Selvatico, Founder di federica.ai, CEO & Co-Founder presso Hacking Talents, Startup Dogs Podcast.',
    en: 'DeepTech Startup Program Coordinator at Lake Como Venture Lab, Strategic Advisor at Team Building Selvatico, Founder of federica.ai, CEO & Co-Founder at Hacking Talents, Startup Dogs Podcast.',
  },
  'Francesca Capella': {
    it: 'Strategy Manager presso POLIMI - Innovation & Strategy, Teaching Assistant and Tutor - Strategy and Marketing presso Politecnico di Milano.',
    en: 'Strategy Manager at POLIMI - Innovation & Strategy, Teaching Assistant and Tutor - Strategy and Marketing at Politecnico di Milano.',
  },
  'Francesco Cerruti': {
    it: 'General Director presso Italian Tech Alliance, Head of Europe presso TPA Research.',
    en: 'General Director at Italian Tech Alliance, Head of Europe at TPA Research.',
  },
  'Giorgio Ciron': {
    it: "Area Sales Director Life Science, Healthcare & Startup presso Assolombarda, Director presso Innovup - Italian Innovation & Startup Ecosystem, Professore a contratto presso Università degli Studi di Milano, Membro del consiglio di amministrazione presso Fasi - Fondo di assistenza sanitaria integrativa, Membro del consiglio di amministrazione presso ECOLE Enti Confindustriali Lombardi per l'Education, Junior Fellow presso The Aspen Institute.",
    en: "Area Sales Director Life Science, Healthcare & Startup at Assolombarda, Director at Innovup - Italian Innovation & Startup Ecosystem, Adjunct Professor at the University of Milan, Board Member at Fasi - Fondo di assistenza sanitaria integrativa, Board Member at ECOLE Enti Confindustriali Lombardi per l'Education, Junior Fellow at The Aspen Institute.",
  },
  'Giovanni Iozzia': {
    it: 'Vicepresidente presso Fondazione Pensiero Solido, Chief Editor presso EconomyUp - Network360, Board Member presso Innovup - Italian Innovation & Startup Ecosystem, Senior Contributor presso Forbes Italia.',
    en: 'Vice-President at Fondazione Pensiero Solido, Chief Editor at EconomyUp - Network360, Board Member at Innovup - Italian Innovation & Startup Ecosystem, Senior Contributor at Forbes Italia.',
  },
  'Luciano De Propris': {
    it: 'Consigliere di amministrazione presso Open Advisory, Board Member presso InnovUp, CleanTech Accelerator Srl - Board Member & Chief Technical Officer Acceleratore ZERO presso CDP Venture Capital SGR - Fondo Nazionale Innovazione, Head of Open Innovation & Sustainability presso ELIS Innovation HUB.',
    en: 'Board Member at Open Advisory, Board Member at InnovUp, CleanTech Accelerator Srl - Board Member & Chief Technical Officer of Acceleratore ZERO at CDP Venture Capital SGR - Fondo Nazionale Innovazione, Head of Open Innovation & Sustainability at ELIS Innovation HUB.',
  },
  'Stefano Onofri': {
    it: 'Fondatore e co-amministratore delegato di Cubbit, il primo abilitatore di soluzioni cloud geograficamente distribuite, (pro-bono) co-fondatore di The Bologna Gathering e (pro-bono) co-fondatore di StartYouUp.',
    en: 'Founder and co-CEO of Cubbit, the first enabler of geo-distributed cloud solutions, (pro bono) co-founder of The Bologna Gathering and (pro bono) co-founder of StartYouUp.',
  },
};

export const CONTRIBUTORS: Contributor[] = Object.keys(BIOS).map((name) => {
  const key = name.toLowerCase().replace(/[^a-z]+/g, '-');
  return { key, name, photo: `/contributors/${key}.webp`, bio: BIOS[name] };
});
