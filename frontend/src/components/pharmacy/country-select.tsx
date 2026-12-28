import { useTranslation } from 'react-i18next';
import { useCountries } from '@/hooks/use-countries';

interface CountrySelectProps {
  id: string;
  value: string;
  onChange: (country: string) => void;
  required?: boolean;
}

export function CountrySelect({ id, value, onChange, required }: CountrySelectProps) {
  const { t } = useTranslation();
  const { countries, isError, refetch } = useCountries();

  return (
    <>
      <select
        id={id}
        className="mt-1 h-11 w-full rounded-[var(--radius-md)] border border-border-subtle bg-surface-base px-3 text-sm"
        value={value}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        data-testid="country-select"
      >
        <option value="">{t('country.placeholder')}</option>
        {countries.map((country) => (
          <option key={country.code} value={country.code}>{country.name} ({country.currency})</option>
        ))}
      </select>
      {isError && (
        <button type="button" className="mt-1 text-sm text-danger underline" onClick={() => void refetch()}>
          {t('country.loadError')}
        </button>
      )}
    </>
  );
}
