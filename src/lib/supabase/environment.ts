/**
 * The deployment that owns a stored row (partner_requests.environment, supabase/sql/14).
 *
 * Preview and Production share one Supabase project: every row records the environment that stored it, and
 * every claim, sync, retry, notification and reconciliation query is restricted to the CURRENT environment,
 * so neither can process a request of the other. Decided ONLY by the server from VERCEL_ENV (set by Vercel,
 * never by the browser: /api/partner refuses unknown keys). Rows of uncertain origin (NULL, before 14) match
 * no environment and are never processed automatically.
 */
export type DeploymentEnvironment = 'production' | 'preview' | 'development';

export function deploymentEnvironment(env: Record<string, string | undefined> = process.env): DeploymentEnvironment {
  const v = env.VERCEL_ENV?.trim().toLowerCase();
  return v === 'production' || v === 'preview' ? v : 'development';
}
