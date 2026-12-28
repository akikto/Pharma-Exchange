/** Low-stock when available quantity is at or below this threshold (or 2× MOQ). */
export const LOW_STOCK_THRESHOLD = 20;

export function isLowStock(availableQty: number, moq: number): boolean {
  return availableQty <= Math.max(moq * 2, LOW_STOCK_THRESHOLD);
}

export function calculateSavings(price: number, bestPrice: number): number {
  if (bestPrice <= 0 || price <= bestPrice) return 0;
  return price - bestPrice;
}

export function formatSavingsPercent(price: number, bestPrice: number): number {
  if (bestPrice <= 0 || price <= bestPrice) return 0;
  return Math.round(((price - bestPrice) / price) * 100);
}

export function normalizePhoneToE164(phone: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  const national = digits.replace(/^0+/, '');
  const e164 = national.startsWith('91') && national.length > 10 ? national : `91${national}`;
  return `+${e164}`;
}

export function formatPhoneHref(phone?: string | null): string | null {
  if (!phone) return null;
  const e164 = normalizePhoneToE164(phone);
  if (!e164) return null;
  // An unknown national number is dialled as saved instead of guessing a country.
  const guessed = !phone.trim().startsWith('+') && !/^\+91[6-9]\d{9}$/.test(e164);
  return guessed ? `tel:${phone.replace(/\D/g, '')}` : `tel:${e164}`;
}

export function formatWhatsAppHref(phone?: string | null, message?: string): string | null {
  const tel = formatPhoneHref(phone);
  // WhatsApp needs the country code.
  if (!tel?.startsWith('tel:+')) return null;
  const digits = tel.replace('tel:+', '');
  const text = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${text}`;
}

export type CompareSort = 'price' | 'expiry' | 'distance';

export function sortCompareListings<T extends { finalPrice: string | number; expiryDate: string; distanceKm?: number | null }>(
  listings: T[],
  sortBy: CompareSort,
): T[] {
  return [...listings].sort((a, b) => {
    if (sortBy === 'expiry') {
      return new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime();
    }
    if (sortBy === 'distance') {
      return (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
    }
    return Number(a.finalPrice) - Number(b.finalPrice);
  });
}
