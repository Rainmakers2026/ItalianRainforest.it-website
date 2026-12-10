'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getUtm, track } from '@/lib/analytics';
import type { PublicPlayer } from '@/lib/data/schema';
import { searchScore } from '@/lib/filters';
import type { Locale } from '@/lib/i18n/config';
import type { Dictionary } from '@/lib/i18n';
import { newRequestId, originOf } from '@/lib/submission';
import { Icon } from '../ui/Icon';
import {
  ConsentFields,
  EMAIL_RE,
  EmailField,
  errorMessage,
  FieldError,
  postJson,
  readCommon,
  useElapsed,
  type FormErrors,
} from './FormBits';

type Kind = 'new' | 'correction' | 'other';
/** Same rule as the server (src/lib/leads.ts phoneSchema): optional +, digits and separators. */
const PHONE_RE = /^\+?[0-9 ().\/-]{6,30}$/;

/** A required text input of the referent block. */
function TextField({
  id,
  name,
  label,
  error,
  type = 'text',
  ...rest
}: {
  id: string;
  name: string;
  label: string;
  error?: string;
  type?: string;
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-bold text-navy">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        required
        className="field"
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        {...rest}
      />
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}
/** `cta`: what opened the form (recorded as provenance), e.g. "contact_new". */
export type SuggestDetail = { type?: Kind; organization?: string; cta?: string };

/** Opens/prefills the update form from anywhere on the page. */
export function openSuggest(detail: SuggestDetail) {
  window.dispatchEvent(new CustomEvent<SuggestDetail>('irf:suggest', { detail }));
}

type PlayerHit = Pick<PublicPlayer, 'id' | 'name' | 'location'>;

/**
 * Search over the public dataset (/api/players: public fields only, the same data as the map),
 * loaded the first time the field is used. Picking a player fills the organisation with its
 * exact public name; free text is still accepted when the player is not found.
 */
function PlayerSearch({
  t,
  value,
  onChange,
  error,
  id,
}: {
  t: Dictionary['update'];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  id: string;
}) {
  const [players, setPlayers] = useState<PublicPlayer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();

  const load = () => {
    if (players || loading) return;
    setLoading(true);
    fetch('/api/players')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { players?: PublicPlayer[] }) => setPlayers(d.players ?? []))
      .catch(() => setPlayers([]))
      .finally(() => setLoading(false));
  };

  const hits: PlayerHit[] = useMemo(() => {
    if (!players || !value.trim()) return [];
    return players
      .map((p) => [p, searchScore(p, value)] as const)
      .filter(([, sc]) => sc >= 40)
      .sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name))
      .slice(0, 6)
      .map(([p]) => p);
  }, [players, value]);
  const exact = hits.some((p) => p.name === value);
  const showList = open && value.trim().length > 0 && !exact && (loading || players !== null);
  const current = active >= 0 && active < hits.length ? active : -1;

  const choose = (p: PlayerHit) => {
    onChange(p.name);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-sm font-bold text-navy">
        {t.player}
      </label>
      <div className="relative">
        <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-savoia" />
        <input
          id={id}
          type="text"
          name="organization"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && current >= 0 ? `${listId}-${current}` : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          required
          value={value}
          placeholder={t.playerPlaceholder}
          onFocus={() => {
            load();
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onChange={(e) => {
            load();
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && hits.length) {
              e.preventDefault();
              setOpen(true);
              setActive((i) => (i + 1) % hits.length);
            } else if (e.key === 'ArrowUp' && hits.length) {
              e.preventDefault();
              setActive((i) => (i <= 0 ? hits.length - 1 : i - 1));
            } else if (e.key === 'Enter' && showList && current >= 0) {
              e.preventDefault();
              choose(hits[current]!);
            } else if (e.key === 'Escape' && showList) {
              e.preventDefault();
              setOpen(false);
            }
          }}
          className="field pl-10"
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? `${id}-err` : undefined}
        />
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label={t.playerSuggestions}
        hidden={!showList}
        className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]"
      >
        {hits.map((p, i) => (
          <li
            key={p.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === current}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(p)}
            className={`cursor-pointer px-3 py-2 ${i === current ? 'bg-mist' : ''}`}
          >
            <span className="block truncate text-sm font-bold text-ink">{p.name}</span>
            {p.location?.city && <span className="block truncate text-xs text-muted">{p.location.city}</span>}
          </li>
        ))}
        {!hits.length && (
          <li role="presentation" className="px-3 py-2 text-sm text-muted">
            {loading ? t.playerLoading : t.playerNone}
          </li>
        )}
      </ul>
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}

/**
 * "Aggiorna il database / Update the database", in two steps (homepage revision 2026-12-10):
 * first "add or edit?", then the matching form (← Change choice goes back). Submissions go to
 * Supabase (/api/suggest → database_update_requests, review_status PENDING) and are reviewed
 * before publication; same payload, validation, anti-spam and consents as before (the old type
 * radio is now the choice of step 1). Nothing is written to Airtable.
 */
export function UpdateForm({ t, lead, locale }: { t: Dictionary['update']; lead: Dictionary['lead']; locale: Locale }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [org, setOrg] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const elapsed = useElapsed();
  const formRef = useRef<HTMLFormElement>(null);
  const stepRef = useRef<HTMLHeadingElement>(null);
  const chooseRef = useRef<HTMLDivElement>(null);
  const focusOnStep = useRef<'form' | 'choose' | null>(null);
  // One submission = one id: a retry after an error never creates a second request.
  const requestId = useRef('');
  const cta = useRef('update_form');
  const ids = { org: useId(), web: useId(), det: useId(), first: useId(), last: useId(), phone: useId(), step: useId() };

  const pick = (k: Kind | null, focus: 'form' | 'choose' | null = k ? 'form' : 'choose') => {
    setKind(k);
    setErrors({});
    requestId.current = '';
    focusOnStep.current = focus;
  };

  // Move the focus to the new step (keyboard and screen-reader users land on it).
  useEffect(() => {
    const target = focusOnStep.current;
    focusOnStep.current = null;
    if (target === 'form') stepRef.current?.focus({ preventScroll: true });
    else if (target === 'choose') chooseRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [kind]);

  useEffect(() => {
    elapsed.reset();
    const onSuggest = (e: Event) => {
      const d = (e as CustomEvent<SuggestDetail>).detail ?? {};
      pick(d.type ?? (d.organization ? 'correction' : 'new'), null);
      if (d.organization !== undefined) setOrg(d.organization);
      if (d.cta) cta.current = d.cta;
      setDone(false);
      setTimeout(
        () =>
          formRef.current?.querySelector<HTMLElement>(d.organization ? 'textarea' : 'input[type="text"]')?.focus({ preventScroll: true }),
        450,
      );
    };
    window.addEventListener('irf:suggest', onSuggest);
    return () => window.removeEventListener('irf:suggest', onSuggest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!kind || sending) return;
    const { email, consent, marketing, company_url, fd } = readCommon(e.currentTarget);
    const details = String(fd.get('details') ?? '').trim();
    const firstName = String(fd.get('firstName') ?? '').trim();
    const lastName = String(fd.get('lastName') ?? '').trim();
    const phone = String(fd.get('phone') ?? '').trim();
    const digits = phone.replace(/\D/g, '').length;
    const errs: FormErrors = {};
    if (!org.trim()) errs.org = kind === 'correction' ? t.errors.player : t.errors.org;
    // Characters as the server and PostgreSQL count them (an emoji is one character).
    if ([...details].length < 10) errs.details = t.errors.details;
    if (!firstName) errs.firstName = t.errors.firstName;
    if (!lastName) errs.lastName = t.errors.lastName;
    if (!EMAIL_RE.test(email)) errs.email = lead.errors.email;
    if (!PHONE_RE.test(phone) || digits < 6 || digits > 15) errs.phone = t.errors.phone;
    if (!consent) errs.consent = lead.errors.consent;
    setErrors(errs);
    if (Object.keys(errs).length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSending(true);
    track('update_form_submit', { type: kind });
    requestId.current ||= newRequestId();
    const res = await postJson('/api/suggest', {
      type: kind,
      organization: org.trim(),
      website: String(fd.get('website') ?? '').trim(),
      details,
      firstName,
      lastName,
      email,
      phone,
      consent: true,
      marketing,
      locale,
      requestId: requestId.current,
      origin: originOf('update', cta.current),
      utm: getUtm(),
      company_url,
      elapsed: elapsed.get(),
    });
    setSending(false);
    if (!res.ok) return setErrors({ form: errorMessage(res.status, lead) });
    track('update_form_success', { type: kind });
    requestId.current = '';
    cta.current = 'update_form';
    setDone(true);
    setOrg('');
    setKind(null);
    formRef.current?.reset();
  };

  if (done) {
    return (
      <div role="status" className="card flex flex-col items-start gap-3 p-6 md:p-8">
        <p className="flex items-center gap-2 text-lg font-extrabold text-success">
          <Icon name="check" /> {t.success}
        </p>
        <button type="button" className="btn btn-outline" onClick={() => setDone(false)}>
          {t.cta}
        </button>
      </div>
    );
  }

  // Step 1: add or edit?
  if (!kind) {
    const choices = [
      { k: 'new' as const, icon: 'plus' as const, title: t.addTitle, text: t.addText, cta: t.addCta, tone: 'bg-savoia' },
      { k: 'correction' as const, icon: 'edit' as const, title: t.editTitle, text: t.editText, cta: t.editCta, tone: 'bg-[#2a8fb8]' },
    ];
    return (
      <div className="card grid gap-5 p-5 shadow-[var(--shadow-card)] md:p-7">
        <div>
          <p className="text-xs font-extrabold tracking-[0.12em] text-subtle uppercase">{t.stepChoose}</p>
          <h3 className="mt-1 text-lg font-extrabold text-navy">{t.chooseTitle}</h3>
        </div>
        <div ref={chooseRef} className="grid gap-4 sm:grid-cols-2">
          {choices.map((c) => (
            <button
              key={c.k}
              type="button"
              onClick={() => pick(c.k)}
              className="lift group flex items-start gap-4 rounded-2xl border border-line bg-white p-5 text-left shadow-[var(--shadow-card)] transition-colors hover:border-savoia"
            >
              <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-white ${c.tone}`} aria-hidden="true">
                <Icon name={c.icon} size={20} />
              </span>
              <span className="min-w-0">
                <span className="block font-extrabold text-navy">{c.title}</span>
                <span className="mt-1 block text-sm leading-relaxed text-muted">{c.text}</span>
                <span className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-savoia-700 group-hover:underline">
                  {c.cta}
                  <Icon name="arrowRight" size={14} />
                </span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">
          {t.otherQuestion}{' '}
          <a href="#contacts" className="font-bold text-savoia-700 underline underline-offset-4">
            {t.otherLink}
          </a>
        </p>
      </div>
    );
  }

  const isEdit = kind === 'correction';
  return (
    <form ref={formRef} onSubmit={submit} noValidate className="card relative grid gap-4 p-5 shadow-[var(--shadow-card)] md:p-7">
      <div>
        <p className="flex flex-wrap items-center gap-x-2 text-xs font-extrabold tracking-[0.12em] text-subtle uppercase">
          {t.stepForm}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => pick(null)}
            className="inline-flex items-center gap-1 font-extrabold tracking-[0.12em] text-savoia-700 uppercase hover:underline"
          >
            <Icon name="arrowLeft" size={14} />
            {t.changeChoice}
          </button>
        </p>
        <h3 ref={stepRef} id={ids.step} tabIndex={-1} className="mt-1 text-lg font-extrabold text-navy outline-none">
          {isEdit ? t.editTitle : kind === 'new' ? t.addTitle : t.types.other}
        </h3>
      </div>
      {isEdit ? (
        <div className="sm:max-w-[calc(50%-0.5rem)]">
          <PlayerSearch t={t} id={ids.org} value={org} onChange={setOrg} error={errors.org} />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.org} className="mb-1 block text-sm font-bold text-navy">
              {t.org}
            </label>
            <input
              id={ids.org}
              type="text"
              name="organization"
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              maxLength={200}
              required
              className="field"
              aria-invalid={errors.org ? 'true' : undefined}
              aria-describedby={errors.org ? `${ids.org}-err` : undefined}
            />
            <FieldError id={`${ids.org}-err`}>{errors.org}</FieldError>
          </div>
          <div>
            <label htmlFor={ids.web} className="mb-1 block text-sm font-bold text-navy">
              {t.website}
            </label>
            <input id={ids.web} type="url" name="website" inputMode="url" maxLength={300} placeholder="https://" className="field" />
          </div>
        </div>
      )}
      <div>
        <label htmlFor={ids.det} className="mb-1 block text-sm font-bold text-navy">
          {isEdit ? t.fix : t.details}
        </label>
        <textarea
          id={ids.det}
          name="details"
          rows={4}
          maxLength={3000}
          required
          placeholder={isEdit ? t.fixPlaceholder : t.detailsPlaceholder}
          className="field resize-y"
          aria-invalid={errors.details ? 'true' : undefined}
          aria-describedby={errors.details ? `${ids.det}-err` : undefined}
        />
        <FieldError id={`${ids.det}-err`}>{errors.details}</FieldError>
      </div>
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-sm font-extrabold tracking-[0.08em] text-savoia-700 uppercase">{t.referent}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={ids.first}
            name="firstName"
            label={t.firstName}
            autoComplete="given-name"
            maxLength={100}
            error={errors.firstName}
          />
          <TextField id={ids.last} name="lastName" label={t.lastName} autoComplete="family-name" maxLength={100} error={errors.lastName} />
          <EmailField t={lead} error={errors.email} label={t.email} />
          <TextField
            id={ids.phone}
            name="phone"
            type="tel"
            label={t.phone}
            autoComplete="tel"
            maxLength={30}
            placeholder="+39 …"
            error={errors.phone}
          />
        </div>
      </fieldset>
      <ConsentFields t={lead} locale={locale} error={errors.consent} />
      {errors.form && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="btn btn-primary" disabled={sending} aria-busy={sending}>
          {sending ? lead.sending : t.submit}
        </button>
      </div>
    </form>
  );
}
