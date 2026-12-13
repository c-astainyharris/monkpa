import { ACCOUNT_REASONS, appealToken, reasonLabel } from '../cases/rules.js';
import { Router, type Request, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireUser } from '../../middleware/auth.js';
import { asyncRoute } from '../../lib/http.js';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { authConfig } from './config.js';
import { hmac, newOtpCode, newToken, safeEqual } from './crypto.js';
import { clearSessionCookies, CSRF_COOKIE, readCookies, REFRESH_COOKIE, setCsrfCookie, setSessionCookies } from './cookies.js';
import { maskPhone, normalizePhone } from './phone.js';
import { codeSender, type Channel } from './sms.js';
import { endSession, rotateSession, startSession } from './sessions.js';

/**
 * REQ-AUTH-001 Phone OTP sign-in.
 *   POST /auth/otp/request   send a 6-digit code (same answer whether or not the number has an account)
 *   POST /auth/otp/verify    check the code, start a session, set cookies
 *   POST /auth/refresh       rotate the refresh token; reuse of an old one ends the token family
 *   POST /auth/logout        end this device's session
 *   GET  /auth/csrf          the CSRF token the web app sends back in X-CSRF-Token
 *   GET  /users/me, PATCH /users/me   the signed-in user and the first-sign-in profile
 */

const requestBody = z
  .object({
    phone: z.string().trim().min(4).max(24),
    channel: z.enum(['sms', 'whatsapp']).default('sms'),
    // Spec: minimum age 18. The sign-in screen asks for this before a code is sent.
    ageConfirmed: z.literal(true, { errorMap: () => ({ message: 'You must be 18 or older to use MonKpa.' }) }),
  })
  .strict();

const verifyBody = z
  .object({
    phone: z.string().trim().min(4).max(24),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
  })
  .strict();

const profileBody = z
  .object({
    displayName: z.string().trim().min(2).max(60).optional(),
    whatsappPhone: z.string().trim().max(24).nullable().optional(),
  })
  .strict();

const secondsUntil = (date: Date) => Math.max(1, Math.ceil((date.getTime() - Date.now()) / 1000));

const rateLimited = (res: Response, retryAfter: number, detail: string) =>
  sendProblem(res, 429, 'rate_limited', detail, { headers: { 'Retry-After': String(retryAfter) } });

const locked = (res: Response, until: Date) =>
  sendProblem(res, 423, 'locked', 'Too many wrong codes. Try again later.', { headers: { 'Retry-After': String(secondsUntil(until)) } });

const phoneProblem = (res: Response, code: 'phone.invalid' | 'phone.not_supported') =>
  sendProblem(res, 422, 'validation_failed', code === 'phone.not_supported' ? 'Only Liberian (+231) numbers can sign in for now.' : 'Enter a valid phone number.', {
    errors: [{ field: 'phone', code, message: code === 'phone.not_supported' ? 'Use a +231 number.' : 'Check the number.' }],
  });

const clientIp = (req: Request) => (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 45);

export function authRoutes(prisma: PrismaClient): Router {
  const router = Router();
  const phoneHash = (e164: string) => hmac(authConfig().otpSecret, `phone:${e164}`);
  const codeHash = (challengeId: string, code: string) => hmac(authConfig().otpSecret, `code:${challengeId}:${code}`);

  async function activeLock(hash: string) {
    const row = await prisma.otpChallenge.findFirst({
      where: { phoneHash: hash, lockedUntil: { gt: new Date() } },
      orderBy: { lockedUntil: 'desc' },
      select: { lockedUntil: true },
    });
    return row?.lockedUntil ?? null;
  }

  const userOut = async (userId: string) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { profile: true, roles: { include: { role: true } } },
    });
    return {
      id: user.id,
      phone: maskPhone(user.phoneE164),
      displayName: user.profile?.displayName ?? null,
      whatsappPhone: user.profile?.whatsappE164 ? maskPhone(user.profile.whatsappE164) : null,
      roles: user.roles.map((r) => r.role.key),
      needsProfile: !user.profile,
      status: user.status,
    };
  };

  /** Make sure the browser has a CSRF cookie, and return its value for the X-CSRF-Token header. */
  const ensureCsrf = (req: Request, res: Response) => {
    const existing = readCookies(req)[CSRF_COOKIE];
    if (existing && existing.length >= 32) return existing;
    const token = newToken();
    setCsrfCookie(res, token);
    return token;
  };

  // ---------- Send a code ----------
  router.post(
    '/auth/otp/request',
    asyncRoute(async (req, res) => {
      const body = requestBody.parse(req.body);
      const phone = normalizePhone(body.phone, await getBooleanSetting(prisma, 'auth.liberia_only'));
      if (!phone.ok) return phoneProblem(res, phone.code);

      const hash = phoneHash(phone.e164);
      const ip = clientIp(req);
      const now = Date.now();
      const [ttl, resendWait, perHour, perDay, perIpHour] = await Promise.all([
        getNumberSetting(prisma, 'otp.ttl_seconds'),
        getNumberSetting(prisma, 'otp.resend_seconds'),
        getNumberSetting(prisma, 'otp.sends_per_hour'),
        getNumberSetting(prisma, 'otp.sends_per_day'),
        getNumberSetting(prisma, 'otp.sends_per_ip_per_hour'),
      ]);

      const lockUntil = await activeLock(hash);
      if (lockUntil) return locked(res, lockUntil);

      const hourAgo = new Date(now - 3_600_000);
      const dayAgo = new Date(now - 86_400_000);
      const recent = await prisma.otpChallenge.findMany({
        where: { phoneHash: hash, createdAt: { gte: dayAgo } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      });
      const last = recent[recent.length - 1];
      if (last && now - last.createdAt.getTime() < resendWait * 1000) {
        return rateLimited(res, Math.ceil((last.createdAt.getTime() + resendWait * 1000 - now) / 1000), `Wait ${resendWait} seconds before asking for another code.`);
      }
      const inHour = recent.filter((c) => c.createdAt >= hourAgo);
      if (inHour.length >= perHour) {
        return rateLimited(res, secondsUntil(new Date(inHour[inHour.length - perHour].createdAt.getTime() + 3_600_000)), 'Too many codes for this number. Try again later.');
      }
      if (recent.length >= perDay) {
        return rateLimited(res, secondsUntil(new Date(recent[recent.length - perDay].createdAt.getTime() + 86_400_000)), 'Too many codes for this number today. Try again tomorrow.');
      }
      const fromIp = await prisma.otpChallenge.count({ where: { ip, createdAt: { gte: hourAgo } } });
      if (fromIp >= perIpHour) return rateLimited(res, 3600, 'Too many codes from this network. Try again later.');

      const code = newOtpCode();
      const challenge = await prisma.otpChallenge.create({
        data: { phoneHash: hash, codeHash: 'pending', channel: body.channel, expiresAt: new Date(now + ttl * 1000), ip },
      });
      await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { codeHash: codeHash(challenge.id, code) } });

      try {
        await codeSender().send(phone.e164, code, body.channel as Channel);
      } catch (error) {
        console.error({ requestId: res.locals.requestId, error: (error as Error).message }, '[otp] send failed');
        await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { usedAt: new Date() } });
        return sendProblem(res, 503, 'sms_failed', 'We could not send the code. Try again in a minute.');
      }

      // Same answer for every valid number: it never reveals whether an account exists.
      res.status(202).json({ sent: true, channel: body.channel, to: maskPhone(phone.e164), expiresInSeconds: ttl, resendAfterSeconds: resendWait });
    }),
  );

  // ---------- Check a code and sign in ----------
  router.post(
    '/auth/otp/verify',
    asyncRoute(async (req, res) => {
      const body = verifyBody.parse(req.body);
      const phone = normalizePhone(body.phone, await getBooleanSetting(prisma, 'auth.liberia_only'));
      if (!phone.ok) return phoneProblem(res, phone.code);
      const hash = phoneHash(phone.e164);

      const lockUntil = await activeLock(hash);
      if (lockUntil) return locked(res, lockUntil);

      const invalid = () => sendProblem(res, 400, 'invalid_code', 'That code is wrong or has expired. Ask for a new one.');
      const challenge = await prisma.otpChallenge.findFirst({
        where: { phoneHash: hash, usedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (!challenge) return invalid();

      const [maxAttempts, lockMinutes] = await Promise.all([
        getNumberSetting(prisma, 'otp.max_attempts'),
        getNumberSetting(prisma, 'otp.lock_minutes'),
      ]);

      if (!safeEqual(codeHash(challenge.id, body.code), challenge.codeHash)) {
        const bumped = await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
        if (bumped.attempts >= maxAttempts) {
          await prisma.otpChallenge.update({
            where: { id: challenge.id },
            data: { lockedUntil: new Date(Date.now() + lockMinutes * 60_000), usedAt: new Date() },
          });
        }
        return invalid();
      }

      // Single use: only one request can claim the code; older unused codes die with it.
      const claimed = await prisma.otpChallenge.updateMany({ where: { id: challenge.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) return invalid();
      await prisma.otpChallenge.updateMany({ where: { phoneHash: hash, usedAt: null }, data: { usedAt: new Date() } });

      // One account per number.
      let user = await prisma.user.findUnique({ where: { phoneE164: phone.e164 } });
      let isNew = false;
      if (!user) {
        try {
          const seeker = await prisma.role.findUnique({ where: { key: 'seeker' } });
          user = await prisma.user.create({
            data: {
              phoneE164: phone.e164,
              phoneVerifiedAt: new Date(),
              ...(seeker ? { roles: { create: { roleId: seeker.id } } } : {}),
            },
          });
          isNew = true;
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
          user = await prisma.user.findUniqueOrThrow({ where: { phoneE164: phone.e164 } });
        }
      } else if (!user.phoneVerifiedAt) {
        user = await prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
      }
      if (user.status === 'suspended' || user.status === 'deleted') {
        // The number is proven, so a suspended person learns why and may appeal within 14 days
        // (with a 30-minute appeal token instead of a session).
        const canAppeal = user.status === 'suspended' && Boolean(user.appealUntil && user.appealUntil > new Date());
        const reasons = ACCOUNT_REASONS.suspended as Record<string, string>;
        return sendProblem(res, 403, 'account_suspended', 'This account is suspended and cannot sign in.', {
          data:
            user.status === 'suspended'
              ? {
                  reason: reasonLabel(reasons, user.statusReason),
                  note: user.statusNote,
                  appealUntil: user.appealUntil?.toISOString() ?? null,
                  appealToken: canAppeal ? appealToken(authConfig().otpSecret, user.id) : null,
                }
              : {},
        });
      }

      const session = await startSession(prisma, user.id, req.get('user-agent'));
      setSessionCookies(res, session.accessToken, session.refreshToken);
      const csrfToken = ensureCsrf(req, res);
      res.json({ user: await userOut(user.id), isNew, csrfToken });
    }),
  );

  // ---------- Rotate the refresh token ----------
  router.post(
    '/auth/refresh',
    asyncRoute(async (req, res) => {
      const result = await rotateSession(prisma, readCookies(req)[REFRESH_COOKIE], req.get('user-agent'));
      if (!result.ok) {
        clearSessionCookies(res);
        return sendProblem(res, 401, 'unauthenticated', result.reason === 'reused' ? 'Your session was ended for safety. Sign in again.' : 'Sign in again.');
      }
      setSessionCookies(res, result.session.accessToken, result.session.refreshToken);
      res.json({ user: await userOut(result.userId), csrfToken: ensureCsrf(req, res) });
    }),
  );

  // ---------- Sign out ----------
  router.post(
    '/auth/logout',
    asyncRoute(async (req, res) => {
      await endSession(prisma, readCookies(req)[REFRESH_COOKIE], res.locals.sessionId as string | undefined);
      clearSessionCookies(res);
      res.status(204).end();
    }),
  );

  // ---------- CSRF token ----------
  router.get('/auth/csrf', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ csrfToken: ensureCsrf(req, res) });
  });

  // ---------- The signed-in user ----------
  const authed = requireUser(prisma);

  router.get(
    '/users/me',
    authed,
    asyncRoute(async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ user: await userOut(actorOf(res.locals).userId) });
    }),
  );

  router.patch(
    '/users/me',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = profileBody.parse(req.body);
      let whatsapp: string | null | undefined;
      if (body.whatsappPhone === null || body.whatsappPhone === '') whatsapp = null;
      else if (body.whatsappPhone !== undefined) {
        const parsed = normalizePhone(body.whatsappPhone, false);
        if (!parsed.ok) {
          return sendProblem(res, 422, 'validation_failed', 'Enter a valid WhatsApp number.', {
            errors: [{ field: 'whatsappPhone', code: parsed.code, message: 'Check the number.' }],
          });
        }
        whatsapp = parsed.e164;
      }
      const existing = await prisma.profile.findUnique({ where: { userId } });
      if (!existing && !body.displayName) {
        return sendProblem(res, 422, 'validation_failed', 'Add your name.', {
          errors: [{ field: 'displayName', code: 'required', message: 'Add the name people will see.' }],
        });
      }
      await prisma.profile.upsert({
        where: { userId },
        create: { userId, displayName: body.displayName!, whatsappE164: whatsapp ?? null },
        update: {
          ...(body.displayName ? { displayName: body.displayName } : {}),
          ...(whatsapp !== undefined ? { whatsappE164: whatsapp } : {}),
        },
      });
      res.json({ user: await userOut(userId) });
    }),
  );

  return router;
}
