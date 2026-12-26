import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { sellerDeliveryDays } from '@/lib/order-utils';
import type { Order } from '@/types';

interface TrackingDialogProps {
  order: Order;
  open: boolean;
  onClose: () => void;
}

/** Shows what the seller has actually recorded: status changes and the stated delivery time. */
export function TrackingDialog({ order, open, onClose }: TrackingDialogProps) {
  const { t } = useTranslation();
  const history = [...(order.statusHistory ?? [])].reverse();
  const deliveryDays = sellerDeliveryDays(order);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('orders.trackOrder')}</DialogTitle>
          <DialogDescription>
            {order.orderNumber}
            {order.seller?.city ? ` · ${t('orders.shipsFrom', { city: order.seller.city })}` : ''}
          </DialogDescription>
        </DialogHeader>

        {history.length === 0 ? (
          <p className="text-sm text-text-secondary">{t('orders.noTrackingYet')}</p>
        ) : (
          <ol className="space-y-3" data-testid="tracking-history">
            {history.map((entry, index) => (
              <li key={`${entry.status}-${entry.createdAt}`} className="flex gap-3">
                <span
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${index === 0 ? 'bg-primary' : 'bg-border-strong'}`}
                  aria-hidden
                />
                <div>
                  <p className="text-sm font-medium">
                    {t(`orders.steps.${entry.status.toLowerCase()}`, { defaultValue: entry.status })}
                  </p>
                  <p className="text-xs text-text-secondary">{new Date(entry.createdAt).toLocaleString()}</p>
                  {entry.note && <p className="text-xs text-text-secondary">{entry.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}

        <p className="text-sm text-text-secondary">
          {deliveryDays === null
            ? t('orders.deliveryTimeUnknown')
            : t('orders.sellerDeliveryDays', { count: deliveryDays })}
        </p>
      </DialogContent>
    </Dialog>
  );
}
