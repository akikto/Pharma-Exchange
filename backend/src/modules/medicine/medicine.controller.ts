import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../shared/middleware/auth.middleware';
import { medicineService } from './medicine.service';
import { getPriceHistory, PRICE_HISTORY_DAYS } from './medicine.price-history';
import { paginationMeta } from '../../shared/utils/helpers';

export class MedicineController {
  async search(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { data, total, page, limit } = await medicineService.search(req.query);
      res.json({ data, pagination: paginationMeta(page, limit, total) });
    } catch (err) { next(err); }
  }

  async getById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const medicine = await medicineService.getById(req.params.id as string);
      res.json(medicine);
    } catch (err) { next(err); }
  }

  async getAlternatives(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await medicineService.getAlternatives(req.params.id as string);
      res.json(result);
    } catch (err) { next(err); }
  }

  async getPriceHistory(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const currency = typeof req.query.currency === 'string' ? req.query.currency : null;
      res.json({ data: await getPriceHistory(req.params.id as string, currency), days: PRICE_HISTORY_DAYS });
    } catch (err) { next(err); }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const medicine = await medicineService.create(req.body);
      res.status(201).json(medicine);
    } catch (err) { next(err); }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const medicine = await medicineService.update(req.params.id as string, req.body);
      res.json(medicine);
    } catch (err) { next(err); }
  }
}

export const medicineController = new MedicineController();
