import { randomInt } from 'crypto';
import { z } from 'zod';
import { env } from '../../config/env';

export function paramId(value: string | string[]): string {
  return Array.isArray(value) ? value[0] : value;
}

export function parsePagination(query: Record<string, unknown>) {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(query.limit ?? '20'), 10) || 20));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

export function paginationMeta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

/** Letters and digits that are not mistaken for each other when read aloud. */
const NUMBER_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** About 10^12 values a year, so numbers do not collide as volume grows. */
function documentNumber(prefix: string): string {
  const code = Array.from({ length: 8 }, () => NUMBER_ALPHABET[randomInt(NUMBER_ALPHABET.length)]).join('');
  return `${prefix}-${new Date().getFullYear()}-${code}`;
}

export const generateRequestNumber = (): string => documentNumber('BR');
export const generateOrderNumber = (): string => documentNumber('ORD');
export const generateBulkRequestNumber = (): string => documentNumber('BLK');

/** Read an optional enum filter from the query string; unknown values are a 400. */
export function parseEnumQuery<T extends Record<string, string>>(values: T, value: unknown): T[keyof T] | undefined {
  if (value === undefined || value === '') return undefined;
  return z.nativeEnum(values).parse(value) as T[keyof T];
}

export function computeFinalPrice(sellingPrice: number, discountPercent: number): number {
  return Math.round(sellingPrice * (1 - discountPercent / 100) * 100) / 100;
}

/** Money in the marketplace currency, for text that the server writes. */
export function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: env.RAZORPAY_CURRENCY }).format(amount);
}
