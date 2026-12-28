import { PriceTrend } from '@prisma/client';
import prisma from '../../config/database';
import { AppError } from '../../shared/errors/AppError';
import { purchasableListingWhere } from '../listing/listing.availability';
import { getRecentAveragePrices } from '../medicine/medicine.price-history';

/** Difference from recent sale prices that counts as a real move, not noise. */
const TREND_THRESHOLD = 0.02;

/** Compare the best current offer with the average price actually paid recently. */
export function computePriceTrend(bestPrice: number | null, recentAverage: number | null): PriceTrend {
  if (bestPrice == null || !recentAverage) return PriceTrend.STABLE;
  const change = (bestPrice - recentAverage) / recentAverage;
  if (change > TREND_THRESHOLD) return PriceTrend.UP;
  if (change < -TREND_THRESHOLD) return PriceTrend.DOWN;
  return PriceTrend.STABLE;
}

async function getBestOffer(medicineId: string, country: string | null) {
  const listings = await prisma.listing.findMany({
    where: {
      medicineId,
      ...purchasableListingWhere({ country }),
    },
    orderBy: { finalPrice: 'asc' },
    take: 1,
    include: {
      pharmacy: { select: { id: true, name: true, city: true, currency: true } },
    },
  });
  if (!listings.length) return null;
  const best = listings[0];
  const sellerCount = await prisma.listing.count({
    where: {
      medicineId,
      ...purchasableListingWhere({ country }),
    },
  });
  return {
    bestPrice: Number(best.finalPrice),
    bestListingId: best.id,
    sellerCount,
    bestPharmacy: best.pharmacy,
  };
}

export class WatchlistService {
  async list(userId: string) {
    const items = await prisma.watchlistItem.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        medicine: {
          select: {
            id: true, name: true, company: true, genericName: true,
            dosageForm: true, packSize: true, category: true, imageUrl: true,
          },
        },
      },
    });

    const viewer = await prisma.pharmacy.findUnique({ where: { userId }, select: { country: true, currency: true } });
    const recentAverages = await getRecentAveragePrices(items.map((item) => item.medicineId), viewer?.currency ?? null);
    const enriched = await Promise.all(items.map(async (item) => {
      const offer = await getBestOffer(item.medicineId, viewer?.country ?? null);
      const bestPrice = offer?.bestPrice ?? null;
      return {
        ...item,
        bestPrice,
        sellerCount: offer?.sellerCount ?? 0,
        bestListingId: offer?.bestListingId ?? null,
        bestPharmacy: offer?.bestPharmacy ?? null,
        priceTrend: computePriceTrend(bestPrice, recentAverages.get(item.medicineId) ?? null),
      };
    }));

    return enriched;
  }

  async getIds(userId: string) {
    const items = await prisma.watchlistItem.findMany({
      where: { userId },
      select: { medicineId: true },
    });
    return items.map((i) => i.medicineId);
  }

  async add(userId: string, medicineId: string) {
    const medicine = await prisma.medicine.findUnique({ where: { id: medicineId } });
    if (!medicine) throw AppError.notFound('Medicine not found');

    return prisma.watchlistItem.upsert({
      where: { userId_medicineId: { userId, medicineId } },
      create: { userId, medicineId },
      update: {},
      include: { medicine: true },
    });
  }

  async remove(userId: string, medicineId: string) {
    await prisma.watchlistItem.deleteMany({ where: { userId, medicineId } });
    return { message: 'Removed from watchlist' };
  }
}

export const watchlistService = new WatchlistService();
