import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/api-errors';
import { isAdminUser } from '@/lib/auth-utils';
import { useAuthStore } from '@/stores/auth-store';

const CONFIRM_WORD = 'DELETE';

/** Public, because app stores need a link that explains deletion without signing in. */
export function DeleteAccountPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 px-4 pb-24 pt-6" data-testid="delete-account-page">
      <Button variant="ghost" size="sm" className="gap-2" onClick={() => navigate(user ? '/settings' : '/login')}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> {t('deleteAccount.back')}
      </Button>
      <h1 className="text-2xl font-bold">{t('deleteAccount.title')}</h1>

      <section className="space-y-2">
        <h2 className="font-semibold">{t('deleteAccount.erasedTitle')}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
          <li>{t('deleteAccount.erasedProfile')}</li>
          <li>{t('deleteAccount.erasedFiles')}</li>
          <li>{t('deleteAccount.erasedLists')}</li>
          <li>{t('deleteAccount.erasedRequests')}</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">{t('deleteAccount.keptTitle')}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
          <li>{t('deleteAccount.keptOrders')}</li>
          <li>{t('deleteAccount.keptMessages')}</li>
        </ul>
      </section>

      {!user && (
        <section className="space-y-3 rounded-[var(--radius-md)] border border-border-subtle p-4">
          <p className="text-sm">{t('deleteAccount.signInHint')}</p>
          <Button asChild><Link to="/login">{t('deleteAccount.signIn')}</Link></Button>
        </section>
      )}
      {user && (isAdminUser(user)
        ? <p className="text-sm text-text-secondary">{t('deleteAccount.adminHint')}</p>
        : <DeleteAccountForm />)}
    </main>
  );
}

function DeleteAccountForm() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const hasPassword = useAuthStore((s) => s.user?.hasPassword);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const deleteAccount = useAuthStore((s) => s.deleteAccount);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Profiles stored on the device by an older version do not say whether a password exists.
  useEffect(() => {
    if (hasPassword === undefined) fetchProfile().catch((err) => setError(getErrorMessage(err)));
  }, [hasPassword, fetchProfile]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setError('');
    try {
      await deleteAccount(hasPassword ? password : undefined);
      toast({ description: t('deleteAccount.done') });
      navigate('/login', { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
      setDeleting(false);
    }
  };

  return (
    <form className="space-y-4 rounded-[var(--radius-md)] border border-danger/40 p-4" onSubmit={submit}>
      <p className="text-sm font-medium text-danger">{t('deleteAccount.warning')}</p>
      {hasPassword && (
        <div>
          <Label htmlFor="delete-password">{t('deleteAccount.password')}</Label>
          <Input
            id="delete-password" className="mt-1" type="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      )}
      <div>
        <Label htmlFor="delete-confirm">{t('deleteAccount.confirm', { word: CONFIRM_WORD })}</Label>
        <Input
          id="delete-confirm" className="mt-1" autoComplete="off" autoCapitalize="characters"
          value={confirm} onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button
        type="submit" variant="destructive" className="w-full" loading={deleting}
        disabled={hasPassword === undefined || confirm.trim().toUpperCase() !== CONFIRM_WORD}
        data-testid="delete-account-submit"
      >
        {t('deleteAccount.submit')}
      </Button>
    </form>
  );
}
