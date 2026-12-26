import cron from 'node-cron';
import { logger } from '../shared/utils/logger';
import { runNotificationRetentionCleanup } from '../modules/notification/notification.retention.service';
import { runStaleListingMaintenance } from '../modules/listing/listing.stale.service';
import { expireBuyRequests, expireListings, sendLowStockAlerts, sendShortExpiryAlerts } from './maintenance';

function schedule(expression: string, name: string, job: () => Promise<unknown>) {
  cron.schedule(expression, async () => {
    logger.info(`Running ${name} job`);
    try {
      logger.info(`Finished ${name} job`, { result: await job() });
    } catch (err) {
      logger.error(`${name} job failed`, { error: (err as Error).message });
    }
  });
}

/** For long-running servers. Vercel calls GET /api/v1/cron/daily instead. */
export function startBackgroundJobs() {
  schedule('0 * * * *', 'buy request expiry', expireBuyRequests);
  schedule('0 0 * * *', 'listing cleanup', expireListings);
  schedule('0 3 * * *', 'notification retention', runNotificationRetentionCleanup);
  schedule('0 7 * * *', 'stale listing maintenance', runStaleListingMaintenance);
  schedule('0 8 * * *', 'short expiry alert', sendShortExpiryAlerts);
  schedule('0 9 * * *', 'low stock alert', sendLowStockAlerts);

  logger.info('Background jobs scheduled');
}
