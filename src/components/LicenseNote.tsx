import type { Locale } from '@/lib/i18n/config';
import { LICENSE } from '@/lib/license';

/** The content licence sentence, with the link to the official licence. Inherits colour and size. */
export function LicenseNote({ locale, linkClassName = '' }: { locale: Locale; linkClassName?: string }) {
  const l = LICENSE[locale];
  return (
    <>
      {l.before}
      <a href={l.url} target="_blank" rel="license noopener" className={`font-semibold underline underline-offset-4 ${linkClassName}`}>
        {l.name}
      </a>
      {l.after}
    </>
  );
}
