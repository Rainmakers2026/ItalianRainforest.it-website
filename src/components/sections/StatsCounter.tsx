import type { DatasetStats } from '@/lib/data/stats';
import { CATEGORY_BY_KEY } from '@/lib/data/taxonomy';
import { formatDate, HTML_LANG, type Locale } from '@/lib/i18n/config';
import { fmt, type Dictionary } from '@/lib/i18n';
import { CountUp } from '../ui/CountUp';

/**
 * Extended counter, full width under the map and before "Sharing is caring" (homepage
 * revision 2026-12-10; it used to be a short card in the hero). Four KPIs and every public
 * player type with its colour, name, count and a bar proportional to the largest type.
 * Every number comes from `computeStats()` on the month's published perimeter (the same
 * figures as the infographic and the FAQ): nothing hard-coded, the per-type counts add up
 * to the total, the taxonomy is the one of `taxonomy.ts`.
 */
export function StatsCounter({ locale, t, stats }: { locale: Locale; t: Dictionary['hero']; stats: DatasetStats }) {
  const lang = HTML_LANG[locale];
  const types = stats.categoryCounts
    .filter((c) => c.key !== 'unclassified')
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const max = Math.max(...types.map((c) => c.count), 1);
  const figures = [
    { value: stats.total, label: t.statOrgs, accent: false },
    { value: stats.categories, label: t.statTypes, accent: true },
    { value: stats.regions, label: t.statRegions, accent: true },
    { value: stats.cities, label: t.statCities, accent: false },
  ];

  return (
    <section id="counter" aria-labelledby="counter-title" className="glass reveal mt-8 p-5 text-white shadow-[var(--shadow-pop)] sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h3 id="counter-title" className="text-xl font-bold">
          {t.cardTitle}
        </h3>
        <p className="flex items-center gap-1.5 text-[0.8125rem] text-white/80">
          <span className="size-1.5 rounded-full bg-[#7ee2a8]" aria-hidden="true" />
          <time dateTime={stats.updatedAt}>{fmt(t.cardUpdated, { date: formatDate(stats.updatedAt) })}</time>
        </p>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {figures.map((f) => (
          <div key={f.label} className="flex flex-col rounded-2xl bg-white/[0.08] p-4 ring-1 ring-white/10 sm:p-5">
            <dt className="order-2 mt-1.5 text-sm text-white/80">{f.label}</dt>
            <dd
              className={`order-1 text-[clamp(2rem,1.6rem+1.6vw,3rem)] leading-none font-black tracking-[-0.04em] tabular-nums ${f.accent ? 'text-sky' : ''}`}
            >
              <CountUp value={f.value} locale={lang} />
            </dd>
          </div>
        ))}
      </dl>

      <ul className="mt-6 grid gap-x-8 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {types.map(({ key, count }) => {
          const c = CATEGORY_BY_KEY[key];
          return (
            <li key={key} className="grid grid-cols-[minmax(0,1fr)_4.5rem_2.75rem] items-center gap-3 text-[0.8125rem]">
              <span className="flex min-w-0 items-center gap-2 leading-tight text-white/90">
                <span className="size-2.5 shrink-0 rounded-full ring-1 ring-white/30" style={{ background: c.color }} aria-hidden="true" />
                {c.label[locale]}
              </span>
              <span className="h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
                <span className="bar-fill block h-full rounded-full" style={{ width: `${(count / max) * 100}%`, background: c.color }} />
              </span>
              <span className="text-right font-bold tabular-nums">{new Intl.NumberFormat(lang).format(count)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
