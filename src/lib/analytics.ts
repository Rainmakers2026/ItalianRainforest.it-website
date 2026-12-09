/**
 * Privacy-aware analytics abstraction. Provider is chosen with
 * NEXT_PUBLIC_ANALYTICS_PROVIDER = plausible | umami | gtm | none (default).
 * With a GTM container (NEXT_PUBLIC_GTM_ID) events also go to the dataLayer, once: GTM tags
 * decide what to do with them, under Consent Mode (src/lib/gtm.ts).
 * Never pass PII (emails, names typed by users, free text) to `track`.
 */

/** Every event the site sends (the GTM container triggers on exactly this list: docs/gtm/). */
export const ANALYTICS_EVENTS = [
  'map_view',
  'search_suggestion_open',
  'explorer_view_switch',
  'lead_gate_view',
  'lead_signup',
  'map_filter_used',
  'map_category_hover',
  'map_player_hover',
  'map_player_open',
  'contact_unlock_cta_click',
  'contact_unlock_form_view',
  'contact_unlock_submit',
  'contact_unlock_success',
  'database_view',
  'database_search',
  'database_filter_used',
  'database_download_click',
  'database_download_success',
  'embed_code_view',
  'embed_code_copy',
  'language_switch',
  'outbound_player_website',
  'partner_open',
  'partner_outbound',
  'rainmakers_outbound',
  'update_form_submit',
  'update_form_success',
  'newsletter_submit',
  'newsletter_success',
  'newsletter_confirm_landing',
  'partner_form_view',
  'partner_form_submit',
  'partner_form_success',
  'section_view',
  'internal_link_click',
  'button_click',
  'contact_email_click',
  'outbound_click',
  'faq_open',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/** Event parameters the site may send; the container maps them to GA4 (no PII, ever). */
export const ANALYTICS_PARAMS = [
  'reason', 'rows', 'format', 'all', 'filter', 'value', 'query_length', 'results', 'kind', 'lang', 'view', 'from',
  'to', 'category', 'player', 'status', 'partner', 'source', 'position', 'type', 'placement', 'section',
  'element_url', 'element_text', 'area',
] as const;

type Props = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    plausible?: (e: string, o?: { props?: Props }) => void;
    umami?: { track: (e: string, p?: Props) => void };
    dataLayer?: unknown[];
  }
}

const PROVIDER = process.env.NEXT_PUBLIC_ANALYTICS_PROVIDER ?? 'none';
const GTM_DATALAYER = PROVIDER === 'gtm' || !!process.env.NEXT_PUBLIC_GTM_ID?.trim();
// GTM keeps every pushed key in its data model: reset the parameters an event does not carry,
// so a GA4 tag never sends a stale value from an earlier event.
const RESET_PARAMS = Object.fromEntries(ANALYTICS_PARAMS.map((k) => [k, undefined]));
const PII = /@|\+?\d[\d\s]{7,}/;

// Generic events of ActivityTracker. Any other event marks the DOM event being dispatched as
// "already tracked", so the same click is never counted twice (e.g. language_switch + internal_link_click).
const GENERIC_EVENTS = new Set<AnalyticsEvent>(['section_view', 'internal_link_click', 'button_click', 'contact_email_click', 'outbound_click', 'faq_open']);
let lastExplicitEvent: Event | undefined;

/** True when a specific event was already tracked for this DOM event (click, toggle…). */
export function trackedExplicitly(e: Event): boolean {
  return lastExplicitEvent === e;
}

// Hover events fire a lot: send each distinct target at most once per page view.
const seenHover = new Set<string>();

export function track(event: AnalyticsEvent, props: Props = {}) {
  if (typeof window === 'undefined') return;
  if (!GENERIC_EVENTS.has(event)) lastExplicitEvent = (window as { event?: Event }).event ?? lastExplicitEvent;
  const clean: Props = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (typeof v === 'string' && PII.test(v)) continue;
    clean[k] = typeof v === 'string' ? v.slice(0, 100) : v;
  }
  if (event.endsWith('_hover')) {
    const key = `${event}:${JSON.stringify(clean)}`;
    if (seenHover.has(key)) return;
    seenHover.add(key);
  }
  try {
    if (PROVIDER === 'plausible') window.plausible?.(event, { props: clean });
    else if (PROVIDER === 'umami') window.umami?.track(event, clean);
    if (GTM_DATALAYER) (window.dataLayer ??= []).push({ event, ...RESET_PARAMS, ...clean });
    else if (PROVIDER === 'none' && process.env.NODE_ENV === 'development') console.debug('[track]', event, clean);
  } catch {
    // Analytics must never break the page.
  }
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

/** Stores first-touch UTM parameters for the session so lead forms can attribute conversions. */
export function captureUtm() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const utm = Object.fromEntries(UTM_KEYS.filter((k) => sp.get(k)).map((k) => [k, sp.get(k)!.slice(0, 80)]));
    if (Object.keys(utm).length && !sessionStorage.getItem('irf_utm')) sessionStorage.setItem('irf_utm', JSON.stringify(utm));
  } catch {
    /* storage unavailable */
  }
}

export function getUtm(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem('irf_utm') ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}
