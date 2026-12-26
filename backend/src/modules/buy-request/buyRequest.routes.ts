import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { Router } from 'express';
import { BuyRequestStatus } from '@prisma/client';
import { AuthRequest } from '../../shared/middleware/auth.middleware';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { buyRequestService } from './buyRequest.service';
import { paginationMeta, parseEnumQuery, parsePagination } from '../../shared/utils/helpers';

const createSchema = z.object({
  sellerId: z.string().uuid(),
  listingIds: z.array(z.object({ listingId: z.string().uuid(), quantity: z.number().int().positive() })).min(1).max(100),
  note: z.string().max(1000).optional(),
});

const respondSchema = z.object({
  action: z.enum(['accept', 'reject']),
  sellerNote: z.string().optional(),
});

class BuyRequestController {
  async list(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { role = 'buyer' } = req.query;
      const { page, limit } = parsePagination(req.query);
      const result = await buyRequestService.list(
        req.user!.userId, String(role), parseEnumQuery(BuyRequestStatus, req.query.status), page, limit,
      );
      res.json({ data: result.data, pagination: paginationMeta(result.page, result.limit, result.total) });
    } catch (err) { next(err); }
  }

  async getById(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json(await buyRequestService.getById(req.params.id as string, req.user!.userId)); } catch (err) { next(err); }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { sellerId, listingIds, note } = req.body;
      const result = await buyRequestService.create(req.user!.userId, sellerId, listingIds, note);
      res.status(201).json(result);
    } catch (err) { next(err); }
  }

  async respond(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { action, sellerNote } = req.body;
      res.json(await buyRequestService.respond(req.user!.userId, req.params.id as string, action, sellerNote));
    } catch (err) { next(err); }
  }

  async resend(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await buyRequestService.resend(req.user!.userId, req.params.id as string);
      res.status(201).json(result);
    } catch (err) { next(err); }
  }
}

const ctrl = new BuyRequestController();
const router = Router();

router.get('/', authenticate, ctrl.list.bind(ctrl));
router.get('/:id', authenticate, ctrl.getById.bind(ctrl));
router.post('/', authenticate, validate(createSchema), ctrl.create.bind(ctrl));
router.post('/:id/respond', authenticate, validate(respondSchema), ctrl.respond.bind(ctrl));
router.post('/:id/resend', authenticate, ctrl.resend.bind(ctrl));

export default router;
