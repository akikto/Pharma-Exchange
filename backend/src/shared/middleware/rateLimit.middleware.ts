import rateLimit, { type Options } from 'express-rate-limit';
import { env } from '../../config/env';

const isTestEnv = env.NODE_ENV === 'test';
const isAuthPath = (path: string) => /\/auth(\/|$)/.test(path);

const rateLimitMessage = (message: string) => ({
  error: message,
  errorEn: message,
  code: 'RATE_LIMIT_EXCEEDED',
});

const baseOptions = {
  standardHeaders: true,
  legacyHeaders: false,
} satisfies Partial<Options>;

export const globalRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.NODE_ENV === 'production' ? 500 : env.RATE_LIMIT_MAX,
  skip: (req) => isTestEnv || isAuthPath(req.path) || isAuthPath(req.originalUrl),
  message: rateLimitMessage('Too many requests. Please try again in a few minutes.'),
});

export const authRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'production' ? 60 : env.RATE_LIMIT_MAX,
  skip: () => isTestEnv,
  keyGenerator: (req) => {
    const body = req.body as { email?: string; phone?: string } | undefined;
    const identity = body?.email || body?.phone;
    // Letter case must not hand an attacker a fresh allowance for the same account.
    return typeof identity === 'string' && identity
      ? `auth:${identity.trim().toLowerCase()}`
      : `auth-ip:${req.ip}`;
  },
  message: rateLimitMessage('Too many sign-in attempts. Please try again in 15 minutes.'),
});

/** Caps password guessing spread over many accounts from one address. */
export const authIpRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'production' ? 300 : env.RATE_LIMIT_MAX,
  skip: () => isTestEnv,
  message: rateLimitMessage('Too many sign-in attempts. Please try again in 15 minutes.'),
});
