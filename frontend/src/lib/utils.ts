import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Without a known currency the plain number is shown. */
export function formatPrice(amount: number | string, currency?: string | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return num.toLocaleString('en', currency
    ? { style: 'currency', currency }
    : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** One total per currency, because amounts in different currencies cannot be added up. */
export function formatTotals(rows: { amount: number | string; currency?: string | null }[]): string {
  const totals = new Map<string | null, number>();
  for (const { amount, currency = null } of rows) {
    totals.set(currency, (totals.get(currency) ?? 0) + Number(amount));
  }
  if (totals.size === 0) return formatPrice(0);
  return [...totals].map(([currency, total]) => formatPrice(total, currency)).join(' + ');
}

const countryNames = new Intl.DisplayNames('en', { type: 'region' });

export function countryName(code: string): string {
  return countryNames.of(code) ?? code;
}

export function formatDate(date: string | Date): string {
  return new Date(date).toLocaleDateString('en-BD', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function getExpiryStatus(expiryDate: string): 'safe' | 'warning' | 'danger' {
  const months = (new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30);
  if (months < 1) return 'danger';
  if (months < 6) return 'warning';
  return 'safe';
}

export function getExpiryLabel(expiryDate: string): string {
  const months = Math.round((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24 * 30));
  if (months < 1) return 'Expires soon';
  return `${months} months`;
}
