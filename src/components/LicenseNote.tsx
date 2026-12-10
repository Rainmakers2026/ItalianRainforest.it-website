import type { Locale } from '@/lib/i18n/config';
import { DATA_DISCLAIMER, LICENSE } from '@/lib/license';

/**
 * The content licence sentence, with the link to the official licence. With `disclaimer`
 * (in the footer only, owner request 2026-12-10) the data disclaimer follows right below it. Inherits colour
 * and size; valid inside a <p> or a <span>.
 */
export function LicenseNote({
  locale,
  linkClassName = '',
  disclaimer = false,
}: {
  locale: Locale;
  linkClassName?: string;
  disclaimer?: boolean;
}) {
  const l = LICENSE[locale];
  return (
    <>
      {l.before}
      <a href={l.url} target="_blank" rel="license noopener" className={`font-semibold underline underline-offset-4 ${linkClassName}`}>
        {l.name}
      </a>
      {l.after}
      {disclaimer && <span className="mt-4 block">{DATA_DISCLAIMER[locale]}</span>}
    </>
  );
}
