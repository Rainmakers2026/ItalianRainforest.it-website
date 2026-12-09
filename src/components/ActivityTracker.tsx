'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { track, trackedExplicitly } from '@/lib/analytics';

/** Where on the page an element is: header, footer, an open dialog, or the main content. */
function areaOf(el: Element): string {
  if (el.closest('dialog, [role="dialog"]')) return 'dialog';
  if (el.closest('header')) return 'header';
  if (el.closest('footer')) return 'footer';
  return el.closest('section[id]')?.id ?? 'main';
}

const text = (el: Element) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * Site-wide user activity for Google Tag Manager, with delegated listeners (no change to the
 * components): sections seen, internal links / buttons / outbound links clicked (domain only), email
 * links, FAQ questions opened. A click already tracked by its component is never counted again.
 * Specific events (map, database, downloads, forms…) stay in their components. Only labels of the
 * site and paths are sent — never field values, query strings or personal data (see `track`).
 * Mounted only where the container loads; GA4 receives them only with analytics consent.
 */
export function ActivityTracker() {
  const pathname = usePathname();

  useEffect(() => {
    const generic = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const a = target.closest('a[href]');
      if (a) {
        const href = a.getAttribute('href') ?? '';
        if (href.startsWith('mailto:')) return track('contact_email_click', { area: areaOf(a) });
        let url: URL;
        try {
          url = new URL(href, window.location.href);
        } catch {
          return;
        }
        if (!/^https?:$/.test(url.protocol)) return;
        // Other sites: the domain only (never their path or query).
        if (url.origin !== window.location.origin) return track('outbound_click', { element_url: url.origin, area: areaOf(a) });
        // Never the query string (it can carry the search text).
        return track('internal_link_click', { element_url: url.pathname + url.hash, element_text: text(a), area: areaOf(a) });
      }
      const button = target.closest('button');
      // Form buttons are covered by the forms' own submit / success events.
      if (button && !button.closest('form')) {
        track('button_click', { element_text: text(button), area: areaOf(button) });
      }
    };
    // After the components' own handlers: a click they already tracked (language_switch,
    // partner_open, downloads, outbound players…) is not counted a second time.
    const onClick = (e: MouseEvent) => {
      setTimeout(() => {
        if (!trackedExplicitly(e)) generic(e);
      }, 0);
    };

    // <details> "toggle" does not bubble: listen in the capture phase.
    const onToggle = (e: Event) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.open || !d.closest('#faq')) return;
      const summary = d.querySelector('summary');
      track('faq_open', { element_text: summary ? text(summary) : '', area: areaOf(d) });
    };

    document.addEventListener('click', onClick, true);
    document.addEventListener('toggle', onToggle, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('toggle', onToggle, true);
    };
  }, []);

  // Each section once per page view, when it reaches the middle of the viewport. Measured on
  // scroll (not with an observer): client components may replace a section's element after mount.
  useEffect(() => {
    const seen = new Set<string>();
    let frame = 0;
    const check = () => {
      frame = 0;
      const mid = window.innerHeight / 2;
      document.querySelectorAll('section[id]').forEach((s) => {
        if (seen.has(s.id)) return;
        const r = s.getBoundingClientRect();
        if (r.height > 0 && r.top <= mid && r.bottom >= mid) {
          seen.add(s.id);
          track('section_view', { section: s.id });
        }
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    const t = setTimeout(check, 300);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [pathname]);

  return null;
}
