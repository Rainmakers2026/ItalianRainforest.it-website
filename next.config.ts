import type { NextConfig } from 'next';
import { noindexHeaderRule } from './src/lib/indexing';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  async headers() {
    return [
      {
        // Main site must not be framed by third parties.
        source: '/:locale(it|en)',
        headers: [...securityHeaders, { key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
      {
        source: '/:locale(it|en)/privacy',
        headers: [...securityHeaders, { key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
      {
        // Double opt-in landing and unsubscribe page: their URL carries a signed link → never framed, never sent as a referrer.
        source: '/:locale(it|en)/newsletter/:page(confirmed|unsubscribe)',
        headers: [
          ...securityHeaders.filter((h) => h.key !== 'Referrer-Policy'),
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        // The map worker is a module script: serve it with long-lived caching.
        source: '/vendor/:file*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        // Embeds are meant to be framed anywhere ("Sharing is caring").
        source: '/:locale(it|en)/embed/:path*',
        headers: [...securityHeaders, { key: 'Content-Security-Policy', value: 'frame-ancestors *' }],
      },
      // No Preview, alias or temporary vercel.app URL is ever indexed (src/lib/indexing.ts).
      noindexHeaderRule(),
    ];
  },
};

export default nextConfig;
