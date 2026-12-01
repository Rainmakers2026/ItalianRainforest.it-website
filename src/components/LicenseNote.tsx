import type { Locale } from '@/lib/i18n/config';
import { DATA_DISCLAIMER, LICENSE } from '@/lib/license';

/**
 * The content licence sentence, with the link to the official licence, and right below it the
 * data disclaimer. Inherits colour and size; valid inside a <p> or a <span>.
 */
export function LicenseNote({ locale, linkClassName = '' }: { locale: Locale; linkClassName?: string }) {
  const l = LICENSE[locale];
  return (
    <>
      {l.before}
      <a href={l.url} target="_blank" rel="license noopener" className={`font-semibold underline underline-offset-4 ${linkClassName}`}>
        {l.name}
      </a>
      {l.after}
      <span className="mt-1.5 block">{DATA_DISCLAIMER[locale]}</span>
    </>
  );
}
