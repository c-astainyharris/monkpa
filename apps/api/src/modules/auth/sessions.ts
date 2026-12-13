import type { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { authConfig } from './config.js';
import { newToken, sha256, signAccessToken } from './crypto.js';

export type IssuedSession = { sessionId: string; accessToken: string; refreshToken: string };

const deviceLabel = (userAgent?: string) => (userAgent ? userAgent.slice(0, 120) : null);

function accessTokenFor(userId: string, sessionId: string) {
  const { jwtSecret, accessTtlSeconds } = authConfig();
  const now = Math.floor(Date.now() / 1000);
  return signAccessToken(jwtSecret, { sub: userId, sid: sessionId, iat: now, exp: now + accessTtlSeconds, typ: 'access' });
}

/** A new sign-in starts a new token family. */
export async function startSession(prisma: PrismaClient, userId: string, userAgent?: string): Promise<IssuedSession> {
  const refreshToken = newToken();
  const session = await prisma.session.create({
    data: {
      userId,
      familyId: randomUUID(),
      refreshHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + authConfig().refreshTtlDays * 86_400_000),
      deviceLabel: deviceLabel(userAgent),
    },
  });
  return { sessionId: session.id, accessToken: accessTokenFor(userId, session.id), refreshToken };
}

export type RefreshResult =
  | { ok: true; session: IssuedSession; userId: string }
  | { ok: false; reason: 'missing' | 'unknown' | 'expired' | 'reused' | 'inactive' };

/**
 * Rotate a refresh token (REQ-AUTH-001). The presented token's row is revoked and a new row
 * joins the same family. If the presented token was already rotated, someone is replaying an
 * old token: every session in the family ends and the user must sign in again.
 */
export async function rotateSession(prisma: PrismaClient, refreshToken: string | undefined, userAgent?: string): Promise<RefreshResult> {
  if (!refreshToken) return { ok: false, reason: 'missing' };
  const current = await prisma.session.findUnique({
    where: { refreshHash: sha256(refreshToken) },
    include: { user: { select: { status: true } } },
  });
  if (!current) return { ok: false, reason: 'unknown' };

  if (current.revokedAt) {
    if (current.revokedReason === 'rotated') {
      await prisma.session.updateMany({
        where: { familyId: current.familyId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'reuse' },
      });
      console.warn(`[auth] refresh token reuse detected; family ${current.familyId} revoked`);
      return { ok: false, reason: 'reused' };
    }
    return { ok: false, reason: 'unknown' };
  }
  if (current.expiresAt <= new Date()) return { ok: false, reason: 'expired' };
  if (current.user.status === 'suspended' || current.user.status === 'deleted') {
    await revokeFamily(prisma, current.familyId, 'inactive');
    return { ok: false, reason: 'inactive' };
  }

  const nextToken = newToken();
  const next = await prisma.$transaction(async (tx) => {
    // Guarded: of two concurrent refreshes with the same token, only one rotates it.
    const claimed = await tx.session.updateMany({
      where: { id: current.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'rotated' },
    });
    if (claimed.count !== 1) return null;
    return tx.session.create({
      data: {
        userId: current.userId,
        familyId: current.familyId,
        refreshHash: sha256(nextToken),
        expiresAt: new Date(Date.now() + authConfig().refreshTtlDays * 86_400_000),
        deviceLabel: deviceLabel(userAgent) ?? current.deviceLabel,
        // The staff two-step check keeps its original time (8 hours from the check, not from the refresh).
        mfaAt: current.mfaAt,
      },
    });
  });
  if (!next) return rotateSession(prisma, refreshToken, userAgent); // lost the race: treated as reuse

  return {
    ok: true,
    userId: current.userId,
    session: { sessionId: next.id, accessToken: accessTokenFor(current.userId, next.id), refreshToken: nextToken },
  };
}

export async function revokeFamily(prisma: PrismaClient, familyId: string, reason: string) {
  await prisma.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

/** Sign out: end this device's token family, found from the refresh token or the access session id. */
export async function endSession(prisma: PrismaClient, refreshToken?: string, sessionId?: string) {
  const session = refreshToken
    ? await prisma.session.findUnique({ where: { refreshHash: sha256(refreshToken) }, select: { familyId: true } })
    : sessionId
      ? await prisma.session.findUnique({ where: { id: sessionId }, select: { familyId: true } })
      : null;
  if (session) await revokeFamily(prisma, session.familyId, 'logout');
}
