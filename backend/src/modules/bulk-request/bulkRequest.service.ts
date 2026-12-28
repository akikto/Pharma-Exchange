import { BulkExpiryPreset, BulkRequest, NotificationType } from '@prisma/client';
import prisma from '../../config/database';
import { AppError } from '../../shared/errors/AppError';
import { formatMoney, generateBulkRequestNumber, parsePagination } from '../../shared/utils/helpers';
import { getPharmacyForUser } from '../../shared/middleware/pharmacy.middleware';
import { purchasableListingWhere } from '../listing/listing.availability';
import { notificationService } from '../notification';

/** Keeps one request from flooding the marketplace or outliving a serverless call. */
const MAX_NOTIFIED_SELLERS = 50;

export function resolveExpiryDate(preset: BulkExpiryPreset, customExpiryDays?: number | null): Date {
  const date = new Date();
  switch (preset) {
    case BulkExpiryPreset.THREE_MONTHS:
      date.setMonth(date.getMonth() + 3);
      return date;
    case BulkExpiryPreset.SIX_MONTHS:
      date.setMonth(date.getMonth() + 6);
      return date;
    case BulkExpiryPreset.TWELVE_MONTHS:
      date.setMonth(date.getMonth() + 12);
      return date;
    case BulkExpiryPreset.SHORT_EXPIRY_OK:
      date.setMonth(date.getMonth() + 1);
      return date;
    case BulkExpiryPreset.CUSTOM:
      if (!customExpiryDays || customExpiryDays < 1) {
        throw AppError.badRequest('customExpiryDays is required for CUSTOM expiry preset');
      }
      date.setDate(date.getDate() + customExpiryDays);
      return date;
    default:
      throw AppError.badRequest('Invalid expiry preset');
  }
}

export class BulkRequestService {
  async list(userId: string, query: Record<string, unknown>) {
    const pharmacy = await getPharmacyForUser(userId);
    const { page, limit, skip } = parsePagination(query);

    const [data, total] = await Promise.all([
      prisma.bulkRequest.findMany({
        where: { pharmacyId: pharmacy.id },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          medicine: true,
          listing: { select: { id: true, status: true, finalPrice: true, availableQty: true } },
        },
      }),
      prisma.bulkRequest.count({ where: { pharmacyId: pharmacy.id } }),
    ]);

    return { data, total, page, limit };
  }

  async getById(userId: string, id: string) {
    const pharmacy = await getPharmacyForUser(userId);
    const request = await prisma.bulkRequest.findFirst({
      where: { id, pharmacyId: pharmacy.id },
      include: { medicine: true, listing: true },
    });
    if (!request) throw AppError.notFound('Bulk request not found');
    return request;
  }

  async create(userId: string, data: Record<string, unknown>) {
    const pharmacy = await getPharmacyForUser(userId);
    if (!pharmacy.country) {
      throw AppError.badRequest('Set the country of your pharmacy first', { code: 'COUNTRY_REQUIRED' });
    }
    const medicine = await prisma.medicine.findUnique({ where: { id: data.medicineId as string } });
    if (!medicine) throw AppError.notFound('Medicine not found');

    const quantity = Number(data.quantity);
    const targetPrice = Number(data.targetPrice);
    const expiryPreset = data.expiryPreset as BulkExpiryPreset;
    const customExpiryDays = data.customExpiryDays != null ? Number(data.customExpiryDays) : undefined;
    if (expiryPreset === BulkExpiryPreset.CUSTOM && (!customExpiryDays || customExpiryDays < 1)) {
      throw AppError.badRequest('customExpiryDays is required for CUSTOM expiry preset');
    }

    const bulkRequest = await prisma.bulkRequest.create({
      data: {
        requestNumber: generateBulkRequestNumber(),
        pharmacyId: pharmacy.id,
        medicineId: medicine.id,
        quantity,
        targetPrice,
        urgency: data.urgency as never,
        deliveryAddress: data.deliveryAddress as string,
        phone: data.phone as string,
        requiresColdChain: Boolean(data.requiresColdChain),
        requiresVatInvoice: Boolean(data.requiresVatInvoice),
        requiresFactorySealed: Boolean(data.requiresFactorySealed),
        expiryPreset,
        customExpiryDays,
        note: data.note as string | undefined,
      },
      include: { medicine: true },
    });

    return { ...bulkRequest, notifiedSellers: await this.notifyMatchingSellers(pharmacy, bulkRequest) };
  }

  /**
   * A bulk request is demand, not stock, so it never becomes a sale listing.
   * Sellers who can already supply enough of the medicine hear about it instead.
   */
  private async notifyMatchingSellers(
    requester: { id: string; name: string; city: string; country: string | null; currency: string | null },
    request: BulkRequest & { medicine: { name: string } },
  ): Promise<number> {
    const listings = await prisma.listing.findMany({
      where: {
        ...purchasableListingWhere({ country: requester.country }),
        medicineId: request.medicineId,
        pharmacyId: { not: requester.id },
        expiryDate: { gte: resolveExpiryDate(request.expiryPreset, request.customExpiryDays) },
      },
      distinct: ['pharmacyId'],
      select: { pharmacy: { select: { userId: true } } },
      take: MAX_NOTIFIED_SELLERS,
    });

    const results = await Promise.allSettled(listings.map(({ pharmacy }) =>
      notificationService.create({
        userId: pharmacy.userId,
        type: NotificationType.BUY_REQUEST,
        title: 'Bulk request for a medicine you sell',
        body: `${requester.name}, ${requester.city} needs ${request.quantity} × ${request.medicine.name}`
          + ` at about ${formatMoney(Number(request.targetPrice), requester.currency)} each. Call ${request.phone}.`,
        data: { bulkRequestId: request.id, medicineId: request.medicineId, role: 'seller' },
      })));
    return results.filter((result) => result.status === 'fulfilled').length;
  }
}

export const bulkRequestService = new BulkRequestService();
