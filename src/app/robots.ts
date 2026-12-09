import type { MetadataRoute } from 'next';
import { isNonProductionDeployment } from '@/lib/indexing';
import { absoluteUrl } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  // AI/answer-engine crawlers are welcome: the content is meant to be cited.
  const rules = [{ userAgent: '*', allow: '/', disallow: ['/api/'] }];
  // Preview / non-Production deployment: crawling stays allowed so that the noindex (meta + X-Robots-Tag) is
  // read; no sitemap is announced (src/lib/indexing.ts).
  if (isNonProductionDeployment()) return { rules };
  return { rules, sitemap: absoluteUrl('/sitemap.xml') };
}
