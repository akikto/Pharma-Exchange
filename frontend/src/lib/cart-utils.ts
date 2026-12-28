import { formatTotals } from '@/lib/utils';
import type { CartItem } from '@/types';

export function cartItemLineTotal(item: CartItem): number {
  return Number(item.listing.finalPrice) * item.quantity;
}

export function cartGroupSubtotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + cartItemLineTotal(item), 0);
}

export function formatCartTotal(grouped: Record<string, CartItem[]>): string {
  return formatTotals(Object.values(grouped).flat().map((item) => ({
    amount: cartItemLineTotal(item),
    currency: item.listing.pharmacy?.currency,
  })));
}

export function cartItemCount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}
