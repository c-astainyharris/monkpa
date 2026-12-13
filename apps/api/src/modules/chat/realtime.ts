/**
 * Realtime delivery for in-app chat (spec stack: "Realtime (off): Socket.IO + Redis adapter, in-app
 * chat when feature.messaging is on").
 *
 * The socket lives at /api/v1/realtime so the browser sends the same httpOnly session cookie as
 * the API. Each signed-in person joins their own room ("user:<id>"); new messages are pushed to
 * both sides. With REDIS_URL set, the Redis adapter shares rooms between API instances. While the
 * switch is off, every connection is refused. Delivery by socket is a convenience: the app also
 * reloads conversations when it regains focus, so a lost socket never loses a message.
 */
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import { authConfig } from '../auth/config.js';
import { ACCESS_COOKIE, readCookies } from '../auth/cookies.js';
import { verifyAccessToken } from '../auth/crypto.js';
import { getSettingValue } from '../../settings.js';

let io: Server | null = null;

export async function attachRealtime(server: HttpServer, prisma: PrismaClient) {
  io = new Server(server, {
    path: '/api/v1/realtime',
    cors: { origin: authConfig().webOrigins, credentials: true },
    serveClient: false,
  });

  if (process.env.REDIS_URL) {
    try {
      const [{ createClient }, { createAdapter }] = await Promise.all([import('redis'), import('@socket.io/redis-adapter')]);
      const pub = createClient({ url: process.env.REDIS_URL });
      const sub = pub.duplicate();
      await Promise.all([pub.connect(), sub.connect()]);
      io.adapter(createAdapter(pub, sub));
      console.log('[realtime] Redis adapter connected');
    } catch (error) {
      console.error('[realtime] Redis adapter failed; using one instance only', error);
    }
  }

  io.use((socket, next) => {
    (async () => {
      if ((await getSettingValue(prisma, 'feature.messaging')) !== true) return next(new Error('not_found'));
      const token = readCookies(socket.request as unknown as Parameters<typeof readCookies>[0])[ACCESS_COOKIE];
      const claims = token ? verifyAccessToken(authConfig().jwtSecret, token) : null;
      if (!claims) return next(new Error('unauthenticated'));
      const session = await prisma.session.findFirst({
        where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { user: { select: { status: true } } },
      });
      if (!session || session.user.status === 'suspended' || session.user.status === 'deleted') return next(new Error('unauthenticated'));
      socket.data.userId = claims.sub;
      next();
    })().catch(() => next(new Error('server_error')));
  });

  io.on('connection', (socket) => {
    void socket.join(`user:${socket.data.userId as string}`);
  });
}

/** Push an event to each person's open tabs and phones. Does nothing when realtime is not attached. */
export function emitTo(userIds: string[], event: string, payload: unknown) {
  if (!io) return;
  for (const userId of new Set(userIds)) io.to(`user:${userId}`).emit(event, payload);
}
