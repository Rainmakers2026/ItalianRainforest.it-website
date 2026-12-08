'use client';

import { useEffect } from 'react';
import { track } from '@/lib/analytics';

/**
 * One delegated listener for the infographic logo links (a[data-player] inside #infographic),
 * instead of a client component per tile: same analytics event as OutboundLink.
 */
export function InfographicTracker() {
  useEffect(() => {
    const root = document.getElementById('infographic');
    if (!root) return;
    const onClick = (e: MouseEvent) => {
      if (e.type === 'auxclick' && e.button !== 1) return;
      const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[data-player]');
      if (a && root.contains(a)) track('outbound_player_website', { player: a.dataset.player, from: 'infographic' });
    };
    root.addEventListener('click', onClick);
    root.addEventListener('auxclick', onClick);
    return () => {
      root.removeEventListener('click', onClick);
      root.removeEventListener('auxclick', onClick);
    };
  }, []);
  return null;
}
