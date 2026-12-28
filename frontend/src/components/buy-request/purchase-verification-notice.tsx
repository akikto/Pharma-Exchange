import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

/** Explains why a user without a verified pharmacy cannot order, and where to fix that. */
export function PurchaseVerificationNotice({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <section
      className="flex gap-3 rounded-[var(--radius-md)] border border-warning/40 bg-warning/5 p-3"
      data-testid="purchase-verification-notice"
    >
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{t('cart.verificationTitle')}</h3>
        <p className="text-sm text-text-secondary">{t('cart.verificationBody')}</p>
        <Link
          to="/pharmacy/register"
          className="inline-block py-1 text-sm font-medium text-primary underline"
          onClick={onNavigate}
        >
          {t('cart.verificationAction')}
        </Link>
      </div>
    </section>
  );
}
