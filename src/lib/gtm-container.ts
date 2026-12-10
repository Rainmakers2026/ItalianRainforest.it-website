/**
 * Importable Google Tag Manager container (GTM → Admin → Import container), built from the
 * site's own event list, so the container and the site never drift. Written to
 * docs/gtm/italian-rainforest-gtm-container.json by `npm run gtm:container [-- G-XXXXXXXXXX]`
 * (public IDs only, no secret).
 *
 * What it sets up (all GA4, no advertising tag, every tag requires analytics_storage consent):
 * - Every URL sent clean: page_location without query string (only utm_*), page_referrer without
 *   query string. Advertising consent never requested; no cross-domain linker.
 * - Google tag: page_view on load, or as soon as the visitor accepts; non-Production traffic
 *   marked traffic_type=internal; landing UTMs passed as campaign_* when consent comes later.
 * - page_view on client-side navigation (virtual_page_view).
 * - Every site event (ANALYTICS_EVENTS) as a GA4 event with its parameters (ANALYTICS_PARAMS).
 * - Scroll depth 25 / 50 / 75 / 90 %.
 * Channels (Organic, Direct, Referral, Social, Email, Paid…) come from GA4's default channel
 * grouping, on the landing URL / referrer / UTMs: nothing to configure in GTM.
 */
import { ANALYTICS_EVENTS, ANALYTICS_PARAMS } from './analytics';

export const GTM_PUBLIC_ID = 'GTM-W99CBPLX';
export const CONTAINER_PATH = 'docs/gtm/italian-rainforest-gtm-container.json';
/** GA4 property "Italian Rainforest", web stream 16519175452 (confirmed by the owner 2026-12-10). */
export const GA4_MEASUREMENT_ID = 'G-ZS4QVSFVG6';

/** Placeholders and documentation examples: never a real Measurement ID. */
const GA4_EXAMPLES = new Set(['G-ABCDEF1234', 'G-ABCDEFGHIJ', 'G-1234567890', 'G-0123456789', 'G-TEST', 'G-TEST123456']);

/**
 * Throws unless `id` is a plausible, real GA4 Measurement ID: `G-` + 6–12 upper-case letters / digits,
 * and not a placeholder (runs of X, a single repeated character, `TEST`, documentation examples).
 */
export function assertMeasurementId(id: string): string {
  if (!/^G-[A-Z0-9]{6,12}$/.test(id)) throw new Error(`Invalid GA4 Measurement ID "${id}": expected G- followed by 6-12 letters / digits`);
  const body = id.slice(2);
  if (/XXX/.test(body) || /^(.)\1+$/.test(body) || /TEST/.test(body) || GA4_EXAMPLES.has(id))
    throw new Error(`GA4 Measurement ID "${id}" is a placeholder, not a real ID`);
  return id;
}

type P = Record<string, unknown>;
const A = { accountId: '0', containerId: '0' };
const tpl = (key: string, value: string): P => ({ type: 'TEMPLATE', key, value });
const bool = (key: string, value: boolean): P => ({ type: 'BOOLEAN', key, value: String(value) });
const row = (k1: string, v1: string, k2: string, v2: string): P => ({ type: 'MAP', map: [tpl(k1, v1), tpl(k2, v2)] });
const table = (key: string, rows: [string, string][], k = 'parameter', v = 'parameterValue'): P => ({
  type: 'LIST',
  key,
  list: rows.map(([a, b]) => row(k, a, v, b)),
});
const needsAnalytics = {
  consentStatus: 'NEEDED',
  consentType: { type: 'LIST', list: [{ type: 'TEMPLATE', value: 'analytics_storage' }] },
};
const eventIs = (name: string, type = 'EQUALS'): P[] => [{ type, parameter: [tpl('arg0', '{{_event}}'), tpl('arg1', name)] }];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** URL sent to GA4: no query string (search text, tokens…) except utm_*, no hash. ES5 (GTM custom JavaScript). */
export const CLEAN_LOCATION_JS =
  "function(){var u=new URL(location.href),o=[];['utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id'].forEach(function(k){var v=u.searchParams.get(k);if(v)o.push(k+'='+encodeURIComponent(v));});return u.origin+u.pathname+(o.length?'?'+o.join('&'):'');}";
export const CLEAN_REFERRER_JS =
  'function(){var r=document.referrer;if(!r)return undefined;try{var u=new URL(r);return u.origin+u.pathname;}catch(e){return undefined;}}';

export const ACTIVITY_REGEX = `^(${ANALYTICS_EVENTS.map(escapeRe).join('|')})$`;

export function buildContainer(measurementId: string = GA4_MEASUREMENT_ID) {
  assertMeasurementId(measurementId);
  const DLV = (name: string) => `DLV - ${name}`;
  const dlvNames = [
    'irf_environment',
    'irf_consent_analytics',
    'page_location',
    'page_title',
    'page_locale',
    'irf_utm_source',
    'irf_utm_medium',
    'irf_utm_campaign',
    'irf_utm_term',
    'irf_utm_content',
    ...ANALYTICS_PARAMS,
  ];
  let vid = 200;
  const variable: P[] = [
    {
      ...A,
      variableId: String(++vid),
      name: 'GA4 Measurement ID',
      type: 'c',
      notes: 'Google Analytics 4 → Admin → Data streams → Web → Measurement ID.',
      parameter: [tpl('value', measurementId)],
    },
    {
      ...A,
      variableId: String(++vid),
      name: 'Traffic type',
      type: 'jsm',
      notes: 'internal outside Production (Preview, local): exclude it in GA4 with the "Internal traffic" data filter.',
      parameter: [tpl('javascript', `function(){return {{${DLV('irf_environment')}}}==='production'?undefined:'internal';}`)],
    },
    {
      ...A,
      variableId: String(++vid),
      name: 'Page location (clean)',
      type: 'jsm',
      notes: 'Current URL without query string or hash (the explorer puts the search text in ?q=); only utm_* kept for the channels.',
      parameter: [tpl('javascript', CLEAN_LOCATION_JS)],
    },
    {
      ...A,
      variableId: String(++vid),
      name: 'Page referrer (clean)',
      type: 'jsm',
      notes: 'Referrer without query string or hash: origin + path only (enough for the channels).',
      parameter: [tpl('javascript', CLEAN_REFERRER_JS)],
    },
    ...dlvNames.map((n) => ({
      ...A,
      variableId: String(++vid),
      name: DLV(n),
      type: 'v',
      parameter: [{ type: 'INTEGER', key: 'dataLayerVersion', value: '2' }, bool('setDefaultValue', false), tpl('name', n)],
    })),
  ];

  const trigger: P[] = [
    { ...A, triggerId: '101', name: 'All Pages (gtm.js)', type: 'PAGEVIEW' },
    {
      ...A,
      triggerId: '102',
      name: 'Consent granted - analytics',
      type: 'CUSTOM_EVENT',
      customEventFilter: eventIs('irf_consent_update'),
      filter: [{ type: 'EQUALS', parameter: [tpl('arg0', `{{${DLV('irf_consent_analytics')}}}`), tpl('arg1', 'true')] }],
    },
    {
      ...A,
      triggerId: '103',
      name: 'Client-side navigation (virtual_page_view)',
      type: 'CUSTOM_EVENT',
      customEventFilter: eventIs('virtual_page_view'),
    },
    {
      ...A,
      triggerId: '104',
      name: 'Site activity events',
      type: 'CUSTOM_EVENT',
      customEventFilter: eventIs(ACTIVITY_REGEX, 'MATCH_REGEX'),
    },
    {
      ...A,
      triggerId: '105',
      name: 'Scroll depth 25/50/75/90',
      type: 'SCROLL_DEPTH',
      parameter: [
        bool('verticalThresholdOn', true),
        tpl('verticalThresholdUnits', 'PERCENT'),
        tpl('verticalThresholdsPercent', '25,50,75,90'),
        bool('horizontalThresholdOn', false),
        tpl('triggerStartOption', 'WINDOW_LOAD'),
      ],
    },
  ];

  const traffic: [string, string] = ['traffic_type', '{{Traffic type}}'];
  const pageLocation: [string, string] = ['page_location', '{{Page location (clean)}}'];
  const referrer: [string, string] = ['page_referrer', '{{Page referrer (clean)}}'];
  const ga4Event = (tagId: string, name: string, eventName: string, params: [string, string][], triggerId: string, notes: string): P => ({
    ...A,
    tagId,
    name,
    type: 'gaawe',
    notes,
    parameter: [
      bool('sendEcommerceData', false),
      tpl('eventName', eventName),
      tpl('measurementIdOverride', '{{GA4 Measurement ID}}'),
      table('eventSettingsTable', [...params, traffic]),
    ],
    firingTriggerId: [triggerId],
    tagFiringOption: 'ONCE_PER_EVENT',
    consentSettings: needsAnalytics,
  });

  const tag: P[] = [
    {
      ...A,
      tagId: '1',
      name: 'GA4 - Google tag',
      type: 'googtag',
      notes: 'Page view on load, or as soon as the visitor accepts the cookie banner. Once per page load.',
      parameter: [
        tpl('tagId', '{{GA4 Measurement ID}}'),
        table('configSettingsTable', [
          ['send_page_view', 'true'],
          pageLocation,
          referrer,
          traffic,
          ['campaign_source', `{{${DLV('irf_utm_source')}}}`],
          ['campaign_medium', `{{${DLV('irf_utm_medium')}}}`],
          ['campaign_name', `{{${DLV('irf_utm_campaign')}}}`],
          ['campaign_term', `{{${DLV('irf_utm_term')}}}`],
          ['campaign_content', `{{${DLV('irf_utm_content')}}}`],
        ]),
      ],
      firingTriggerId: ['101', '102'],
      tagFiringOption: 'ONCE_PER_LOAD',
      consentSettings: needsAnalytics,
    },
    ga4Event(
      '2',
      'GA4 - page_view (client-side navigation)',
      'page_view',
      [
        ['page_location', `{{${DLV('page_location')}}}`],
        ['page_title', `{{${DLV('page_title')}}}`],
        ['page_locale', `{{${DLV('page_locale')}}}`],
      ],
      '103',
      'Next.js navigations without reload. Turn OFF "Page changes based on browser history events" in GA4 enhanced measurement.',
    ),
    ga4Event(
      '3',
      'GA4 - site activity',
      '{{Event}}',
      [pageLocation, ...ANALYTICS_PARAMS.map((p) => [p, `{{${DLV(p)}}}`] as [string, string])],
      '104',
      'Every event of src/lib/analytics.ts (ANALYTICS_EVENTS), with its parameters. Regenerate with npm run gtm:container.',
    ),
    ga4Event(
      '4',
      'GA4 - scroll depth',
      'scroll_depth',
      [pageLocation, ['percent_scrolled', '{{Scroll Depth Threshold}}']],
      '105',
      'Turn OFF "Scrolls" in GA4 enhanced measurement (it only measures 90 %).',
    ),
  ];

  const builtInVariable = [
    'EVENT:Event',
    'PAGE_URL:Page URL',
    'PAGE_HOSTNAME:Page Hostname',
    'PAGE_PATH:Page Path',
    'REFERRER:Referrer',
    'SCROLL_DEPTH_THRESHOLD:Scroll Depth Threshold',
    'SCROLL_DEPTH_UNITS:Scroll Depth Units',
    'SCROLL_DEPTH_DIRECTION:Scroll Depth Direction',
  ].map((s) => ({ ...A, type: s.split(':')[0], name: s.split(':')[1] }));

  return {
    exportFormatVersion: 2,
    exportTime: '2026-12-09 00:00:00',
    containerVersion: {
      path: 'accounts/0/containers/0/versions/0',
      ...A,
      containerVersionId: '0',
      container: { path: 'accounts/0/containers/0', ...A, name: 'Italian Rainforest', publicId: GTM_PUBLIC_ID, usageContext: ['WEB'] },
      tag,
      trigger,
      variable,
      builtInVariable,
    },
  };
}
