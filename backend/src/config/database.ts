import { PrismaClient } from '@prisma/client';
import { env } from './env';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient(): PrismaClient {
  return new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    // The seller's cost price is confidential, so it is left out of every query by
    // default. Owner-facing queries opt back in with `omit: { purchasePrice: false }`.
    omit: { listing: { purchasePrice: true } },
    // Typed as the plain client: the omit-aware type cannot be passed to
    // Prisma.TransactionClient helpers. Nothing on the server reads the field.
  }) as unknown as PrismaClient;
}

export const prisma: PrismaClient = globalForPrisma.prisma ?? createClient();

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
