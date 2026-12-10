import type { DatasetStats } from '@/lib/data/stats';
import { CATEGORY_BY_KEY } from '@/lib/data/taxonomy';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n';
import { rich } from '@/lib/i18n/rich';
import { Icon } from '../ui/Icon';
import { HeroForest } from '../visuals/HeroForest';
import { ExploreLink } from './ExploreLink';

/**
 * Above the fold: centred headline, tagline, lead and CTAs over the blue forest, with the
 * player types scrolling at the bottom. The live numbers are in the extended counter
 * (StatsCounter) under the map.
 */
export function Hero({ locale, t, stats }: { locale: Locale; t: Dictionary['hero']; stats: DatasetStats }) {
  const types = stats.categoryCounts.filter((c) => c.key !== 'unclassified').sort((a, b) => b.count - a.count);

  return (
    <section aria-labelledby="hero-title" className="on-dark relative isolate overflow-hidden text-white">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(60%_60%_at_78%_8%,rgb(159_227_245/0.35)_0%,transparent_60%),radial-gradient(70%_70%_at_15%_20%,rgb(123_146_232/0.45)_0%,transparent_60%),linear-gradient(180deg,#2c4f9c_0%,#3a5ec4_38%,#2a4c8f_72%,#1b3a5c_100%)]"
      />
      <HeroForest className="pointer-events-none absolute inset-x-0 bottom-20 -z-10 h-[34%] w-full min-w-[900px] opacity-90 md:h-[40%]" />

      {/* Text only, centred (homepage revision 2026-12-10): the numbers live in the extended counter under the map. */}
      <div className="container-irf pt-16 pb-[clamp(210px,25vw,310px)] text-center md:pt-24">
        <div className="mx-auto max-w-[62rem]">
          <h1 id="hero-title" className="display mx-auto text-[clamp(1.9rem,1.2rem+3.6vw,4.25rem)] text-balance">
            {t.titleLead}{' '}
            <span className="block bg-[linear-gradient(120deg,#ffffff_0%,#c9d7ff_35%,#9fe3f5_100%)] bg-clip-text text-transparent">
              {t.titleAccent}
            </span>
          </h1>
          <p className="mt-5 text-xl font-bold text-sky">{t.tagline}</p>
          <p className="lead mx-auto mt-4 max-w-[58rem] text-white/90">{rich(t.lead)}</p>

          <div className="mt-9 grid gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-center">
            <a href="#map" className="btn btn-light shadow-[0_14px_34px_-14px_rgb(10_24_40/0.7)] sm:px-5">
              {t.ctaMap}
              <Icon name="arrowRight" size={18} className="rotate-90" />
            </a>
            <a href="#database" className="btn btn-ghost-dark sm:px-5">
              {t.ctaDatabase}
              <Icon name="arrowRight" size={18} className="rotate-90" />
            </a>
            <a href="#infographic" className="btn btn-ghost-dark sm:px-5">
              {t.ctaInfographic}
              <Icon name="grid" size={18} />
            </a>
          </div>
        </div>
      </div>

      {/* Every player type of the database, scrolling. Pauses on hover/focus; each chip opens the map filtered on it. */}
      <nav
        aria-label={t.marqueeLabel}
        className="marquee-track absolute inset-x-0 bottom-0 overflow-hidden border-t border-white/15 bg-base/75 py-5 backdrop-blur-sm"
      >
        <div className="marquee gap-3 pr-3 whitespace-nowrap">
          {[0, 1].map((copy) => (
            <ul key={copy} className="flex shrink-0 items-center gap-3" aria-hidden={copy === 1 ? 'true' : undefined}>
              {types.map((c) => (
                <li key={c.key}>
                  <ExploreLink
                    query={`category=${c.key}`}
                    tabIndex={copy === 1 ? -1 : undefined}
                    className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/[0.07] px-5 py-2.5 text-[1.0625rem] font-bold text-white transition-colors hover:border-white/50 hover:bg-white/[0.16] md:text-lg"
                  >
                    {CATEGORY_BY_KEY[c.key].label[locale]}
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[0.875rem] text-sky tabular-nums">{c.count}</span>
                  </ExploreLink>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </nav>
    </section>
  );
}
