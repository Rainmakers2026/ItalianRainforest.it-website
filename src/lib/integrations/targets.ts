import 'server-only';
import { deploymentEnvironment } from '../supabase/environment';

/**
 * External targets per environment (docs/environment-separation.md, migration 15).
 *
 * Preview and Production share ONE Brevo account and ONE Airtable base (and one Supabase project, separated
 * by `environment`). Separating the Supabase rows is not enough: a Brevo contact is global per email address
 * and an Airtable table is shared, so a Preview submission written to the production list / table would
 * change what Production sees (list membership, unsubscriptions, CRM records). Rules, enforced by the
 * outbound gate (the row stays PENDING, nothing is marked) and again by the HTTP clients (backstop):
 *
 *   - Brevo list 6 (GOCCE, Rainmakers) is never a target, in any environment.
 *   - Outside Production, the production RAINFOREST RADAR (7) and SIGNUP (14) lists and the three production
 *     Airtable CRM tables are refused: the Preview needs its OWN test list / table ids (created by hand; see
 *     the doc). Fail closed: with the production ids configured on the Preview, nothing leaves.
 *   - Outside Production, the shared contact attributes (FIRSTNAME, LASTNAME, LANGUAGE, SUPABASE_ID, SOURCE,
 *     SOURCE_FORM, IRF_UNSUBSCRIBE_URL) are never written: they belong to the one global Brevo contact, and a
 *     Preview value (e.g. a Preview unsubscribe link) would end up in a Production campaign.
 *
 * Only exception: local development against a LOCAL MOCK (BREVO_API_BASE / AIRTABLE_API_BASE on 127.0.0.1 /
 * localhost — the tests and the e2e). Never on a Vercel Preview, never towards the real hosts.
 */

/** Production targets (IDs only, not secrets). Base IRF appvqTL4nbC6uzOQ6. */
export const PRODUCTION_BREVO_LISTS: readonly number[] = [7, 14]; // RAINFOREST RADAR, SIGNUP
export const RAINMAKERS_BREVO_LISTS: readonly number[] = [6]; // GOCCE: never touched
export const PRODUCTION_AIRTABLE_CRM_TABLES: readonly string[] = [
  'tblFGREkyT3gpoW6p', // IRF - USERS REQUESTS
  'tblMRZyQpeLFVW7ee', // NEWSLETTER IRF SUBSCRIBED USERS
  'tblvsJE7InoUjWiBg', // NEWSLETTER IRF UNSUBSCRIBED USERS
];

const env = (k: string) => process.env[k]?.trim() ?? '';

function isLocalMock(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const h = new URL(baseUrl).hostname;
    return h === '127.0.0.1' || h === 'localhost';
  } catch {
    return false;
  }
}

/** May this deployment write to the PRODUCTION targets? Production yes; local development only towards a local mock. */
export function productionTargetsAllowed(baseUrl?: string): boolean {
  const e = deploymentEnvironment();
  return e === 'production' || (e === 'development' && isLocalMock(baseUrl));
}

export function brevoListAllowed(listId: number, baseUrl?: string): boolean {
  if (RAINMAKERS_BREVO_LISTS.includes(listId)) return false;
  return !PRODUCTION_BREVO_LISTS.includes(listId) || productionTargetsAllowed(baseUrl);
}

export function airtableTableAllowed(tableId: string, baseUrl?: string): boolean {
  return !PRODUCTION_AIRTABLE_CRM_TABLES.includes(tableId) || productionTargetsAllowed(baseUrl);
}

/** Shared Brevo contact attributes may be written only by Production (or towards a local mock). */
export const sharedContactAttributesAllowed = (baseUrl?: string) => productionTargetsAllowed(baseUrl);

const listOf = (k: string) => {
  const n = Number(env(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};

export type TargetFlow = 'airtable' | 'brevo_signup' | 'brevo_radar' | 'welcome' | 'welcome_signup';

/**
 * Gate check: are the targets configured for this flow allowed in this environment? A missing id is not
 * refused here (the integration is simply off). Airtable: every configured CRM table must be allowed.
 */
export function flowTargetsAllowed(flow: TargetFlow): boolean {
  const brevoBase = env('BREVO_API_BASE') || undefined;
  const radar = listOf('BREVO_LIST_ID');
  const signup = listOf('BREVO_SIGNUP_LIST_ID');
  switch (flow) {
    case 'brevo_radar':
    case 'welcome':
      return radar === null || brevoListAllowed(radar, brevoBase);
    case 'brevo_signup':
    case 'welcome_signup':
      return signup === null || brevoListAllowed(signup, brevoBase);
    case 'airtable': {
      const base = env('AIRTABLE_API_BASE') || undefined;
      return ['AIRTABLE_USER_REQUESTS_TABLE_ID', 'AIRTABLE_NEWSLETTER_SUBSCRIBERS_TABLE_ID', 'AIRTABLE_NEWSLETTER_UNSUBSCRIBERS_TABLE_ID']
        .map(env)
        .filter(Boolean)
        .every((t) => airtableTableAllowed(t, base));
    }
  }
}

/** Non-secret summary for the reconciliation report. */
export function targetsSummary() {
  return {
    environment: deploymentEnvironment(),
    brevoRadar: flowTargetsAllowed('brevo_radar') ? 'allowed' : 'refused (production list outside production)',
    brevoSignup: flowTargetsAllowed('brevo_signup') ? 'allowed' : 'refused (production list outside production)',
    airtable: flowTargetsAllowed('airtable') ? 'allowed' : 'refused (production table outside production)',
  };
}
