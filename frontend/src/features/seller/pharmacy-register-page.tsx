import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MapPin } from 'lucide-react';
import { TopBar } from '@/components/layout/top-bar';
import { CountrySelect } from '@/components/pharmacy/country-select';
import { PharmacyDocuments } from '@/components/pharmacy/pharmacy-documents';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ListSkeleton } from '@/components/ui/skeleton';
import { StatusChip } from '@/components/ui/status-chip';
import { useGeolocation } from '@/hooks/use-geolocation';
import { useMyPharmacy } from '@/hooks/use-pharmacy';
import { apiClient } from '@/lib/api';
import { getErrorMessage } from '@/lib/api-errors';
import { pharmacyToFormValues, type PharmacyFormValues } from '@/lib/pharmacy-registration';
import { useAuthStore } from '@/stores/auth-store';
import type { MyPharmacy } from '@/types';

const STATUS_VARIANT = {
  PENDING: 'warning',
  UNDER_REVIEW: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
} as const;

/** Registration, document upload and re-application after a rejection. */
export function PharmacyRegisterPage() {
  const { t } = useTranslation();
  const hasPharmacy = useAuthStore((s) => Boolean(s.user?.pharmacy));
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const { data: pharmacy, isLoading, isError, refetch } = useMyPharmacy(hasPharmacy);

  if (hasPharmacy && isLoading) return <div className="p-4"><ListSkeleton /></div>;
  if (hasPharmacy && (isError || !pharmacy)) {
    return (
      <div className="space-y-3 p-4 text-center">
        <p className="text-danger">{t('common.error')}</p>
        <Button variant="secondary" onClick={() => void refetch()}>{t('common.retry')}</Button>
      </div>
    );
  }

  const rejected = pharmacy?.verificationStatus === 'REJECTED';
  const showForm = !pharmacy || rejected;
  const title = !pharmacy
    ? t('pharmacyRegister.title')
    : rejected ? t('pharmacyRegister.reapplyTitle') : t('pharmacyRegister.statusTitle');

  return (
    <div>
      <TopBar title={title} showBack />
      <div className="space-y-4 p-4">
        {pharmacy && !rejected && (
          <section className="space-y-2 rounded-[var(--radius-md)] border border-border-subtle p-4" data-testid="pharmacy-status">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{pharmacy.name}</h2>
              <StatusChip
                label={t(`admin.sellers.status.${pharmacy.verificationStatus}`)}
                variant={STATUS_VARIANT[pharmacy.verificationStatus]}
              />
            </div>
            <p className="text-sm text-text-secondary">{t(`pharmacyRegister.status.${pharmacy.verificationStatus}`)}</p>
          </section>
        )}

        {rejected && (
          <section className="rounded-[var(--radius-md)] border border-danger/30 bg-danger/5 p-4" role="alert">
            <h2 className="font-semibold text-danger">{t('pharmacyRegister.rejectedTitle')}</h2>
            {pharmacy.rejectionReason && <p className="mt-1 text-sm">{pharmacy.rejectionReason}</p>}
            <p className="mt-1 text-sm text-text-secondary">{t('pharmacyRegister.rejectedHint')}</p>
          </section>
        )}

        {showForm && <PharmacyForm pharmacy={pharmacy} />}

        {pharmacy && (pharmacy.verificationStatus === 'PENDING' || pharmacy.verificationStatus === 'UNDER_REVIEW') && (
          <PharmacyDocuments documents={pharmacy.documents} onUploaded={() => void fetchProfile()} />
        )}
      </div>
    </div>
  );
}

function PharmacyForm({ pharmacy }: { pharmacy?: MyPharmacy }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const { coords, error: geoError, loading: locating, requestLocation } = useGeolocation();
  const [form, setForm] = useState<PharmacyFormValues>(() => pharmacyToFormValues(pharmacy));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { setForm(pharmacyToFormValues(pharmacy)); }, [pharmacy]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiClient.post('/pharmacies/register', { ...form, ...(coords ?? {}) });
      await qc.invalidateQueries({ queryKey: ['pharmacy', 'me'] });
      await fetchProfile();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof PharmacyFormValues, options: { required?: boolean; minLength?: number } = {}) => (
    <div>
      <Label htmlFor={`pharmacy-${key}`}>{t(`pharmacyRegister.${key}`)}</Label>
      <Input
        id={`pharmacy-${key}`}
        className="mt-1"
        value={form[key]}
        onChange={(e) => setForm((current) => ({ ...current, [key]: e.target.value }))}
        {...options}
      />
    </div>
  );

  return (
    <form className="space-y-4" onSubmit={submit}>
      {field('name', { required: true, minLength: 2 })}
      {field('licenseNumber', { required: true })}
      <div>
        <Label htmlFor="pharmacy-country">{t('country.label')}</Label>
        <CountrySelect
          id="pharmacy-country"
          value={form.country}
          onChange={(country) => setForm((current) => ({ ...current, country }))}
          required
        />
        <p className="mt-1 text-xs text-text-secondary">{t('country.hint')}</p>
      </div>
      {field('address', { required: true, minLength: 5 })}
      <div className="grid grid-cols-2 gap-3">
        {field('city', { required: true, minLength: 2 })}
        {field('district', { required: true, minLength: 2 })}
      </div>
      {field('postalCode')}
      {field('description')}

      <section className="space-y-2 rounded-[var(--radius-md)] border border-border-subtle p-4">
        <h2 className="text-sm font-medium">{t('pharmacyRegister.locationTitle')}</h2>
        <p className="text-sm text-text-secondary">{t('pharmacyRegister.locationHint')}</p>
        {coords ? (
          <p className="flex items-center gap-2 text-sm text-success" data-testid="pharmacy-location-set">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> {t('pharmacyRegister.locationSet')}
          </p>
        ) : (
          <Button type="button" variant="secondary" loading={locating} onClick={requestLocation}>
            <MapPin className="h-4 w-4" aria-hidden /> {t('pharmacyRegister.useLocation')}
          </Button>
        )}
        {geoError && <p className="text-sm text-danger" role="alert">{t('pharmacyRegister.locationDenied')}</p>}
      </section>

      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button type="submit" className="w-full" loading={saving}>
        {pharmacy ? t('pharmacyRegister.resubmit') : t('pharmacyRegister.submit')}
      </Button>
    </form>
  );
}
