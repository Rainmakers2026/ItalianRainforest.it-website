'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { REGIONS } from '@/lib/geo/territories';
import { CATEGORY_BY_KEY, CATEGORY_FAMILIES, type CategoryKey } from '@/lib/data/taxonomy';
import type { PublicPlayer } from '@/lib/data/schema';
import { ABROAD_REGION, activeFilterCount, facetCounts, searchSuggestions } from '@/lib/filters';
import { formatNumber } from '@/lib/i18n/config';
import { fmt } from '@/lib/i18n';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { Avatar } from './Avatar';
import { TypePalette, TypesFilter } from './CategoryBar';
import { useExplorer } from './ExplorerProvider';
import { categoryFilterName, categoryName, locationLabel, regionName } from './labels';

type Source = 'map' | 'database';

function SearchBox({ source }: { source: Source }) {
  const { filters, setFilters, t, results, locale, openPlayer } = useExplorer();
  const [value, setValue] = useState(filters.q);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const committed = useRef(filters.q);
  // The query this box committed from the user's typing: only that box reports the search
  // (the map and the database each mount one, on the same shared query).
  const typed = useRef<string | null>(null);
  const s = t.explorer.searchBox;

  // Keep in sync when the query changes elsewhere (other section, reset, back button).
  useEffect(() => {
    if (filters.q !== committed.current) {
      committed.current = filters.q;
      setValue(filters.q);
    }
  }, [filters.q]);

  const commit = useCallback(
    (v: string) => {
      committed.current = v;
      typed.current = v;
      setFilters({ q: v }, source);
    },
    [setFilters, source],
  );

  useEffect(() => {
    if (value === committed.current) return;
    const h = setTimeout(() => commit(value), 200);
    return () => clearTimeout(h);
  }, [value, commit]);

  // "/" focuses the search (unless the user is typing somewhere else).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName))) return;
      const box = input.current;
      if (!box || !box.offsetParent) return; // hidden (other section)
      const r = box.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return; // only the visible box
      e.preventDefault();
      box.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Search analytics without the query text itself (may contain personal data): once per query the
  // user typed in this box. Not for a query restored from the URL, set in the other section's box,
  // or a result count that changed because of another filter.
  const resultsCount = useRef(results.length);
  useEffect(() => {
    resultsCount.current = results.length;
  }, [results.length]);
  useEffect(() => {
    if (!filters.q || typed.current !== filters.q) return;
    const h = setTimeout(
      () =>
        source === 'database'
          ? track('database_search', { query_length: filters.q.length, results: resultsCount.current })
          : track('map_filter_used', { filter: 'q', query_length: filters.q.length, results: resultsCount.current }),
      800,
    );
    return () => clearTimeout(h);
  }, [filters.q, source]);

  const suggestions = useMemo(
    () => (value.trim() && value === filters.q ? searchSuggestions(results, filters.q) : []),
    [results, filters.q, value],
  );
  const showList = open && suggestions.length > 0;
  const current = active >= 0 && active < suggestions.length ? active : -1;

  const choose = (p: PublicPlayer) => {
    setOpen(false);
    setActive(-1);
    track('search_suggestion_open', { source, position: suggestions.indexOf(p) + 1 });
    openPlayer(p.id, source === 'map' ? 'map' : 'database');
  };
  const clear = () => {
    setValue('');
    commit('');
    setActive(-1);
    input.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showList && current >= 0) choose(suggestions[current]!);
      else {
        commit(value);
        setOpen(false);
      }
    } else if (e.key === 'Escape') {
      if (showList) setOpen(false);
      else if (value) clear();
    }
  };

  return (
    <div className="relative min-w-0 flex-1 md:min-w-[16rem]">
      <label htmlFor={id} className="sr-only">
        {t.explorer.search}
      </label>
      <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-savoia" />
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && current >= 0 ? `${listId}-${current}` : undefined}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKeyDown}
        placeholder={t.explorer.searchPlaceholder}
        className="field field-pill pr-10 pl-10"
      />
      {value ? (
        <button
          type="button"
          onClick={clear}
          aria-label={s.clear}
          className="absolute top-1/2 right-2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink"
        >
          <Icon name="x" size={16} />
        </button>
      ) : (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-line px-1.5 font-sans text-xs text-subtle md:block"
          title={s.shortcut}
        >
          /
        </kbd>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-label={s.suggestions}
        hidden={!showList}
        className="absolute top-full right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-2xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]"
      >
        {suggestions.map((p, i) => {
          const place = locationLabel(p, locale);
          return (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(p)}
              className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${i === current ? 'bg-mist' : ''}`}
            >
              <Avatar player={p} size={28} wide={!!p.logo} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-ink">{p.name}</span>
                <span className="block truncate text-xs text-muted">
                  {categoryName(p.categories[0]!, locale)}
                  {place ? ` · ${place}` : ''}
                </span>
              </span>
            </li>
          );
        })}
        <li role="presentation" className="border-t border-line px-3 pt-1.5 pb-1 text-xs text-subtle">
          {fmt(s.allResults, { n: formatNumber(results.length, locale) })}
        </li>
      </ul>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className = '',
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1 block text-xs font-bold text-muted md:sr-only">
        {label}
      </label>
      <select
        id={id}
        className={`field field-pill ${value ? 'is-set' : ''}`}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
        aria-label={label}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Multiple choice dropdown (the "All player types" filter, owner request 2026-12-12): a pill
 * button like the other selects that opens a list of checkboxes. Desktop: popover; in the
 * mobile bottom sheet (`inline`) the list unfolds under the button. Escape or a click outside
 * closes it. Same shared `filters.categories` as the type legend and the chips.
 */
function MultiSelect({
  label,
  values,
  onChange,
  options,
  placeholder,
  summary,
  clearLabel,
  inline = false,
  className = '',
}: {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  /** Button text when more than one value is selected ("{n}" = how many). */
  summary: string;
  clearLabel: string;
  inline?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const labelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const r = root.current;
    const onFocusOut = () =>
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (a && a !== document.body && !r?.contains(a)) setOpen(false);
      });
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    r?.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
      r?.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  const selected = options.filter((o) => values.includes(o.value));
  const text =
    values.length === 0
      ? placeholder
      : values.length === 1
        ? (selected[0]?.label.replace(/\s*\([^()]*\)$/, '') ?? placeholder)
        : fmt(summary, { n: values.length });
  const toggle = (v: string) => onChange(values.includes(v) ? values.filter((x) => x !== v) : [...values, v]);

  return (
    <div ref={root} className={`relative min-w-0 ${className}`}>
      <span id={labelId} className="mb-1 block text-xs font-bold text-muted md:sr-only">
        {label}
      </span>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-labelledby={labelId}
        aria-describedby={`${panelId}-value`}
        onClick={() => setOpen((o) => !o)}
        className={`field field-pill inline-flex items-center justify-between gap-2 pr-3 text-left ${values.length ? 'is-set' : ''}`}
      >
        <span id={`${panelId}-value`} className="truncate">
          {text}
        </span>
        <Icon
          name="chevronDown"
          size={16}
          className={`shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        id={panelId}
        role="group"
        aria-labelledby={labelId}
        hidden={!open}
        className={
          inline
            ? 'mt-2 rounded-2xl border border-line bg-white p-2'
            : 'absolute top-full left-0 z-30 mt-2 max-h-[min(60vh,26rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-2 shadow-[var(--shadow-pop)]'
        }
      >
        {options.map((o) => {
          const on = values.includes(o.value);
          return (
            <label
              key={o.value}
              className={`flex min-h-10 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm hover:bg-savoia-50 ${on ? 'font-semibold text-savoia-700' : 'text-ink'}`}
            >
              <input type="checkbox" className="size-4 shrink-0 accent-[var(--color-savoia)]" checked={on} onChange={() => toggle(o.value)} />
              <span className="min-w-0">{o.label}</span>
            </label>
          );
        })}
        {values.length > 0 && (
          <div className="mt-1 border-t border-line px-2.5 pt-2 pb-1">
            <button type="button" className="text-[0.8125rem] font-bold text-savoia-700 underline underline-offset-4" onClick={() => onChange([])}>
              {clearLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function useFilterOptions() {
  const { players, filters, locale } = useExplorer();
  return useMemo(() => {
    const n = (v: number | undefined) => formatNumber(v ?? 0, locale);
    const categoryCounts = facetCounts(players, filters, 'categories');
    const regionCounts = facetCounts(players, filters, 'region');
    const cityCounts = facetCounts(players, filters, 'city');
    const byCount = (m: Map<string, number>) =>
      [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], locale)).map(([v, c]) => ({ value: v, label: `${v} (${n(c)})` }));
    // Player types in the order of the four enablers, then TO VERIFY / ABROAD.
    const order: CategoryKey[] = [...CATEGORY_FAMILIES.flatMap((f) => f.categories), 'other', 'unclassified', 'abroad'];
    const categories = order
      .filter((k) => categoryCounts.get(k) || filters.categories.includes(k))
      .map((k) => ({ value: k, label: `${categoryFilterName(k, locale)} (${n(categoryCounts.get(k))})` }));
    const regions = REGIONS.filter((r) => regionCounts.get(r.slug) || filters.region === r.slug)
      .map((r) => ({ value: r.slug, label: `${r[locale]} (${n(regionCounts.get(r.slug))})` }))
      .sort((a, b) => a.label.localeCompare(b.label, locale));
    // ABROAD always last (owner request 2026-12-09).
    if (regionCounts.get(ABROAD_REGION) || filters.region === ABROAD_REGION)
      regions.push({ value: ABROAD_REGION, label: `ABROAD (${n(regionCounts.get(ABROAD_REGION))})` });
    // INDUSTRY and STATUS are no longer filters (owner request 2026-12-09): shown in the player profile.
    return { categories, regions, cities: byCount(cityCounts) };
  }, [players, filters, locale]);
}

function FilterFields({ source, stacked }: { source: Source; stacked: boolean }) {
  const { filters, setFilters, t } = useExplorer();
  const o = useFilterOptions();
  const cls = stacked ? 'w-full' : 'w-[11rem]';
  return (
    <>
      <MultiSelect
        className={cls}
        label={t.explorer.category}
        values={filters.categories}
        onChange={(v) => setFilters({ categories: v as CategoryKey[] }, source)}
        options={o.categories}
        placeholder={t.explorer.allCategories}
        summary={t.explorer.categoriesSelected}
        clearLabel={t.explorer.clearCategories}
        inline={stacked}
      />
      <Select
        className={cls}
        label={t.explorer.region}
        value={filters.region}
        onChange={(v) => setFilters({ region: v }, source)}
        options={o.regions}
        placeholder={t.explorer.allRegions}
      />
      <Select
        className={cls}
        label={t.explorer.city}
        value={filters.city}
        onChange={(v) => setFilters({ city: v }, source)}
        options={o.cities}
        placeholder={t.explorer.allCities}
      />
    </>
  );
}

function ActiveChips({ source }: { source: Source }) {
  const { filters, setFilters, resetFilters, locale, t } = useExplorer();
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (filters.q.trim()) chips.push({ key: 'q', label: `“${filters.q.trim()}”`, remove: () => setFilters({ q: '' }, source) });
  for (const c of filters.categories)
    chips.push({
      key: `c-${c}`,
      label: categoryFilterName(c, locale),
      remove: () => setFilters({ categories: filters.categories.filter((x) => x !== c) }, source),
    });
  if (filters.region)
    chips.push({ key: 'r', label: regionName(filters.region, locale), remove: () => setFilters({ region: null }, source) });
  if (filters.city) chips.push({ key: 'ci', label: filters.city, remove: () => setFilters({ city: null }, source) });
  if (filters.industry) chips.push({ key: 'in', label: filters.industry, remove: () => setFilters({ industry: null }, source) });
  if (filters.status !== 'all')
    chips.push({ key: 's', label: t.explorer.statusLabels[filters.status], remove: () => setFilters({ status: 'all' }, source) });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={t.explorer.activeFilters} role="group">
      {chips.map((c) => (
        <span key={c.key} className="chip">
          {c.label}
          <button
            type="button"
            onClick={c.remove}
            className="inline-flex size-6 items-center justify-center rounded-full hover:bg-savoia-100"
            aria-label={fmt(t.explorer.removeFilter, { label: c.label })}
          >
            <Icon name="x" size={14} />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={() => resetFilters(source)}
        className="ml-1 text-[0.8125rem] font-bold text-savoia-700 underline underline-offset-4"
      >
        {t.explorer.reset}
      </button>
    </div>
  );
}

export function ResultsCount({ className = '' }: { className?: string }) {
  const { results, t, locale, state } = useExplorer();
  const n = results.length;
  return (
    <p className={`text-sm font-bold whitespace-nowrap text-navy tabular-nums ${className}`} aria-live="polite" aria-atomic="true">
      {state === 'ready' ? (n === 1 ? t.explorer.result : fmt(t.explorer.results, { n: formatNumber(n, locale) })) : ' '}
    </p>
  );
}

export function Toolbar({
  source,
  showCategories = false,
}: {
  source: Source;
  /** @deprecated all filters are always shown */
  extended?: boolean;
  showCategories?: boolean;
}) {
  const { filters, t, results, locale } = useExplorer();
  const [sheet, setSheet] = useState(false);
  const count = activeFilterCount(filters) - (filters.q.trim() ? 1 : 0);
  const titleId = useId();

  return (
    <div className="relative grid gap-3">
      <div className="flex items-center gap-2 md:flex-wrap">
        <SearchBox source={source} />
        {/* Desktop/tablet: inline selects (wrap on tablet) */}
        <div className="hidden md:contents">
          <FilterFields source={source} stacked={false} />
          {/* The 21 coloured types, folded into one button + popover (homepage revision 2026-12-10). */}
          {showCategories && <TypesFilter />}
        </div>
        {/* Mobile: one Filters button → bottom sheet */}
        <button
          type="button"
          className="btn btn-outline relative shrink-0 px-4 md:hidden"
          onClick={() => setSheet(true)}
          aria-haspopup="dialog"
        >
          <Icon name="filter" size={18} />
          {t.explorer.filters}
          {count > 0 && (
            <span className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-savoia px-1.5 text-xs text-white">
              {count}
            </span>
          )}
        </button>
      </div>
      <ActiveChips source={source} />

      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={t.explorer.filters}
        closeLabel={t.a11y.close}
        variant="drawer"
        labelledBy={titleId}
      >
        <div className="grid gap-4">
          <FilterFields source={source} stacked />
          {showCategories && (
            <div>
              <p className="mb-1 text-xs font-bold text-muted">{t.map.typesTitle}</p>
              <p className="mb-2 text-xs text-muted">{t.map.typesHint}</p>
              <TypePalette />
            </div>
          )}
        </div>
        <div className="sticky bottom-0 -mx-5 mt-6 border-t border-line bg-white px-5 pt-4 pb-1">
          <button type="button" className="btn btn-primary w-full" onClick={() => setSheet(false)}>
            {fmt(t.explorer.applyFilters, { n: formatNumber(results.length, locale) })}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
