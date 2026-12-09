'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { getUtm } from '@/lib/analytics';
import { CONSENT_OPEN_EVENT, gtmLoadsOn, storedConsent, updateConsent } from '@/lib/gtm';
import type { Locale } from '@/lib/i18n/config';
import { consentCopy } from './copy';

/**
 * Cookie banner (Garante 2021 guidelines): shown until the visitor chooses, "Reject" and
 * "Accept" with the same weight, no consent from scrolling or closing, reopened from the footer.
 * The choice drives Google Consent Mode v2 (src/lib/gtm.ts); advertising always stays denied.
 */
export function ConsentBanner({ locale }: { locale: Locale }) {
  const t = consentCopy(locale);
  const titleId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Read after hydration: the server never knows the stored choice.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!storedConsent()) setOpen(true);
    const reopen = () => setOpen(true);
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  if (!open) return null;

  const choose = (analytics: boolean) => {
    updateConsent({ analytics, ads: false }, getUtm());
    setOpen(false);
  };

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      lang={locale}
      className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-4 rounded-2xl border border-line bg-white p-4 text-ink shadow-[0_12px_40px_rgba(14,33,54,0.18)] sm:p-5 md:flex-row md:items-end">
        <div className="min-w-0 flex-1">
          <p id={titleId} className="text-[0.9375rem] font-bold">
            {t.title}
          </p>
          <p className="mt-1.5 text-sm text-muted">
            {t.body}{' '}
            <a href={`/${locale}/privacy`} className="font-semibold text-savoia-700 underline underline-offset-2">
              {t.privacy}
            </a>
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn btn-primary btn-sm min-w-28 flex-1" onClick={() => choose(false)}>
            {t.reject}
          </button>
          <button type="button" className="btn btn-primary btn-sm min-w-28 flex-1" onClick={() => choose(true)}>
            {t.accept}
          </button>
        </div>
      </div>
    </section>
  );
}

/** Footer link that reopens the banner (only where the container loads). */
export function CookieSettingsButton({ label }: { label: string }) {
  const pathname = usePathname();
  if (!gtmLoadsOn(pathname)) return null;
  return (
    <button type="button" className="hover:text-ink" onClick={() => window.dispatchEvent(new Event(CONSENT_OPEN_EVENT))}>
      {label}
    </button>
  );
}
