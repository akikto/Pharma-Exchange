import { Request, Response, NextFunction } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import { createHash, randomUUID } from 'crypto';
import { UserRole } from '@prisma/client';
import { env } from '../../config/env';
import { verifyFirebaseToken } from '../../config/firebase';
import { AppError } from '../errors/AppError';
import prisma from '../../config/database';

export interface AuthUser {
  userId: string;
  role: UserRole;
  firebaseUid?: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

interface TokenPayload {
  userId: string;
  role: UserRole;
  /** Fingerprint of the password hash; a password change ends older sessions. */
  pwd?: string;
  /** Only refresh tokens carry a token id. */
  jti?: string;
}

export function passwordFingerprint(passwordHash: string | null | undefined): string {
  return createHash('sha256').update(passwordHash ?? '').digest('hex').slice(0, 16);
}

/** Resolve the user behind an access token, or null when the token is not usable. */
async function findUserByAccessToken(token: string) {
  let payload: TokenPayload;
  try {
    payload = verifyJwtToken(token);
  } catch {
    return null;
  }
  if (payload.jti) throw AppError.unauthorized('Invalid token');

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user || !user.isActive) throw AppError.unauthorized('Account inactive or not found');
  if (payload.pwd && payload.pwd !== passwordFingerprint(user.passwordHash)) {
    throw AppError.unauthorized('Session expired');
  }
  return user;
}

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] });
}

export function signRefreshToken(payload: TokenPayload): string {
  return jwt.sign({ ...payload, jti: randomUUID() }, env.JWT_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export function verifyJwtToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_SECRET) as TokenPayload;
}

export async function authenticate(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw AppError.unauthorized();
    }

    const token = header.slice(7);

    const jwtUser = await findUserByAccessToken(token);
    if (jwtUser) {
      req.user = { userId: jwtUser.id, role: jwtUser.role, firebaseUid: jwtUser.firebaseUid ?? undefined };
      next();
      return;
    }

    const decoded = await verifyFirebaseToken(token).catch(() => null);
    if (!decoded) throw AppError.unauthorized('Invalid token');

    // Accounts are linked only in POST /auth/firebase, which checks that the email is verified.
    const user = await prisma.user.findUnique({ where: { firebaseUid: decoded.uid } });
    if (!user || !user.isActive) throw AppError.unauthorized('Account not found');
    req.user = { userId: user.id, role: user.role, firebaseUid: decoded.uid };
    next();
  } catch (err) {
    next(err);
  }
}

/** Attach the user when a valid token is sent; anonymous requests continue. */
export async function optionalAuthenticate(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  if (!req.headers.authorization) {
    next();
    return;
  }
  await authenticate(req, res, () => next());
}

export function requireAdmin(req: AuthRequest, _res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== UserRole.ADMIN) {
    next(AppError.forbidden('Admin access required'));
    return;
  }
  next();
}

export function requirePharmacy(req: AuthRequest, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(AppError.unauthorized());
    return;
  }
  next();
}
