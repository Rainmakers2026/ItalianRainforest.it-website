'use client';
/* eslint-disable @next/next/no-img-element -- small pre-sized partner logos in public/partners */

import { useCallback, useState } from 'react';
import { track } from '@/lib/analytics';
import type { Dictionary } from '@/lib/i18n';
import { fmt } from '@/lib/i18n';
import type { Locale } from '@/lib/i18n/config';
import type { Contributor, Partner } from '@/lib/partners';
import { OutboundLink } from '../OutboundLink';
import { Dialog, useLingering } from '../ui/Dialog';
import { Icon } from '../ui/Icon';

/**
 * Two lists (site copy 2026-12-04): Ecosystem Partner — one card per organisation (logo, or
 * its name when no logo is available, and its type always visible), each opening a card with
 * the profile and the website when known; Personal contributor — one card per person with a
 * round close-up (an empty circle until the photo is provided, see CONTRIBUTORS). Owner request 2026-12-09:
 * the portrait is cut out on white (scripts/prepare-contributor-photos.py, CUTOUT=1), the card is Savoia
 * (the colour of the "Vedi la mappa" button).
 */
export function PartnerGrid({
  partners,
  contributors,
  locale,
  t,
  closeLabel,
}: {
  partners: Partner[];
  contributors: Contributor[];
  locale: Locale;
  t: Dictionary['partners'];
  closeLabel: string;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const current = useLingering(partners.find((p) => p.key === openKey));
  const close = useCallback(() => setOpenKey(null), []);
  const [bioKey, setBioKey] = useState<string | null>(null);
  const bio = useLingering(contributors.find((c) => c.key === bioKey));
  const closeBio = useCallback(() => setBioKey(null), []);

  return (
    <>
      {/* Media partner and Content partner (owner request 2026-12-09), each with its count. */}
      {(['media', 'content'] as const)
        .filter((g) => partners.some((p) => p.group === g))
        .map((g, gi) => {
          const list = partners.filter((p) => p.group === g);
          return (
            <div key={g} className={`reveal ${gi ? 'mt-14' : 'mt-12'}`}>
              <h3 className="flex items-center gap-3 text-sm font-extrabold tracking-[0.14em] text-savoia-700 uppercase">
                {t.groups[g]}
                <span className="rounded-full bg-savoia-50 px-2 py-0.5 text-xs tabular-nums">{list.length}</span>
              </h3>
              <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {list.map((p) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenKey(p.key);
                        track('partner_open', { partner: p.key });
                      }}
                      aria-haspopup="dialog"
                      aria-label={fmt(t.open, { name: p.name })}
                      className="lift card group flex h-full w-full flex-col items-stretch overflow-hidden p-0 text-left"
                    >
                      <span className="flex h-28 items-center justify-center bg-white px-5">
                        {p.logo ? (
                          <img
                            src={p.logo}
                            alt=""
                            width={p.w}
                            height={p.h}
                            loading="lazy"
                            decoding="async"
                            className={`${(p.w ?? 2) / (p.h ?? 1) < 1.5 ? 'max-h-20' : 'max-h-12'} w-auto max-w-[85%] object-contain`}
                          />
                        ) : (
                          <span className="text-center text-lg leading-tight font-black tracking-[-0.01em] text-navy">{p.name}</span>
                        )}
                      </span>
                      <span className="flex flex-1 flex-col gap-0.5 border-t border-line bg-mist/60 px-4 py-3">
                        <span className="text-[0.9375rem] leading-snug font-bold text-ink">{p.name}</span>
                        {p.kind && <span className="text-xs font-bold tracking-[0.1em] text-subtle uppercase">{p.kind[locale]}</span>}
                      </span>
                    </button>
                  </li>
                ))}
                {g === 'content' && (
                  <li className="flex min-h-40 flex-col items-center justify-center rounded-[var(--radius-card)] border border-dashed border-line-strong bg-sky-50/60 p-5 text-center">
                    <span className="text-sm font-extrabold text-savoia-700">{t.moreTitle}</span>
                    {t.moreText && <span className="mt-1 text-sm text-subtle">{t.moreText}</span>}
                  </li>
                )}
              </ul>
            </div>
          );
        })}

      <div className="reveal mt-14">
        <h3 className="flex items-center gap-3 text-sm font-extrabold tracking-[0.14em] text-savoia-700 uppercase">
          {t.contributorsTitle}
          <span className="rounded-full bg-savoia-50 px-2 py-0.5 text-xs tabular-nums">{contributors.length}</span>
        </h3>
        {/* Same-size cards, 4 per row on desktop (homepage revision 2026-12-10): name + "Read the bio",
            the full bio opens in a dialog so the grid never grows. */}
        <ul className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {contributors.map((c) => (
            <li
              key={c.key}
              className="group/c flex h-full flex-col items-center gap-3 rounded-[var(--radius-card)] bg-savoia px-4 py-6 text-center text-white shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-300 ease-out hover:shadow-[0_18px_40px_-18px_rgb(20_45_74/0.45)] motion-safe:hover:-translate-y-1"
            >
              <ContributorPhoto c={c} t={t} className="size-24 sm:size-28" />
              <span className="text-lg leading-snug font-extrabold text-white sm:text-xl">{c.name}</span>
              {c.bio?.[locale] && (
                <button
                  type="button"
                  onClick={() => setBioKey(c.key)}
                  aria-haspopup="dialog"
                  aria-label={fmt(t.readBioAria, { name: c.name })}
                  className="mt-auto inline-flex min-h-9 items-center gap-1 rounded-full border border-white/40 px-3.5 text-[0.8125rem] font-bold text-white transition-colors hover:border-white hover:bg-white/10"
                >
                  {t.readBio}
                  <Icon name="plus" size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <Dialog open={!!bioKey} onClose={closeBio} closeLabel={closeLabel} labelledBy="contributor-title" bare>
        {bio && (
          <div className="-mx-5 -mt-5 text-center">
            <div className="relative h-24 bg-[linear-gradient(135deg,#3a52c2,#4b61d1_55%,#6079e0)]">
              <button
                type="button"
                onClick={closeBio}
                className="absolute top-3 right-3 inline-flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/30"
                aria-label={closeLabel}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="relative -mt-16 flex justify-center">
              <ContributorPhoto c={bio} t={t} className="size-32" ring="ring-4 ring-white shadow-[var(--shadow-card)]" />
            </div>
            <div className="px-6 pt-4 pb-2">
              <p className="text-xs font-extrabold tracking-[0.14em] text-savoia-700 uppercase">{t.contributorLabel}</p>
              <h3 id="contributor-title" className="mt-1 text-2xl font-extrabold text-navy">
                {bio.name}
              </h3>
              <p className="mt-3 leading-relaxed text-muted">{bio.bio?.[locale]}</p>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!openKey} onClose={close} closeLabel={closeLabel} labelledBy="partner-title" bare>
        {current && (
          <div className="grid gap-5">
            <div className="flex items-start justify-between gap-4">
              {current.kind ? (
                <span className="inline-flex w-fit items-center rounded-full bg-savoia-50 px-3 py-1 text-xs font-bold text-savoia-700">
                  {current.kind[locale]}
                </span>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={close}
                className="-mt-1 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink"
                aria-label={closeLabel}
              >
                <Icon name="x" />
              </button>
            </div>
            {current.logo && (
              <div className="flex h-28 items-center justify-center rounded-2xl bg-mist px-6">
                <img
                  src={current.logo}
                  alt={current.name}
                  width={current.w}
                  height={current.h}
                  className={`${(current.w ?? 2) / (current.h ?? 1) < 1.5 ? 'max-h-24' : 'max-h-20'} w-auto max-w-full object-contain`}
                />
              </div>
            )}
            <div>
              <h3 id="partner-title" className="text-xl font-extrabold text-navy">
                {current.name}
              </h3>
              {current.description && <p className="mt-2 leading-relaxed text-muted">{current.description[locale]}</p>}
            </div>
            <dl className="grid gap-2 border-t border-line pt-4 text-sm empty:hidden">
              {current.kind && (
                <div className="flex justify-between gap-4">
                  <dt className="font-semibold text-subtle">{t.kindLabel}</dt>
                  <dd className="text-right font-bold text-ink">{current.kind[locale]}</dd>
                </div>
              )}
              {current.since && (
                <div className="flex justify-between gap-4">
                  <dt className="font-semibold text-subtle">{t.sinceLabel}</dt>
                  <dd className="text-right font-bold text-ink tabular-nums">{current.since}</dd>
                </div>
              )}
              {current.url && (
                <div className="flex justify-between gap-4">
                  <dt className="font-semibold text-subtle">{t.websiteLabel}</dt>
                  <dd className="truncate text-right font-bold text-ink">{new URL(current.url).hostname.replace(/^www\./, '')}</dd>
                </div>
              )}
            </dl>
            {current.url && (
              <OutboundLink
                href={current.url}
                event="partner_outbound"
                props={{ partner: current.key }}
                className="btn btn-primary w-full justify-center"
              >
                {t.visit}
                <Icon name="external" size={16} />
              </OutboundLink>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}

/** Round close-up on white (an empty circle until the photo is provided). */
function ContributorPhoto({
  c,
  t,
  className,
  ring = 'ring-4 ring-white/25 group-hover/c:ring-white/60',
}: {
  c: Contributor;
  t: Dictionary['partners'];
  className: string;
  ring?: string;
}) {
  return c.photo ? (
    <span className={`block shrink-0 overflow-hidden rounded-full bg-white transition-[box-shadow] duration-300 ${ring}`}>
      <img
        src={c.photo}
        alt={c.name}
        width={360}
        height={360}
        loading="lazy"
        decoding="async"
        className={`${className} object-cover transition-transform duration-500 ease-out motion-safe:group-hover/c:scale-[1.07]`}
      />
    </span>
  ) : (
    <span
      className={`${className} shrink-0 rounded-full border-2 border-dashed border-white/50 bg-white`}
      role="img"
      aria-label={fmt(t.photoSoon, { name: c.name })}
    />
  );
}
