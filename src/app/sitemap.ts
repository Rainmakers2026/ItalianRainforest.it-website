import type { MetadataRoute } from 'next';
import { getDataset } from '@/lib/data/provider';
import { LOCALES } from '@/lib/i18n/config';
import { absoluteUrl } from '@/lib/site';

export const revalidate = 21600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { updatedAt } = await getDataset();
  // Home and news page, in every language.
  return (['', '/news'] as const).flatMap((path) => {
    const languages = Object.fromEntries(LOCALES.map((l) => [l, absoluteUrl(`/${l}${path}`)]));
    return LOCALES.map((l) => ({
      url: absoluteUrl(`/${l}${path}`),
      lastModified: updatedAt,
      changeFrequency: 'weekly' as const,
      priority: path ? 0.6 : 1,
      alternates: { languages },
    }));
  });
}
