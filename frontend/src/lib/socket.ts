import { io, Socket } from 'socket.io-client';
import { getAccessToken } from '@/lib/api';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || '';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL || window.location.origin, {
      path: '/socket.io',
      autoConnect: false,
      // Serverless hosting has no socket server; pages poll instead, so do not retry forever.
      reconnectionAttempts: 5,
      auth: () => ({ token: getAccessToken() }),
    });
  }
  return socket;
}

export function connectSocket() {
  const token = getAccessToken();
  const s = getSocket();
  if (!token) return s;
  if (s.connected) return s;
  s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
