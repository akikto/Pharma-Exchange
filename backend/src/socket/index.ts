import { MessageType } from '@prisma/client';
import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { getSocketCorsOrigins } from '../config/cors';
import { chatService } from '../modules/chat/chat.service';
import { logger } from '../shared/utils/logger';
import prisma from '../config/database';

let socketIo: Server | null = null;

export function getSocketIo(): Server | null {
  return socketIo;
}

async function verifyConversationMember(userId: string, conversationId: string): Promise<boolean> {
  const member = await prisma.conversationMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
  });
  return !!member;
}

interface SocketUser {
  userId: string;
  role: string;
}

export function initializeSocket(httpServer: HttpServer): Server {
  socketIo = new Server(httpServer, {
    cors: { origin: getSocketCorsOrigins() },
    path: '/socket.io',
  });

  socketIo.use((socket, next) => {
    const token = socket.handshake.auth.token as string;
    if (!token) return next(new Error('Authentication required'));

    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as SocketUser & { jti?: string };
      if (payload.jti) throw new Error('Refresh tokens cannot open a socket');
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  socketIo.on('connection', (socket: Socket) => {
    const user = socket.data.user as SocketUser;
    logger.info(`Socket connected: ${user.userId}`);

    socket.join(`user:${user.userId}`);

    socket.on('join:conversation', async (conversationId: string, callback?: (response: { ok: boolean }) => void) => {
      const isMember = await verifyConversationMember(user.userId, conversationId);
      if (!isMember) {
        callback?.({ ok: false });
        socket.emit('error', { message: 'Not a member of this conversation' });
        return;
      }
      await socket.join(`conversation:${conversationId}`);
      callback?.({ ok: true });
    });

    socket.on('leave:conversation', (conversationId: string) => {
      socket.leave(`conversation:${conversationId}`);
    });

    socket.on('message:send', async (data: {
      conversationId: string;
      content: string;
      type?: MessageType;
      mediaUrl?: string;
    }) => {
      try {
        // sendMessage broadcasts to the room itself.
        await chatService.sendMessage(
          user.userId,
          data.conversationId,
          data.content,
          data.type === MessageType.SYSTEM ? MessageType.TEXT : data.type ?? MessageType.TEXT,
          data.mediaUrl
        );

      } catch (err) {
        socket.emit('error', { message: (err as Error).message });
      }
    });

    socket.on('message:read', async (conversationId: string) => {
      try {
        await chatService.markAsRead(user.userId, conversationId);
        socket.to(`conversation:${conversationId}`).emit('message:read', {
          conversationId,
          userId: user.userId,
          readAt: new Date(),
        });
      } catch (err) {
        socket.emit('error', { message: (err as Error).message });
      }
    });

    socket.on('typing:start', (conversationId: string) => {
      if (!socket.rooms.has(`conversation:${conversationId}`)) return;
      socket.to(`conversation:${conversationId}`).emit('typing:start', { userId: user.userId, conversationId });
    });

    socket.on('typing:stop', (conversationId: string) => {
      if (!socket.rooms.has(`conversation:${conversationId}`)) return;
      socket.to(`conversation:${conversationId}`).emit('typing:stop', { userId: user.userId, conversationId });
    });

    socket.on('disconnect', () => {
      logger.info(`Socket disconnected: ${user.userId}`);
    });
  });

  return socketIo;
}
