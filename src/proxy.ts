import { NextResponse, type NextRequest } from 'next/server';
import { LOCALES } from '@/lib/i18n/config';
import { preferredLocale } from '@/lib/i18n/negotiate';

/** Redirects locale-less paths to /it or /en based on Accept-Language. */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (LOCALES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) return;
  const url = req.nextUrl.clone();
  url.pathname = `/${preferredLocale(req.headers.get('accept-language'))}${pathname === '/' ? '' : pathname}`;
  return NextResponse.redirect(url, 307);
}

export const config = {
  // Skip API, Next internals, static files and the short links /r/<slug> (src/app/r/[slug]/route.ts, which
  // negotiates the language itself: no /it/r/… detour).
  matcher: ['/((?!api|_next|r/|geo|glyphs|vendor|visuals|images|favicon|icon|apple-icon|robots.txt|sitemap.xml|.*\..*).*)'],
};
