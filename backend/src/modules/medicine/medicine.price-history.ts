import prisma from '../../config/database';

export const PRICE_HISTORY_DAYS = 30;

export interface PriceHistoryPoint {
  date: string;
  averagePrice: number;
  quantity: number;
}

const historyStart = () => new Date(Date.now() - PRICE_HISTORY_DAYS * 24 * 60 * 60 * 1000);

/** Daily average unit price of real, non-cancelled orders in one currency, weighted by quantity. */
export async function getPriceHistory(medicineId: string, currency: string | null): Promise<PriceHistoryPoint[]> {
  return prisma.$queryRaw<PriceHistoryPoint[]>`
    SELECT TO_CHAR(o."createdAt", 'YYYY-MM-DD') AS date,
           ROUND(SUM(i."unitPrice" * i."quantity") / SUM(i."quantity"), 2)::float8 AS "averagePrice",
           SUM(i."quantity")::int AS quantity
    FROM "OrderItem" i
    JOIN "Order" o ON o."id" = i."orderId"
    JOIN "Listing" l ON l."id" = i."listingId"
    WHERE l."medicineId" = ${medicineId}
      AND o."status" <> 'CANCELLED'
      AND o."currency" IS NOT DISTINCT FROM ${currency}::text
      AND o."createdAt" >= ${historyStart()}
    GROUP BY 1
    ORDER BY 1
  `;
}

export async function getRecentAveragePrices(medicineIds: string[], currency: string | null): Promise<Map<string, number>> {
  if (medicineIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ medicineId: string; average: number }[]>`
    SELECT l."medicineId" AS "medicineId",
           (SUM(i."unitPrice" * i."quantity") / SUM(i."quantity"))::float8 AS average
    FROM "OrderItem" i
    JOIN "Order" o ON o."id" = i."orderId"
    JOIN "Listing" l ON l."id" = i."listingId"
    WHERE l."medicineId" = ANY(${medicineIds})
      AND o."status" <> 'CANCELLED'
      AND o."currency" IS NOT DISTINCT FROM ${currency}::text
      AND o."createdAt" >= ${historyStart()}
    GROUP BY l."medicineId"
  `;
  return new Map(rows.map((row) => [row.medicineId, row.average]));
}
