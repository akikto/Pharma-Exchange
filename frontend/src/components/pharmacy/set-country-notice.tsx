import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import { CountrySelect } from '@/components/pharmacy/country-select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useSetMyCountry } from '@/hooks/use-countries';
import { needsCountry } from '@/lib/auth-utils';
import { getErrorMessage } from '@/lib/api-errors';
import { useAuthStore } from '@/stores/auth-store';

/** Asks pharmacies registered before countries were recorded; renders nothing for everyone else. */
export function SetCountryNotice() {
  const required = useAuthStore((s) => needsCountry(s.user));
  return required ? <SetCountryForm /> : null;
}

function SetCountryForm() {
  const { t } = useTranslation();
  const save = useSetMyCountry();
  const [country, setCountry] = useState('');

  return (
    <section
      className="flex gap-3 rounded-[var(--radius-md)] border border-warning/40 bg-warning/5 p-3"
      data-testid="set-country-notice"
    >
      <Globe className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="text-sm font-semibold">{t('country.noticeTitle')}</h3>
        <p className="text-sm text-text-secondary">{t('country.noticeBody')}</p>
        <Label htmlFor="notice-country">{t('country.label')}</Label>
        <CountrySelect id="notice-country" value={country} onChange={setCountry} />
        <p className="text-xs text-text-secondary">{t('country.once')}</p>
        {save.isError && <p className="text-sm text-danger" role="alert">{getErrorMessage(save.error)}</p>}
        <Button size="sm" loading={save.isPending} disabled={!country} onClick={() => save.mutate(country)}>
          {t('country.save')}
        </Button>
      </div>
    </section>
  );
}
