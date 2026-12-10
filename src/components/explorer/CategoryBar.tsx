'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { CATEGORIES, type CategoryKey } from '@/lib/data/taxonomy';
import { facetCounts } from '@/lib/filters';
import { formatNumber } from '@/lib/i18n/config';
import { fmt } from '@/lib/i18n';
import { Icon } from '../ui/Icon';
import { useExplorer } from './ExplorerProvider';

/** Ink or white, whichever reads better on the category colour (WCAG relative luminance). */
function textOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.0783 ? '#ffffff' : '#14304f';
}

/** The public player types listed in the legend (TO VERIFY / ABROAD / other only if they ever carry players). */
function usePaletteTypes() {
  const { players, filters } = useExplorer();
  const counts = useMemo(() => facetCounts(players, filters, 'categories'), [players, filters]);
  const types = CATEGORIES.filter((c) => (c.key !== 'unclassified' && c.key !== 'other' && c.key !== 'abroad') || counts.get(c.key));
  return { types, counts };
}

/**
 * Colour legend of the player types, now a filter: clicking a type adds it to (or removes it
 * from) the shared `filters.categories` — the same state as the "All player types" select, the
 * chips and the database, through the one `setFilters` / `applyFilters`. Hover / focus still
 * lights the type up on the map.
 */
export function TypePalette() {
  const { filters, setFilters, setHoverCategory, locale, hoverCategory } = useExplorer();
  const { types, counts } = usePaletteTypes();

  const hover = (key: CategoryKey | null) => {
    // Touch devices emulate mouseenter on tap: only real hover devices preview.
    if (key && !window.matchMedia('(hover: hover)').matches) return;
    setHoverCategory(key);
    if (key) track('map_category_hover', { category: key });
  };
  const toggle = (key: CategoryKey) => {
    const on = filters.categories.includes(key);
    setFilters({ categories: on ? filters.categories.filter((c) => c !== key) : [...filters.categories, key] }, 'map');
  };
  const anySelected = filters.categories.length > 0;

  return (
    <ul className="flex flex-wrap gap-1.5" onMouseLeave={() => hover(null)}>
      {types.map((c) => {
        const n = counts.get(c.key) ?? 0;
        const selected = filters.categories.includes(c.key);
        const dim = (hoverCategory !== null && hoverCategory !== c.key) || (anySelected && !selected && hoverCategory !== c.key);
        return (
          <li key={c.key}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => toggle(c.key)}
              onMouseEnter={() => hover(c.key)}
              onFocus={() => setHoverCategory(c.key)}
              onBlur={() => setHoverCategory(null)}
              style={{ background: c.color, color: textOn(c.color) }}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-left text-[0.75rem] leading-tight font-bold transition-[opacity,filter,box-shadow] duration-200 select-none motion-reduce:transition-none ${
                dim ? 'opacity-45 saturate-50' : ''
              } ${selected ? 'ring-2 ring-navy ring-offset-2' : ''} ${n === 0 ? 'opacity-50' : ''}`}
            >
              {selected && <Icon name="check" size={14} />}
              {c.label[locale]}
              <span className="tabular-nums opacity-80">{formatNumber(n, locale)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Types N" toolbar button: opens the colour legend in a popover (desktop / tablet). On mobile
 * the same palette lives in the Filters bottom sheet (Toolbar). Escape or a click outside
 * closes it; focus returns to the button.
 */
export function TypesFilter() {
  const { filters, setFilters, t, locale } = useExplorer();
  const { types } = usePaletteTypes();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const titleId = useId();
  const selected = filters.categories.length;

  useEffect(() => {
    if (!open) return;
    const close = (refocus: boolean) => {
      setOpen(false);
      if (refocus) button.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(true);
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    const onFocusOut = () =>
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (a && a !== document.body && !panel.current?.contains(a) && !button.current?.contains(a)) setOpen(false);
      });
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    const p = panel.current;
    p?.addEventListener('focusout', onFocusOut);
    // Focus the first type so keyboard users land in the panel.
    requestAnimationFrame(() => p?.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus());
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
      p?.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={`field field-pill inline-flex w-auto shrink-0 items-center gap-2 pr-3 font-bold ${selected ? 'is-set' : ''}`}
      >
        <Icon name="filter" size={16} className="text-savoia" />
        {t.map.typesButton}
        <span className="rounded-full bg-savoia-50 px-1.5 text-xs text-savoia-700 tabular-nums">
          {selected ? `${formatNumber(selected, locale)}/${formatNumber(types.length, locale)}` : formatNumber(types.length, locale)}
        </span>
        <Icon name="chevronDown" size={16} className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      <div
        ref={panel}
        id={panelId}
        role="group"
        aria-labelledby={titleId}
        hidden={!open}
        className="absolute top-full right-0 left-0 z-30 mt-2 max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-pop)]"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p id={titleId} className="font-bold text-navy">
            {t.map.typesTitle}
          </p>
          <p className="text-xs font-semibold text-muted">
            {selected ? (
              <>
                {fmt(t.map.typesSelected, { n: formatNumber(selected, locale) })} ·{' '}
                <button
                  type="button"
                  className="font-bold text-savoia-700 underline underline-offset-4"
                  onClick={() => setFilters({ categories: [] }, 'map')}
                >
                  {t.map.typesClear}
                </button>
              </>
            ) : (
              t.map.typesHint
            )}
          </p>
        </div>
        <TypePalette />
      </div>
    </>
  );
}
