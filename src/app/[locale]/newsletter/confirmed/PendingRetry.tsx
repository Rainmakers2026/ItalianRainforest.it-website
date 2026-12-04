'use client';

import { useEffect } from 'react';

/** Attempts of the automatic re-check (about 5 s apart) before the "slow" message. */
export const MAX_ATTEMPTS = 6;

/**
 * Pending confirmation: re-runs the confirm route after a few seconds (it is idempotent),
 * which brings the visitor back here with the state read again from Supabase. Never shows
 * a success by itself.
 */
export function PendingRetry({ href, attempt }: { href: string; attempt: number }) {
  useEffect(() => {
    if (attempt >= MAX_ATTEMPTS) return;
    const id = window.setTimeout(() => window.location.replace(href), 5000);
    return () => window.clearTimeout(id);
  }, [href, attempt]);
  return null;
}
