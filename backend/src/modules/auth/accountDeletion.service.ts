import bcrypt from 'bcryptjs';
import {
  BuyRequestStatus, ListingStatus, MessageType, NotificationType, OrderStatus, PaymentStatus, Prisma,
  UserRole, VerificationStatus,
} from '@prisma/client';
import prisma from '../../config/database';
import { getFirebaseAuth } from '../../config/firebase';
import { AppError } from '../../shared/errors/AppError';
import { logger } from '../../shared/utils/logger';
import { getSocketIo } from '../../socket';
import { notificationService } from '../notification';
import { storageService } from '../upload/storage.service';

/** Folders that hold files uploaded by users themselves. */
const USER_UPLOAD_FOLDERS = ['documents/', 'images/', 'voice/', 'public/banners/'];

/** Goods or money are still owed on these orders, so neither side may disappear yet. */
const UNFINISHED_ORDER = {
  OR: [
    { status: { notIn: [OrderStatus.DELIVERED, OrderStatus.CANCELLED] } },
    { status: OrderStatus.CANCELLED, paymentStatus: PaymentStatus.PAID },
  ],
} satisfies Prisma.OrderWhereInput;

interface PendingRequest {
  id: string;
  requestNumber: string;
  buyerId: string;
  seller: { userId: string };
}

export class AccountDeletionService {
  /**
   * Removes everything personal at once. The user row stays without personal data,
   * because the other party's orders, payments and chats still point to it.
   */
  async deleteAccount(userId: string, password?: string) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { pharmacy: true } });
    if (user.role === UserRole.ADMIN) {
      throw AppError.forbidden('Admin accounts cannot be deleted here');
    }
    if (user.passwordHash && !(password && await bcrypt.compare(password, user.passwordHash))) {
      throw AppError.badRequest('The password is not correct', { code: 'WRONG_PASSWORD' });
    }

    const { pharmacy } = user;
    const ownOrders: Prisma.OrderWhereInput = {
      OR: [{ buyerId: userId }, ...(pharmacy ? [{ sellerId: pharmacy.id }] : [])],
    };

    const { requests, files } = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          firstName: 'Deleted', lastName: 'user', email: null, phone: null, firebaseUid: null, passwordHash: null,
          authProvider: null, notificationPrefs: {}, lastLoginAt: null, isActive: false, deletedAt: new Date(),
        },
      });

      const unfinished = await tx.order.count({ where: { AND: [ownOrders, UNFINISHED_ORDER] } });
      if (unfinished > 0) {
        throw new AppError(
          409,
          'Finish, cancel or refund your open orders before you delete your account',
          'OPEN_ORDERS',
          { openOrders: unfinished },
        );
      }

      const pending = {
        status: BuyRequestStatus.PENDING,
        OR: [{ buyerId: userId }, ...(pharmacy ? [{ sellerId: pharmacy.id }] : [])],
      } satisfies Prisma.BuyRequestWhereInput;
      const cancelled: PendingRequest[] = await tx.buyRequest.findMany({
        where: pending,
        select: { id: true, requestNumber: true, buyerId: true, seller: { select: { userId: true } } },
      });
      await tx.buyRequest.updateMany({ where: pending, data: { status: BuyRequestStatus.CANCELLED } });

      const attachments = await tx.message.findMany({
        where: { senderId: userId, mediaUrl: { not: null } },
        select: { mediaUrl: true },
      });
      await tx.message.updateMany({
        where: { senderId: userId, mediaUrl: { not: null } },
        data: { type: MessageType.TEXT, content: 'Attachment removed', mediaUrl: null },
      });

      const owned = { where: { userId } };
      await tx.refreshToken.deleteMany(owned);
      await tx.passwordResetToken.deleteMany(owned);
      await tx.fcmToken.deleteMany(owned);
      await tx.notification.deleteMany(owned);
      await tx.cartItem.deleteMany(owned);
      await tx.watchlistItem.deleteMany(owned);
      await tx.priceAlert.deleteMany(owned);

      const pharmacyFiles = pharmacy ? await this.closePharmacy(tx, pharmacy, ownOrders) : [];
      return { requests: cancelled, files: [...attachments.map((row) => row.mediaUrl), ...pharmacyFiles] };
    }, { timeout: 20_000 });

    getSocketIo()?.in(`user:${userId}`).disconnectSockets(true);
    await this.notifyCounterparties(userId, requests);
    await Promise.all([
      this.deleteFirebaseUser(user.firebaseUid),
      ...files.map((url) => this.deleteUnsharedFile(url)),
    ]);
    return { message: 'Account deleted' };
  }

  /** Returns the links of the files that belonged to the pharmacy. */
  private async closePharmacy(
    tx: Prisma.TransactionClient,
    pharmacy: { id: string; licenseNumber: string; logoUrl: string | null },
    ownOrders: Prisma.OrderWhereInput,
  ): Promise<(string | null)[]> {
    const byPharmacy = { where: { pharmacyId: pharmacy.id } };
    const byAdvertiser = { where: { advertiserPharmacyId: pharmacy.id } };
    const documents = await tx.pharmacyDocument.findMany({ ...byPharmacy, select: { fileUrl: true } });
    const banners = await tx.homeBanner.findMany({ ...byAdvertiser, select: { mediaUrl: true } });

    await tx.pharmacyDocument.deleteMany(byPharmacy);
    await tx.homeBanner.deleteMany(byAdvertiser);
    await tx.bulkRequest.deleteMany(byPharmacy);
    await tx.listing.deleteMany({
      where: { pharmacyId: pharmacy.id, orderItems: { none: {} }, buyRequestItems: { none: {} } },
    });
    await tx.listing.updateMany({ ...byPharmacy, data: { status: ListingStatus.PAUSED } });

    // Medicine must stay traceable to the licensed shop that traded it.
    const traded = await tx.order.count({ where: ownOrders }) > 0;
    await tx.pharmacy.update({
      where: { id: pharmacy.id },
      data: {
        ...(traded ? {} : { name: 'Closed pharmacy' }),
        // The suffix frees the license for a later registration.
        licenseNumber: `${traded ? pharmacy.licenseNumber : 'closed'} #${pharmacy.id}`,
        address: '', city: '', district: '', postalCode: null, latitude: null, longitude: null,
        description: null, logoUrl: null, businessHours: Prisma.DbNull,
        isActive: false, verificationStatus: VerificationStatus.REJECTED, rejectionReason: 'Account deleted by its owner',
      },
    });
    return [pharmacy.logoUrl, ...documents.map((row) => row.fileUrl), ...banners.map((row) => row.mediaUrl)];
  }

  private async notifyCounterparties(userId: string, requests: PendingRequest[]) {
    const results = await Promise.allSettled(requests.map((request) => {
      const isBuyer = request.buyerId === userId;
      return notificationService.create({
        userId: isBuyer ? request.seller.userId : request.buyerId,
        type: NotificationType.BUY_REQUEST,
        title: 'Buy Request Cancelled',
        body: `Request ${request.requestNumber} was cancelled because the ${isBuyer ? 'buyer' : 'seller'} closed their account`,
        data: { buyRequestId: request.id, role: isBuyer ? 'seller' : 'buyer' },
      });
    }));
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed > 0) logger.warn(`Account deletion: ${failed} buy request notification(s) failed`);
  }

  private async deleteFirebaseUser(firebaseUid: string | null) {
    const auth = firebaseUid ? getFirebaseAuth() : null;
    if (!firebaseUid || !auth) return;
    try {
      await auth.deleteUser(firebaseUid);
    } catch (err) {
      if ((err as { code?: string }).code === 'auth/user-not-found') return;
      logger.error(`Account deletion: the Firebase user ${firebaseUid} must be deleted by hand`, { error: (err as Error).message });
    }
  }

  /** Links are supplied by clients, so a file that someone else's record also uses is kept. */
  private async deleteUnsharedFile(url: string | null) {
    const key = url ? storageService.extractStorageKey(url) : null;
    if (!key || !USER_UPLOAD_FOLDERS.some((folder) => key.startsWith(folder))) return;
    const fileName = { contains: key.slice(key.lastIndexOf('/') + 1) };
    const references = await Promise.all([
      prisma.message.count({ where: { mediaUrl: fileName } }),
      prisma.pharmacyDocument.count({ where: { fileUrl: fileName } }),
      prisma.homeBanner.count({ where: { mediaUrl: fileName } }),
      prisma.pharmacy.count({ where: { logoUrl: fileName } }),
    ]);
    if (references.every((count) => count === 0)) await storageService.deleteByStorageKey(key);
  }
}

export const accountDeletionService = new AccountDeletionService();
