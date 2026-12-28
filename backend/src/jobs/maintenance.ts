import { ListingStatus, NotificationType } from '@prisma/client';
import prisma from '../config/database';
import { logger } from '../shared/utils/logger';
import { notificationService } from '../modules/notification';
import { isListingLowStock } from '../modules/listing/listing.service';
import { runNotificationRetentionCleanup } from '../modules/notification/notification.retention.service';
import { runStaleListingMaintenance } from '../modules/listing/listing.stale.service';

export async function sendShortExpiryAlerts(): Promise<number> {
  const sixMonthsFromNow = new Date();
  sixMonthsFromNow.setMonth(sixMonthsFromNow.getMonth() + 6);

  const expiringListings = await prisma.listing.findMany({
    where: {
      status: ListingStatus.ACTIVE,
      expiryDate: { lte: sixMonthsFromNow, gt: new Date() },
    },
    select: { pharmacyId: true, pharmacy: { select: { userId: true } } },
  });

  const alerts = new Map<string, { userId: string; count: number }>();
  for (const { pharmacyId, pharmacy } of expiringListings) {
    alerts.set(pharmacyId, { userId: pharmacy.userId, count: (alerts.get(pharmacyId)?.count ?? 0) + 1 });
  }

  for (const [pharmacyId, { userId, count }] of alerts) {
    await notificationService.create({
      userId,
      type: NotificationType.SYSTEM,
      title: 'Short Expiry Alert',
      body: `${count} listing(s) expiring within 6 months. Consider discounting.`,
      data: { pharmacyId, count },
    });
  }
  return alerts.size;
}

export async function expireBuyRequests(): Promise<number> {
  const result = await prisma.buyRequest.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });
  return result.count;
}

export async function sendLowStockAlerts(): Promise<number> {
  const activeListings = await prisma.listing.findMany({
    where: { status: ListingStatus.ACTIVE },
    select: {
      pharmacyId: true,
      availableQty: true,
      moq: true,
      lowStockThreshold: true,
      status: true,
      pharmacy: { select: { userId: true } },
    },
  });

  const alerts = new Map<string, { userId: string; count: number }>();
  for (const listing of activeListings) {
    if (!isListingLowStock(listing)) continue;
    const count = (alerts.get(listing.pharmacyId)?.count ?? 0) + 1;
    alerts.set(listing.pharmacyId, { userId: listing.pharmacy.userId, count });
  }

  for (const { userId, count } of alerts.values()) {
    await notificationService.create({
      userId,
      type: NotificationType.SYSTEM,
      title: 'Low Stock Alert',
      body: `${count} listing(s) are below your low-stock threshold. Consider restocking.`,
      data: { count },
    });
  }
  return alerts.size;
}

export async function expireListings(): Promise<number> {
  const result = await prisma.listing.updateMany({
    where: { status: ListingStatus.ACTIVE, expiryDate: { lt: new Date() } },
    data: { status: ListingStatus.EXPIRED },
  });
  return result.count;
}

export interface MaintenanceSummary {
  completed: Record<string, unknown>;
  failed: string[];
}

/**
 * Everything the marketplace needs once a day, in order of importance: rules
 * first, reminders after. One failing job does not stop the others.
 */
export async function runDailyMaintenance(): Promise<MaintenanceSummary> {
  const jobs: [string, () => Promise<unknown>][] = [
    ['expireListings', expireListings],
    ['expireBuyRequests', expireBuyRequests],
    ['staleListings', runStaleListingMaintenance],
    ['notificationRetention', runNotificationRetentionCleanup],
    ['shortExpiryAlerts', sendShortExpiryAlerts],
    ['lowStockAlerts', sendLowStockAlerts],
  ];

  const summary: MaintenanceSummary = { completed: {}, failed: [] };
  for (const [name, job] of jobs) {
    try {
      summary.completed[name] = await job();
    } catch (err) {
      logger.error('Maintenance job failed', { job: name, error: (err as Error).message });
      summary.failed.push(name);
    }
  }
  return summary;
}
