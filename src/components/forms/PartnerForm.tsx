'use client';

import { useCallback, useId, useRef, useState } from 'react';
import { getUtm, track } from '@/lib/analytics';
import { fmt, type Dictionary } from '@/lib/i18n';
import type { Locale } from '@/lib/i18n/config';
import { SITE } from '@/lib/site';
import { newRequestId, originOf, pageLocale } from '@/lib/submission';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { ConsentFields, EMAIL_RE, FieldError, postJson, readCommon, useElapsed } from './FormBits';

type Strings = Dictionary['partnerForm'];
type Field = 'firstName' | 'lastName' | 'email' | 'organization' | 'role' | 'website' | 'phone' | 'message' | 'consent';
type Errors = Partial<Record<Field | 'form', string>>;

/** Same rules as the server (src/lib/leads.ts PartnerRequestSchema / phoneSchema) and the SQL checks. */
const PHONE_RE = /^\+?[0-9 ().\/-]{6,30}$/;
const WEBSITE_RE = /^(https?:\/\/)?[^\s/$.?#][^\s]*\.[^\s]{2,}$/i;
const chars = (s: string) => [...s].length;

function Input({
  id,
  name,
  label,
  error,
  required = false,
  ...rest
}: {
  id: string;
  name: Field;
  label: string;
  error?: string;
  required?: boolean;
  type?: string;
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'url';
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-bold text-navy">
        {label}
        {required && (
          <span aria-hidden="true" className="text-danger">
            {' '}
            *
          </span>
        )}
      </label>
      <input
        id={id}
        name={name}
        type="text"
        required={required}
        aria-required={required || undefined}
        className="field"
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        {...rest}
      />
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}

/**
 * "Diventa partner / Become a partner": the CTA of the Partner section and its form (dialog).
 * IT and EN share the same endpoint (POST /api/partner → Supabase partner_requests → Airtable
 * IRF - USERS REQUESTS + internal notification). The `mailto:` link stays as the fallback when
 * JavaScript is not available. No newsletter, no partnership category.
 */
export function PartnerCta({
  label,
  subject,
  t,
  lead,
  locale,
  closeLabel,
}: {
  label: string;
  subject: string;
  t: Strings;
  lead: Dictionary['lead'];
  locale: Locale;
  closeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const elapsed = useElapsed();
  const formRef = useRef<HTMLFormElement>(null);
  // One submission = one id: a retry after an error never creates a second request.
  const requestId = useRef('');
  const titleId = useId();
  const ids = {
    first: useId(),
    last: useId(),
    email: useId(),
    org: useId(),
    role: useId(),
    web: useId(),
    phone: useId(),
    msg: useId(),
  };
  const close = useCallback(() => setOpen(false), []);

  const show = (e: React.MouseEvent) => {
    e.preventDefault();
    setErrors({});
    setDone(false);
    elapsed.reset();
    setOpen(true);
    track('partner_form_view');
    setTimeout(() => formRef.current?.querySelector<HTMLElement>('input[name="firstName"]')?.focus({ preventScroll: true }), 60);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    const { email, consent, company_url, fd } = readCommon(e.currentTarget);
    const get = (k: Field) => String(fd.get(k) ?? '').trim();
    const v = {
      firstName: get('firstName'),
      lastName: get('lastName'),
      organization: get('organization'),
      role: get('role'),
      website: get('website'),
      phone: get('phone'),
      message: get('message'),
    };
    const digits = v.phone.replace(/\D/g, '').length;
    const errs: Errors = {};
    if (!v.firstName) errs.firstName = t.errors.firstName;
    if (!v.lastName) errs.lastName = t.errors.lastName;
    if (!EMAIL_RE.test(email)) errs.email = t.errors.email;
    if (!v.organization) errs.organization = t.errors.organization;
    if (v.website && !WEBSITE_RE.test(v.website)) errs.website = t.errors.website;
    if (v.phone && (!PHONE_RE.test(v.phone) || digits < 6 || digits > 15)) errs.phone = t.errors.phone;
    // Characters as the server and PostgreSQL count them (an emoji is one character).
    if (chars(v.message) < 10) errs.message = t.errors.message;
    if (!consent) errs.consent = t.errors.consent;
    setErrors(errs);
    if (Object.keys(errs).length) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSending(true);
    track('partner_form_submit');
    requestId.current ||= newRequestId();
    const res = await postJson('/api/partner', {
      ...v,
      email,
      consent: true,
      // The real page language (/it or /en): the team answers in it.
      locale: typeof window === 'undefined' ? locale : pageLocale(),
      requestId: requestId.current,
      origin: originOf('partners', 'become_partner'),
      utm: getUtm(),
      company_url,
      elapsed: elapsed.get(),
    });
    setSending(false);
    if (!res.ok) {
      const msg = res.status === 429 ? t.errors.rate : res.status === 503 ? t.errors.unavailable : t.errors.generic;
      setErrors({ form: fmt(msg, { email: SITE.email }) });
      return;
    }
    requestId.current = '';
    formRef.current?.reset();
    setDone(true);
    track('partner_form_success');
  };

  const consentStrings = { ...lead, consent: t.consent };

  return (
    <>
      <a
        href={`mailto:${SITE.email}?subject=${encodeURIComponent(subject)}`}
        onClick={show}
        className="reveal btn btn-outline"
        aria-haspopup="dialog"
      >
        <Icon name="handshake" size={18} />
        {label}
      </a>
      <Dialog open={open} onClose={close} title={t.title} labelledBy={titleId} closeLabel={closeLabel}>
        {done ? (
          <div role="status" className="flex flex-col items-start gap-3">
            <p className="flex items-center gap-2 text-lg font-extrabold text-success">
              <Icon name="check" /> {t.successTitle}
            </p>
            <p className="text-sm leading-relaxed text-ink">{t.success}</p>
            <button type="button" className="btn btn-outline" onClick={close}>
              {t.close}
            </button>
          </div>
        ) : (
          <form ref={formRef} onSubmit={submit} noValidate className="relative grid gap-4" lang={locale}>
            <p className="text-sm leading-relaxed text-muted">{t.lead}</p>
            <p className="text-xs text-muted">{t.required}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                id={ids.first}
                name="firstName"
                label={t.firstName}
                required
                autoComplete="given-name"
                maxLength={100}
                error={errors.firstName}
              />
              <Input
                id={ids.last}
                name="lastName"
                label={t.lastName}
                required
                autoComplete="family-name"
                maxLength={100}
                error={errors.lastName}
              />
            </div>
            <div>
              <label htmlFor={ids.email} className="mb-1 block text-sm font-bold text-navy">
                {t.email}
                <span aria-hidden="true" className="text-danger">
                  {' '}
                  *
                </span>
              </label>
              <input
                id={ids.email}
                name="email"
                type="email"
                autoComplete="email"
                required
                aria-required
                maxLength={200}
                placeholder={t.emailPlaceholder}
                className="field"
                aria-invalid={errors.email ? 'true' : undefined}
                aria-describedby={errors.email ? `${ids.email}-err` : undefined}
              />
              <FieldError id={`${ids.email}-err`}>{errors.email}</FieldError>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                id={ids.org}
                name="organization"
                label={t.organization}
                required
                autoComplete="organization"
                maxLength={200}
                placeholder={t.organizationPlaceholder}
                error={errors.organization}
              />
              <Input
                id={ids.role}
                name="role"
                label={t.role}
                autoComplete="organization-title"
                maxLength={120}
                placeholder={t.rolePlaceholder}
                error={errors.role}
              />
              <Input
                id={ids.web}
                name="website"
                label={t.website}
                type="url"
                inputMode="url"
                autoComplete="url"
                maxLength={300}
                placeholder="https://"
                error={errors.website}
              />
              <Input
                id={ids.phone}
                name="phone"
                label={t.phone}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={30}
                placeholder={t.phonePlaceholder}
                error={errors.phone}
              />
            </div>
            <div>
              <label htmlFor={ids.msg} className="mb-1 block text-sm font-bold text-navy">
                {t.message}
                <span aria-hidden="true" className="text-danger">
                  {' '}
                  *
                </span>
              </label>
              <textarea
                id={ids.msg}
                name="message"
                rows={5}
                maxLength={3000}
                required
                aria-required
                placeholder={t.messagePlaceholder}
                className="field resize-y"
                aria-invalid={errors.message ? 'true' : undefined}
                aria-describedby={errors.message ? `${ids.msg}-err` : undefined}
              />
              <FieldError id={`${ids.msg}-err`}>{errors.message}</FieldError>
            </div>
            <ConsentFields t={consentStrings} locale={locale} error={errors.consent} marketing={false} />
            {errors.form && (
              <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">
                {errors.form}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-4">
              <button type="submit" className="btn btn-primary" disabled={sending} aria-busy={sending}>
                {sending ? t.sending : t.submit}
              </button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}
