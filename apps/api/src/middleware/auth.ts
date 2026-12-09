import type { RequestHandler } from 'express';
import type { PrismaClient } from '@prisma/client';
import { sendProblem } from './problem.js';
import { authConfig } from '../modules/auth/config.js';
import { ACCESS_COOKIE, readCookies } from '../modules/auth/cookies.js';
import { verifyAccessToken } from '../modules/auth/crypto.js';

/**
 * Who is making the request. Routes read the acting user from here, never from the body
 * (API conventions: ownership is checked on the resource, never trusted from the request).
 */
export type Actor = { userId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Development-only stand-in kept for API testing with curl or Postman: X-Dev-User-Id is
 * trusted ONLY when NODE_ENV is "development" AND AUTH_DEV_USER_HEADER is "true". Browsers use
 * the real session cookies from phone sign-in.
 */
export function devHeaderEnabled() {
  return authConfig().devUserHeader;
}

/** No credentials at all, versus credentials that failed the check. */
type Resolution = { userId: string; sessionId?: string } | 'guest' | 'invalid';

/**
 * Work out who is calling. Reads the 15-minute access token from its httpOnly cookie, checks
 * its signature and expiry, then checks that the session behind it is still live and the
 * account active, so signing out or a revoked token family takes effect at once.
 */
async function resolveActor(prisma: PrismaClient, token: string | undefined, devUserId: string | undefined): Promise<Resolution> {
  if (token) {
    const claims = verifyAccessToken(authConfig().jwtSecret, token);
    if (!claims) return 'invalid';
    const session = await prisma.session.findFirst({
      where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, user: { select: { status: true } } },
    });
    if (!session || session.user.status === 'suspended' || session.user.status === 'deleted') return 'invalid';
    return { userId: claims.sub, sessionId: session.id };
  }
  if (!devHeaderEnabled() || devUserId === undefined) return 'guest';
  if (!UUID.test(devUserId)) return 'invalid';
  const user = await prisma.user.findFirst({ where: { id: devUserId, status: 'active' }, select: { id: true } });
  return user ? { userId: user.id } : 'invalid';
}

/**
 * Require a signed-in user (REQ-AUTH-001). An expired access token answers 401; the web app
 * then calls POST /auth/refresh and retries.
 */
export function requireUser(prisma: PrismaClient): RequestHandler {
  if (devHeaderEnabled()) {
    console.warn('[auth] AUTH_DEV_USER_HEADER is on: X-Dev-User-Id is trusted. Development only.');
  }
  return (req, res, next) => {
    resolveActor(prisma, readCookies(req)[ACCESS_COOKIE], req.header('x-dev-user-id')?.trim())
      .then((who) => {
        if (who === 'guest' || who === 'invalid') {
          return sendProblem(res, 401, 'unauthenticated', 'Sign in with your phone number to continue.');
        }
        res.locals.actor = { userId: who.userId } satisfies Actor;
        if (who.sessionId) res.locals.sessionId = who.sessionId;
        next();
      })
      .catch(next);
  };
}

/**
 * For public routes that show more to a signed-in user (for example "Saved" on a listing).
 * Sets res.locals.actor when the caller is signed in and otherwise carries on as a guest;
 * it never answers 401, so an expired cookie simply reads as a guest.
 */
export function optionalUser(prisma: PrismaClient): RequestHandler {
  return (req, res, next) => {
    resolveActor(prisma, readCookies(req)[ACCESS_COOKIE], req.header('x-dev-user-id')?.trim())
      .then((who) => {
        if (typeof who === 'object') res.locals.actor = { userId: who.userId } satisfies Actor;
        next();
      })
      .catch(next);
  };
}

/** The signed-in user's id, or null for a guest (after optionalUser). */
export function viewerOf(locals: Record<string, unknown>): string | null {
  return (locals.actor as Actor | undefined)?.userId ?? null;
}

export function actorOf(locals: Record<string, unknown>): Actor {
  const actor = locals.actor as Actor | undefined;
  if (!actor) throw new Error('requireUser must run before this handler');
  return actor;
}

/**
 * Require a signed-in user who holds one of the given roles (for example `super_admin`).
 * Runs requireUser first. Role names are the keys seeded in the Role table.
 *
 * Note: the spec also requires TOTP for the super admin (admin.mfa_required). That check
 * belongs here once sessions record a second factor; until then this is role-only.
 */
export function requireRole(prisma: PrismaClient, ...roles: string[]): RequestHandler[] {
  const roleCheck: RequestHandler = (_req, res, next) => {
    const { userId } = actorOf(res.locals);
    prisma.userRole
      .findFirst({ where: { userId, role: { key: { in: roles } } }, select: { userId: true } })
      .then((grant) => {
        if (!grant) return sendProblem(res, 403, 'forbidden', 'You do not have permission to do this.');
        next();
      })
      .catch(next);
  };
  return [requireUser(prisma), roleCheck];
}
