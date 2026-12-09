'use client';

import { GoogleTagManager, sendGTMEvent } from '@next/third-parties/google';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { gtmLoadsOn } from '@/lib/gtm';
import type { Locale } from '@/lib/i18n/config';
import { ActivityTracker } from './ActivityTracker';
import { ConsentBanner } from './consent/ConsentBanner';

/**
 * Loads the GTM container (official @next/third-parties component, after hydration) on every
 * page and locale except the excluded paths (src/lib/gtm.ts), and pushes a `virtual_page_view`
 * on each client-side navigation. The first page view is GTM's own `gtm.js` event. Query strings
 * are never sent (they can carry tokens); GTM reads UTMs from the landing URL itself.
 * Also mounts the cookie banner and the site-wide activity tracker on the same pages.
 * The environment (`irf_environment`) is pushed by the consent script, before `gtm.js`.
 */
export function TagManager({ gtmId, locale }: { gtmId: string; locale: Locale }) {
  const pathname = usePathname();
  const enabled = gtmLoadsOn(pathname);
  const initial = useRef(true);
  const lastTitle = useRef('');

  useEffect(() => {
    if (!enabled) return;
    if (initial.current) {
      initial.current = false;
      lastTitle.current = document.title;
      return;
    }
    // Next streams the new <title> just after the route changes: wait for it (≤ 1 s).
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const push = () => {
      const title = document.title;
      if ((!title || title === lastTitle.current) && tries++ < 20) {
        timer = setTimeout(push, 50);
        return;
      }
      lastTitle.current = title;
      sendGTMEvent({
        event: 'virtual_page_view',
        page_path: pathname,
        page_location: window.location.origin + pathname,
        page_title: title,
        page_locale: pathname.split('/')[1] ?? '',
      });
    };
    push();
    return () => clearTimeout(timer);
  }, [enabled, pathname]);

  if (!enabled) return null;
  return (
    <>
      <GoogleTagManager gtmId={gtmId} />
      <ActivityTracker />
      <ConsentBanner locale={locale} />
    </>
  );
}
