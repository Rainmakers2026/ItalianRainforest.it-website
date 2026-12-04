import { DEFAULT_LOCALE, LOCALES, type Locale } from './config';

/** Preferred site language from an Accept-Language header (shared by the proxy and /r/[slug]). */
export function preferredLocale(acceptLanguage: string | null | undefined): Locale {
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part) => {
      const [tag, q] = part.trim().split(';q=');
      return { lang: tag?.slice(0, 2).toLowerCase() ?? '', q: q ? Number(q) : 1 };
    })
    .sort((a, b) => b.q - a.q);
  return (ranked.find((r) => (LOCALES as readonly string[]).includes(r.lang))?.lang as Locale | undefined) ?? DEFAULT_LOCALE;
}
