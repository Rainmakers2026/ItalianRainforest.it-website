import type { Dictionary } from '@/lib/i18n';
import type { Locale } from '@/lib/i18n/config';
import { CONTRIBUTORS, PARTNERS } from '@/lib/partners';
import { PartnerCta } from '../forms/PartnerForm';
import { PartnerGrid } from './PartnerGrid';
import { SectionHeader } from './SectionHeader';

/**
 * "Partner": the Ecosystem Partners and the Personal contributors of the giveback
 * (src/lib/partners.ts). Each partner opens a card with its profile and website when known.
 */
export function Partners({
  t,
  form,
  lead,
  locale,
  closeLabel,
}: {
  t: Dictionary['partners'];
  form: Dictionary['partnerForm'];
  lead: Dictionary['lead'];
  locale: Locale;
  closeLabel: string;
}) {
  return (
    <section id="partners" aria-labelledby="partners-title" className="section relative overflow-hidden bg-white">
      <div className="container-irf">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHeader caps id="partners-title" title={t.title} accent={t.accent} lead={t.lead} />
          {/* "Diventa partner / Become a partner": form in a dialog (mailto fallback without JavaScript). */}
          <PartnerCta label={t.cta} subject={t.subject} t={form} lead={lead} locale={locale} closeLabel={closeLabel} />
        </div>
        <PartnerGrid partners={PARTNERS} contributors={CONTRIBUTORS} locale={locale} t={t} closeLabel={closeLabel} />
      </div>
    </section>
  );
}
