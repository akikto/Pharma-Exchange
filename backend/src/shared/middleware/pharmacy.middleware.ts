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

export async function getPharmacyForUser(userId: string) {
  const pharmacy = await prisma.pharmacy.findUnique({ where: { userId } });
  if (!pharmacy) throw AppError.forbidden('Pharmacy registration required');
  return pharmacy;
}
