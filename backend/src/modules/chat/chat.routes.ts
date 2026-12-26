import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { Router } from 'express';
import { MessageType } from '@prisma/client';
import { AuthRequest } from '../../shared/middleware/auth.middleware';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { chatService } from './chat.service';
import { paginationMeta, parsePagination } from '../../shared/utils/helpers';

const createConvSchema = z.object({
  participantId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  listingId: z.string().uuid().optional(),
  buyRequestId: z.string().uuid().optional(),
});

const sendMsgSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  // SYSTEM messages are written by the server only.
  type: z.enum([MessageType.TEXT, MessageType.IMAGE, MessageType.VOICE]).default(MessageType.TEXT),
  mediaUrl: z.string().url().optional(),
});

class ChatController {
  async getConversations(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { orderId, buyRequestId } = req.query;
      res.json(await chatService.getConversations(req.user!.userId, {
        orderId: orderId ? String(orderId) : undefined,
        buyRequestId: buyRequestId ? String(buyRequestId) : undefined,
      }));
    } catch (err) { next(err); }
  }

  async getContextOptions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await chatService.getContextOptions(req.user!.userId));
    } catch (err) { next(err); }
  }

  async getConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await chatService.getConversation(req.user!.userId, req.params.id as string));
    } catch (err) { next(err); }
  }

  async createConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { participantId, orderId, listingId, buyRequestId } = req.body;
      res.status(201).json(await chatService.createConversation(
        req.user!.userId, participantId, orderId, listingId, buyRequestId,
      ));
    } catch (err) { next(err); }
  }

  async getMessages(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { page, limit } = parsePagination({ limit: 50, ...req.query });
      const result = await chatService.getMessages(req.user!.userId, req.params.id as string, page, limit);
      res.json({ data: result.data, pagination: paginationMeta(result.page, result.limit, result.total) });
    } catch (err) { next(err); }
  }

  async sendMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { content, type, mediaUrl } = req.body;
      res.status(201).json(await chatService.sendMessage(req.user!.userId, req.params.id as string, content, type, mediaUrl));
    } catch (err) { next(err); }
  }

  async markAsRead(req: AuthRequest, res: Response, next: NextFunction) {
    try { res.json(await chatService.markAsRead(req.user!.userId, req.params.id as string)); } catch (err) { next(err); }
  }
}

const ctrl = new ChatController();
const router = Router();

router.get('/conversations', authenticate, ctrl.getConversations.bind(ctrl));
router.get('/context-options', authenticate, ctrl.getContextOptions.bind(ctrl));
router.get('/conversations/:id', authenticate, ctrl.getConversation.bind(ctrl));
router.post('/conversations', authenticate, validate(createConvSchema), ctrl.createConversation.bind(ctrl));
router.get('/conversations/:id/messages', authenticate, ctrl.getMessages.bind(ctrl));
router.post('/conversations/:id/messages', authenticate, validate(sendMsgSchema), ctrl.sendMessage.bind(ctrl));
router.post('/conversations/:id/read', authenticate, ctrl.markAsRead.bind(ctrl));

export default router;
