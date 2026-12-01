'use client';

import { useSyncExternalStore } from 'react';
import type { Locale } from './i18n/config';
import { pageLocale } from './submission';

const noop = () => () => {};

/**
 * The language of the page (/it/…, /en/…), hydration-safe: the server render uses `fallback`
 * (the explorer's locale), the browser the real page language. Used where the explorer — in
 * English on both home pages — shows text that must follow the page (licence, disclaimer).
 */
export function usePageLocale(fallback: Locale): Locale {
  return useSyncExternalStore(noop, pageLocale, () => fallback);
}
