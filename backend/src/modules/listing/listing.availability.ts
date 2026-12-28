import { ListingStatus, Prisma, VerificationStatus } from '@prisma/client';
import { AppError } from '../../shared/errors/AppError';

/**
 * A listing buyers may see and order: active, in stock, not expired, from a pharmacy allowed to sell.
 * Pass the viewer's country to leave out sellers they cannot trade with.
 */
export function purchasableListingWhere({ now = new Date(), country }: { now?: Date; country?: string | null } = {}) {
  return {
    status: ListingStatus.ACTIVE,
    availableQty: { gt: 0 },
    expiryDate: { gt: now },
    pharmacy: { verificationStatus: VerificationStatus.APPROVED, isActive: true, ...(country ? { country } : {}) },
  } satisfies Prisma.ListingWhereInput;
}

export function assertSellableDates(listing: { mfgDate: Date; expiryDate: Date }, now = new Date()): void {
  if (listing.expiryDate <= now) {
    throw AppError.badRequest('This medicine is past its expiry date and cannot be listed for sale');
  }
  if (listing.mfgDate >= listing.expiryDate) {
    throw AppError.badRequest('Manufacturing date must be before the expiry date');
  }
}
