import { timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import { runDailyMaintenance } from '../../jobs/maintenance';
import { AppError } from '../../shared/errors/AppError';

/** Vercel sends `Authorization: Bearer $CRON_SECRET` with every scheduled call. */
function requireCronSecret(req: Request, _res: Response, next: NextFunction): void {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    next(AppError.serviceUnavailable('Scheduled jobs are not configured'));
    return;
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(req.headers.authorization ?? '');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    next(AppError.unauthorized());
    return;
  }
  next();
}

const router = Router();

router.get('/daily', requireCronSecret, async (_req, res, next) => {
  try {
    const summary = await runDailyMaintenance();
    res.status(summary.failed.length > 0 ? 500 : 200).json(summary);
  } catch (err) {
    next(err);
  }
});

export default router;
