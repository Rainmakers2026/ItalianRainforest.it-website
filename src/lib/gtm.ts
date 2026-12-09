/**
 * Google Tag Manager — configuration shared by the root layout and the client loader.
 *
 * - The container loads only when NEXT_PUBLIC_GTM_ID is a valid container ID (GTM-XXXX); unset = no GTM.
 * - Google Consent Mode v2: every storage / ads signal is `denied` by default, before gtm.js loads
 *   (`consentDefaultScript`). Only a consent choice (`updateConsent`, i.e. a future cookie banner / CMP)
 *   can grant it. Until then no tag that respects consent may set cookies.
 * - Never loaded on the embeds (they run inside third-party sites, outside our consent) nor on the
 *   newsletter confirm / unsubscribe pages (their URL carries a signed token).
 * - No PII is ever pushed (see `track` in analytics.ts).
 */

export const GTM_ID_PATTERN = /^GTM-[A-Z0-9]{4,12}$/;

/** Valid container ID from the environment, or null (no GTM). */
export function gtmId(value: string | undefined = process.env.NEXT_PUBLIC_GTM_ID): string | null {
  const id = value?.trim().toUpperCase();
  return id && GTM_ID_PATTERN.test(id) ? id : null;
}

const EXCLUDED_PATHS = [
  /^\/(it|en)\/embed(\/|$)/,
  /^\/(it|en)\/newsletter\/(confirmed|unsubscribe)(\/|$)/,
];

/** Whether the GTM container may load on this path. */
export function gtmLoadsOn(pathname: string | null | undefined): boolean {
  return !!pathname && !EXCLUDED_PATHS.some((re) => re.test(pathname));
}

/** Deployment environment pushed to the dataLayer, so the container can keep tags off the Preview. */
export function gtmEnvironment(env: Record<string, string | undefined> = process.env): 'production' | 'preview' | 'development' {
  if (env.VERCEL?.trim() === '1') return env.VERCEL_ENV?.trim() === 'production' ? 'production' : 'preview';
  return 'development';
}

export const CONSENT_STORAGE_KEY = 'irf_consent_v1';

export type ConsentChoice = { analytics: boolean; ads: boolean };

const DEFAULT_CONSENT = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  functionality_storage: 'denied',
  personalization_storage: 'denied',
  security_storage: 'granted',
  wait_for_update: 500,
} as const;

function consentUpdate(choice: ConsentChoice) {
  const a = choice.analytics ? 'granted' : 'denied';
  const ads = choice.ads ? 'granted' : 'denied';
  return { analytics_storage: a, ad_storage: ads, ad_user_data: ads, ad_personalization: ads };
}

/**
 * Inline script, run before gtm.js: the deployment environment (read by the container to mark
 * non-Production traffic as internal — it must precede the `gtm.js` event), Consent Mode v2
 * defaults (all denied), ads data redaction, then the visitor's stored choice, if any.
 * `gtag` pushes the `arguments` object, as Google requires.
 */
export function consentDefaultScript(environment: string = gtmEnvironment()): string {
  return `(function(w){w.dataLayer=w.dataLayer||[];w.dataLayer.push({irf_environment:${JSON.stringify(environment)}});function g(){w.dataLayer.push(arguments)}w.gtag=w.gtag||g;g('consent','default',${JSON.stringify(DEFAULT_CONSENT)});g('set','ads_data_redaction',true);g('set','url_passthrough',false);try{var c=JSON.parse(w.localStorage.getItem(${JSON.stringify(CONSENT_STORAGE_KEY)})||'null');if(c&&c.v===1){var a=c.analytics===true?'granted':'denied',d=c.ads===true?'granted':'denied';g('consent','update',{analytics_storage:a,ad_storage:d,ad_user_data:d,ad_personalization:d})}}catch(e){}})(window);`;
}

/** Stored choice of this browser, or null when the visitor has not chosen yet. */
export function storedConsent(): ConsentChoice | null {
  try {
    const c = JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? 'null') as { v?: number; analytics?: unknown; ads?: unknown } | null;
    return c && c.v === 1 ? { analytics: c.analytics === true, ads: c.ads === true } : null;
  } catch {
    return null;
  }
}

/** Event that reopens the cookie banner (footer "Cookie settings"). */
export const CONSENT_OPEN_EVENT = 'irf:consent-open';

/**
 * Called by the cookie banner: records the visitor's choice (necessary storage, no personal
 * data) and updates Consent Mode; the container fires GA4 on `irf_consent_update`.
 */
export function updateConsent(choice: ConsentChoice, campaign: Record<string, string> = {}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ v: 1, ...choice, at: new Date().toISOString() }));
  } catch {
    /* storage unavailable: the choice applies to this page view only */
  }
  const w = window as Window & { gtag?: (...args: unknown[]) => void };
  w.dataLayer ??= [];
  // Same shape as Google's snippet: the `arguments` object, never an array.
  w.gtag ??= function gtag() {
    w.dataLayer!.push(arguments);
  };
  w.gtag('consent', 'update', consentUpdate(choice));
  // The landing UTMs travel with the event: the visitor may accept after a client-side navigation,
  // when the URL no longer carries them (the container maps them to GA4 campaign_* fields).
  const utm: Record<string, string> = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    if (campaign[k]) utm[`irf_${k}`] = campaign[k];
  }
  w.dataLayer.push({ event: 'irf_consent_update', irf_consent_analytics: choice.analytics, irf_consent_ads: choice.ads, ...utm });
}
