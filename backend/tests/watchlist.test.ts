import { describe, it, expect } from 'vitest';
import { PriceTrend } from '@prisma/client';
import { computePriceTrend } from '../src/modules/watchlist/watchlist.service';

describe('computePriceTrend', () => {
  it('is STABLE without an offer or without recent sales', () => {
    expect(computePriceTrend(null, 100)).toBe(PriceTrend.STABLE);
    expect(computePriceTrend(100, null)).toBe(PriceTrend.STABLE);
  });

  it('compares the best offer with the recent average', () => {
    expect(computePriceTrend(110, 100)).toBe(PriceTrend.UP);
    expect(computePriceTrend(90, 100)).toBe(PriceTrend.DOWN);
    expect(computePriceTrend(101, 100)).toBe(PriceTrend.STABLE);
  });
});
