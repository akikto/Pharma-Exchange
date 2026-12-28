import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TrendingUp } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { apiClient } from '@/lib/api';
import { formatDate, formatPrice } from '@/lib/utils';

interface PriceTrendDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medicineId: string;
  medicineName: string;
  currentPrice: number;
  currency?: string | null;
}

interface PriceHistory {
  data: { date: string; averagePrice: number; quantity: number }[];
  days: number;
}

/** Two days of sales are the least that can show a direction. */
const MIN_POINTS = 2;

export function PriceTrendDialog({ open, onOpenChange, medicineId, medicineName, currentPrice, currency }: PriceTrendDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" />
            {t('offer.priceTrend')}
          </DialogTitle>
          <DialogDescription>{medicineName}</DialogDescription>
        </DialogHeader>

        {open && <PriceHistoryChart medicineId={medicineId} currency={currency} />}

        <p className="text-sm">
          {t('offer.thisOffer')}: <span className="font-medium text-primary">{formatPrice(currentPrice, currency)}</span>
        </p>
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so cards do not load history nobody asked for. */
function PriceHistoryChart({ medicineId, currency }: { medicineId: string; currency?: string | null }) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['price-history', medicineId, currency],
    queryFn: () => apiClient.get<PriceHistory>(`/medicines/${medicineId}/price-history${currency ? `?currency=${currency}` : ''}`),
  });
  const points = data?.data ?? [];

  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (isError) return <p className="text-sm text-danger">{t('offer.priceTrendError')}</p>;
  if (points.length < MIN_POINTS) {
    return (
      <p className="py-6 text-center text-sm text-text-secondary" data-testid="price-trend-empty">
        {t('offer.priceTrendEmpty')}
      </p>
    );
  }

  const highest = Math.max(...points.map((p) => p.averagePrice));
  return (
    <div className="space-y-3" data-testid="price-trend-chart">
      <div className="flex h-32 items-end gap-1 px-1">
        {points.map((point) => (
          <div
            key={point.date}
            className="min-h-[4px] max-w-10 flex-1 rounded-t-sm bg-primary/80"
            style={{ height: `${(point.averagePrice / highest) * 100}%` }}
            title={`${formatDate(point.date)}: ${formatPrice(point.averagePrice, currency)}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs text-text-secondary">
        <span>{formatDate(points[0]!.date)} · {formatPrice(points[0]!.averagePrice, currency)}</span>
        <span>{formatDate(points[points.length - 1]!.date)} · {formatPrice(points[points.length - 1]!.averagePrice, currency)}</span>
      </div>
      <p className="text-xs text-text-secondary">{t('offer.priceTrendSource', { days: data?.days ?? 30 })}</p>
    </div>
  );
}
