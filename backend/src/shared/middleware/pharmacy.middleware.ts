import { NextFunction, Response } from 'express';
import { AuthRequest } from './auth.middleware';
import prisma from '../../config/database';
import { AppError } from '../errors/AppError';
import { VerificationStatus } from '@prisma/client';

export async function requireVerifiedPharmacy(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    assertCanTrade(await getPharmacyForUser(req.user!.userId));
    next();
  } catch (err) {
    next(err);
  }
}

/** Only approved pharmacies that an admin has not suspended may buy or sell. */
export function assertCanTrade(pharmacy: { verificationStatus: VerificationStatus; isActive: boolean }): void {
  if (pharmacy.verificationStatus !== VerificationStatus.APPROVED) {
    throw AppError.forbidden('Pharmacy verification required');
  }
  if (!pharmacy.isActive) throw AppError.forbidden('Pharmacy account is suspended');
}

type PharmacyCountry = { country: string | null };

/** Medicine must not cross a border, so an unknown country cannot trade either. */
export function assertSameCountry(buyer: PharmacyCountry, seller: PharmacyCountry, viewer: 'buyer' | 'seller'): void {
  const [own, other] = viewer === 'buyer' ? [buyer, seller] : [seller, buyer];
  if (!own.country) {
    throw AppError.badRequest('Set the country of your pharmacy first', { code: 'COUNTRY_REQUIRED' });
  }
  if (!other.country) {
    throw AppError.badRequest(`The ${viewer === 'buyer' ? 'seller' : 'buyer'} has not set a country yet`, { code: 'COUNTRY_REQUIRED' });
  }
  if (own.country !== other.country) {
    throw AppError.badRequest('You can only trade with pharmacies in your own country', { code: 'DIFFERENT_COUNTRY' });
  }
}

export async function getPharmacyForUser(userId: string) {
  const pharmacy = await prisma.pharmacy.findUnique({ where: { userId } });
  if (!pharmacy) throw AppError.forbidden('Pharmacy registration required');
  return pharmacy;
}
