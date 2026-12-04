'use client';

import { useEffect } from 'react';

/**
 * Pending confirmation: re-runs the confirm route after a few seconds (it is idempotent),
 * which brings the visitor back here with the state read again from Supabase. Never shows
 * a success by itself.
 */
export function PendingRetry({ href, attempt, max }: { href: string; attempt: number; max: number }) {
  useEffect(() => {
    if (attempt >= max) return;
    const id = window.setTimeout(() => window.location.replace(href), 5000);
    return () => window.clearTimeout(id);
  }, [href, attempt, max]);
  return null;
}
