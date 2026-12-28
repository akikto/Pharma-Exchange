import { Response, NextFunction } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { ReportStatus, PaymentAttemptStatus, VerificationStatus } from '@prisma/client';
import { AuthRequest } from '../../shared/middleware/auth.middleware';
import { authenticate, requireAdmin } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { analyticsService } from '../analytics/analytics.service';
import { pharmacyService } from '../pharmacy/pharmacy.service';
import { reportService } from '../report/report.service';
import { paginationMeta, parseEnumQuery, parsePagination } from '../../shared/utils/helpers';
import { countrySchema } from '../../shared/utils/countries';
import prisma from '../../config/database';
import { notificationService } from '../notification';
import { broadcastSchema } from '../notification/notification.validation';
import { paymentsService } from '../payments/payments.service';
import { adminBannerRouter } from '../banner/banner.routes';
import { medicineImportRouter } from '../medicine/medicine-import.routes';

const verifySchema = z.object({
  action: z.enum(['approve', 'reject']),
  rejectionReason: z.string().optional(),
});

const resolveSchema = z.object({
  status: z.enum(['RESOLVED', 'DISMISSED']),
  resolution: z.string().optional(),
});

const pharmacyListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().optional(),
  verificationStatus: z.nativeEnum(VerificationStatus).optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

const pharmacyUpdateSchema = z
  .object({
    isActive: z.boolean().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    licenseNumber: z.string().trim().min(1).max(100).optional(),
    address: z.string().trim().min(1).max(500).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    district: z.string().trim().min(1).max(100).optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    country: countrySchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    ownerPhone: z.string().trim().min(10).max(20).nullable().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field is required',
  });

const pharmacyDeleteSchema = z.object({
  confirmName: z.string().trim().min(1),
});

class AnalyticsController {
  async getSellerAnalytics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const data = await analyticsService.getSellerAnalytics(req.user!.userId);
      res.json(data);
    } catch (err) { next(err); }
  }
}

class AdminController {
  async dashboard(_req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json(await analyticsService.getPlatformAnalytics()); } catch (err) { next(err); }
  }

  async verifications(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { page: p, limit: l, skip } = parsePagination(req.query);
      const status = parseEnumQuery(VerificationStatus, req.query.status) ?? VerificationStatus.PENDING;
      const result = await pharmacyService.getVerificationQueue(status, p, l, skip);
      res.json({ data: result.data, pagination: paginationMeta(p, l, result.total) });
    } catch (err) { next(err); }
  }

  async verifyPharmacy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { action, rejectionReason } = req.body;
      res.json(await pharmacyService.adminVerify(req.params.id as string, action, rejectionReason));
    } catch (err) { next(err); }
  }

  async listPharmacies(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const parsed = pharmacyListSchema.parse(req.query);
      const skip = (parsed.page - 1) * parsed.limit;
      const result = await pharmacyService.listForAdmin({
        q: parsed.q,
        verificationStatus: parsed.verificationStatus,
        isActive: parsed.isActive === 'true' ? true : parsed.isActive === 'false' ? false : undefined,
        page: parsed.page,
        limit: parsed.limit,
        skip,
      });
      res.json({ data: result.data, pagination: paginationMeta(parsed.page, parsed.limit, result.total) });
    } catch (err) { next(err); }
  }

  async getPharmacy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await pharmacyService.getForAdmin(req.params.id as string));
    } catch (err) { next(err); }
  }

  async updatePharmacy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await pharmacyService.adminUpdate(req.params.id as string, req.body));
    } catch (err) { next(err); }
  }

  async deletePharmacy(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { confirmName } = req.body;
      await pharmacyService.adminDeletePermanent(req.params.id as string, confirmName);
      res.status(204).send();
    } catch (err) { next(err); }
  }

  async reports(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { page: p, limit: l } = parsePagination(req.query);
      const status = parseEnumQuery(ReportStatus, req.query.status) ?? ReportStatus.OPEN;
      const result = await reportService.list(status, p, l);
      res.json({ data: result.data, pagination: paginationMeta(p, l, result.total) });
    } catch (err) { next(err); }
  }

  async resolveReport(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { status, resolution } = req.body;
      res.json(await reportService.resolve(req.params.id as string, req.user!.userId, status as ReportStatus, resolution));
    } catch (err) { next(err); }
  }

  async broadcastNotification(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { title, body, userIds, data } = req.body;
      const result = await notificationService.broadcast({ title, body, userIds, data });
      res.json({ message: 'Broadcast sent', ...result });
    } catch (err) { next(err); }
  }

  async users(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { q } = req.query;
      const { page: p, limit: l, skip } = parsePagination(req.query);
      const where = q ? {
        OR: [
          { firstName: { contains: String(q), mode: 'insensitive' as const } },
          { lastName: { contains: String(q), mode: 'insensitive' as const } },
          { email: { contains: String(q), mode: 'insensitive' as const } },
          { phone: { contains: String(q) } },
        ],
      } : {};
      const [data, total] = await Promise.all([
        prisma.user.findMany({
          where, skip, take: l, orderBy: { createdAt: 'desc' },
          select: {
            id: true, email: true, phone: true, firstName: true, lastName: true,
            role: true, isActive: true, createdAt: true,
            pharmacy: { select: { id: true, name: true, verificationStatus: true } },
          },
        }),
        prisma.user.count({ where }),
      ]);
      res.json({ data, pagination: paginationMeta(p, l, total) });
    } catch (err) { next(err); }
  }

  async payments(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { page: p, limit: l } = parsePagination(req.query);
      const result = await paymentsService.listForAdmin(
        p,
        l,
        parseEnumQuery(PaymentAttemptStatus, req.query.status),
      );
      res.json({ data: result.data, pagination: paginationMeta(p, l, result.total) });
    } catch (err) { next(err); }
  }
}

const analyticsCtrl = new AnalyticsController();
const adminCtrl = new AdminController();

const analyticsRouter = Router();
analyticsRouter.get('/seller', authenticate, analyticsCtrl.getSellerAnalytics.bind(analyticsCtrl));

const adminRouter = Router();
adminRouter.use(authenticate, requireAdmin);
adminRouter.get('/dashboard', adminCtrl.dashboard.bind(adminCtrl));
adminRouter.get('/verifications', adminCtrl.verifications.bind(adminCtrl));
adminRouter.post('/verifications/:id', validate(verifySchema), adminCtrl.verifyPharmacy.bind(adminCtrl));
adminRouter.get('/pharmacies', adminCtrl.listPharmacies.bind(adminCtrl));
adminRouter.get('/pharmacies/:id', adminCtrl.getPharmacy.bind(adminCtrl));
adminRouter.patch('/pharmacies/:id', validate(pharmacyUpdateSchema), adminCtrl.updatePharmacy.bind(adminCtrl));
adminRouter.delete('/pharmacies/:id', validate(pharmacyDeleteSchema), adminCtrl.deletePharmacy.bind(adminCtrl));
adminRouter.get('/reports', adminCtrl.reports.bind(adminCtrl));
adminRouter.post('/reports/:id/resolve', validate(resolveSchema), adminCtrl.resolveReport.bind(adminCtrl));
adminRouter.get('/users', adminCtrl.users.bind(adminCtrl));
adminRouter.get('/payments', adminCtrl.payments.bind(adminCtrl));
adminRouter.post('/notifications/broadcast', validate(broadcastSchema), adminCtrl.broadcastNotification.bind(adminCtrl));
adminRouter.use('/banners', adminBannerRouter);
adminRouter.use('/medicines', medicineImportRouter);

export { analyticsRouter, adminRouter };
