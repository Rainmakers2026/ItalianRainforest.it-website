/**
 * Site-wide facts. Anything marked TODO(owner) must be confirmed by Rainmakers
 * before go-live — see docs/audit.md §Blockers. Empty arrays hide their section.
 */
export const SITE = {
  name: 'Italian Rainforest',
  // Official domain (owner decision 2026-12-08): www.italianrainforest.org.
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.italianrainforest.org').replace(/\/$/, ''),
  email: 'info@italianrainforest.org',
  // TODO(owner): community channels. Footer: WhatsApp channel (owner request 2026-12-04), a
  // placeholder until NEXT_PUBLIC_WHATSAPP_URL is set. Contact section: Telegram, a placeholder
  // until NEXT_PUBLIC_TELEGRAM_URL is set.
  community: {
    whatsapp: process.env.NEXT_PUBLIC_WHATSAPP_URL || 'https://whatsapp.com/channel/',
    whatsappIsPlaceholder: !process.env.NEXT_PUBLIC_WHATSAPP_URL,
    telegram: process.env.NEXT_PUBLIC_TELEGRAM_URL || 'https://t.me/',
    telegramIsPlaceholder: !process.env.NEXT_PUBLIC_TELEGRAM_URL,
  },
  rainmakers: {
    name: 'Rainmakers',
    url: 'https://www.rainmakers.it',
    foundingYear: 2011,
    city: 'Milano',
  },
  // Kept so existing third-party embeds keep working; they point at the legacy host.
  legacyEmbedHosts: ['italian-innovation-map-o62c.vercel.app', 'italian-innovation-map.vercel.app'],
  // TODO(owner): verified partners/supporters only. Each needs { name, url, logo }.
  partners: [] as { name: string; url: string; logo: string }[],
  // TODO(owner): verified press coverage only. Each needs a link to the article.
  press: [] as { outlet: string; title: string; url: string; date: string; logo?: string }[],
  // TODO(owner): verified quotes only, with written consent of the person quoted.
  testimonials: [] as { quote: { it: string; en: string }; name: string; role: string; org?: string }[],
} as const;

export const absoluteUrl = (path = '/') => `${SITE.url}${path.startsWith('/') ? path : `/${path}`}`;
