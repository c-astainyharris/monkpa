import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { sendProblem } from '../../middleware/problem.js';
import { actorOf, requireUser } from '../../middleware/auth.js';
import { asyncRoute } from '../../lib/http.js';
import { getBooleanSetting } from '../../settings.js';
import { authConfig } from '../auth/config.js';
import { sha256 } from '../auth/crypto.js';
import { notify } from '../notify/service.js';
import {
  ADMIN_SESSION_MS,
  LOCK_MS,
  MAX_FAILURES,
  encryptionKey,
  newRecoveryCodes,
  newSecret,
  normaliseRecoveryCode,
  open,
  otpauthUri,
  seal,
  verifyTotp,
} from './totp.js';

/** Every role that can open /admin. Each needs the two-step check (spec: "staff accounts need TOTP"). */
export const STAFF_ROLES = ['super_admin', 'admin', 'moderator', 'field_agent'];

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (cachedKey) return cachedKey;
  const configured = process.env.MFA_ENCRYPTION_KEY ?? '';
  if (process.env.NODE_ENV === 'production' && configured.length < 32) {
    console.warn('[mfa] MFA_ENCRYPTION_KEY is not set: TOTP secrets are encrypted with a key derived from JWT_SECRET.');
  }
  cachedKey = encryptionKey(configured.length >= 32 ? configured : authConfig().jwtSecret);
  return cachedKey;
}

export async function isStaff(prisma: PrismaClient, userId: string) {
  return Boolean(await prisma.userRole.findFirst({ where: { userId, role: { key: { in: STAFF_ROLES } } }, select: { userId: true } }));
}

/** Is this request through a real sign-in that passed the two-step check in the last 8 hours? */
export async function mfaState(prisma: PrismaClient, userId: string, sessionId: string | undefined, now = new Date()) {
  const [user, session, required] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, totpLockedUntil: true } }),
    sessionId ? prisma.session.findUnique({ where: { id: sessionId }, select: { mfaAt: true } }) : null,
    getBooleanSetting(prisma, 'admin.mfa_required'),
  ]);
  const verifiedUntil = session?.mfaAt ? new Date(session.mfaAt.getTime() + ADMIN_SESSION_MS) : null;
  return {
    required,
    enrolled: Boolean(user?.totpEnabledAt),
    verified: Boolean(verifiedUntil && verifiedUntil > now),
    verifiedUntil,
    lockedUntil: user?.totpLockedUntil && user.totpLockedUntil > now ? user.totpLockedUntil : null,
    // X-Dev-User-Id (development only) has no session to mark.
    devHeader: !sessionId,
  };
}

type CodeCheck = { ok: true; step?: number; recovery?: boolean } | { ok: false; status: number; code: string; message: string; retryAfter?: number };

/**
 * Check a 6-digit code (or a recovery code) for an enrolled user, with replay protection and a
 * lock after five wrong tries. Used by the two-step check and by settings changes (step-up).
 */
export async function checkCode(prisma: PrismaClient, userId: string, input: { code?: string; recoveryCode?: string }, now = new Date()): Promise<CodeCheck> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { totpSecretEnc: true, totpLastStep: true, totpLockedUntil: true, totpFailedCount: true } });
  if (!user?.totpSecretEnc) return { ok: false, status: 409, code: 'mfa.not_enrolled', message: 'Set up the authenticator app first.' };
  if (user.totpLockedUntil && user.totpLockedUntil > now) {
    const retryAfter = Math.ceil((user.totpLockedUntil.getTime() - now.getTime()) / 1000);
    return { ok: false, status: 429, code: 'locked', message: `Too many wrong codes. Try again in ${Math.ceil(retryAfter / 60)} minutes.`, retryAfter };
  }
  if (input.recoveryCode) {
    const hash = sha256(`recovery:${normaliseRecoveryCode(input.recoveryCode)}`);
    const used = await prisma.staffRecoveryCode.updateMany({ where: { userId, codeHash: hash, usedAt: null }, data: { usedAt: now } });
    if (used.count === 1) {
      await prisma.user.update({ where: { id: userId }, data: { totpFailedCount: 0, totpLockedUntil: null } });
      return { ok: true, recovery: true };
    }
  } else if (input.code) {
    const step = verifyTotp(open(key(), user.totpSecretEnc), input.code.trim(), now.getTime(), user.totpLastStep === null ? null : Number(user.totpLastStep));
    if (step !== null) {
      // Guarded so two requests with the same code cannot both pass.
      const claimed = await prisma.user.updateMany({
        where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: BigInt(step) } }] },
        data: { totpLastStep: BigInt(step), totpFailedCount: 0, totpLockedUntil: null },
      });
      if (claimed.count === 1) return { ok: true, step };
    }
  }
  const failures = user.totpFailedCount + 1;
  const lock = failures >= MAX_FAILURES;
  await prisma.user.update({ where: { id: userId }, data: { totpFailedCount: lock ? 0 : failures, totpLockedUntil: lock ? new Date(now.getTime() + LOCK_MS) : null } });
  return lock
    ? { ok: false, status: 429, code: 'locked', message: 'Too many wrong codes. Try again in 15 minutes.', retryAfter: LOCK_MS / 1000 }
    : { ok: false, status: 422, code: 'invalid_code', message: `That code is not right. Use the current 6-digit code from your authenticator app. ${MAX_FAILURES - failures} tries left.` };
}

export function sendCodeProblem(res: Response, result: Extract<CodeCheck, { ok: false }>) {
  if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
  return sendProblem(res, result.status, result.code, result.message);
}

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') }).strict();
const verifySchema = z
  .object({ code: z.string().trim().regex(/^\d{6}$/).optional(), recoveryCode: z.string().trim().min(8).max(12).optional() })
  .strict()
  .refine((body) => Boolean(body.code) !== Boolean(body.recoveryCode), { message: 'Send either a 6-digit code or a recovery code.' });

export function mfaRoutes(prisma: PrismaClient) {
  const router = Router();
  const authed = requireUser(prisma);
  const requestIdOf = (res: Response) => String(res.locals.requestId ?? randomUUID());

  async function markSession(res: Response, now: Date) {
    const sessionId = res.locals.sessionId as string | undefined;
    if (sessionId) await prisma.session.update({ where: { id: sessionId }, data: { mfaAt: now } });
    return sessionId ? new Date(now.getTime() + ADMIN_SESSION_MS).toISOString() : null;
  }

  router.get(
    '/auth/mfa/status',
    authed,
    asyncRoute(async (_req, res) => {
      const { userId } = actorOf(res.locals);
      const staff = await isStaff(prisma, userId);
      if (!staff) return res.json({ staff: false, required: false, enrolled: false, verified: false, verifiedUntil: null, lockedUntil: null });
      const state = await mfaState(prisma, userId, res.locals.sessionId as string | undefined);
      res.json({
        staff: true,
        required: state.required,
        enrolled: state.enrolled,
        // Development header requests are treated as checked (no session exists to mark).
        verified: state.verified || state.devHeader,
        verifiedUntil: state.verifiedUntil?.toISOString() ?? null,
        lockedUntil: state.lockedUntil?.toISOString() ?? null,
      });
    }),
  );

  // Start setting up the authenticator app: a new secret waits until the first code is right.
  router.post(
    '/auth/mfa/setup',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      if (!(await isStaff(prisma, userId))) return sendProblem(res, 403, 'forbidden', 'Two-step sign-in is for staff accounts.');
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { phoneE164: true, totpEnabledAt: true } });
      if (user.totpEnabledAt) {
        // Moving to a new phone: prove you hold the current app first.
        const body = z.object({ code: z.string().trim().optional() }).strict().parse(req.body ?? {});
        if (!body.code) return sendProblem(res, 409, 'mfa.enrolled', 'Two-step sign-in is already set up. Enter a current code to move it to a new phone.');
        const check = await checkCode(prisma, userId, { code: body.code });
        if (!check.ok) return sendCodeProblem(res, check);
      }
      const secret = newSecret();
      await prisma.user.update({ where: { id: userId }, data: { totpPendingEnc: seal(key(), secret) } });
      res.json({ secret, otpauthUri: otpauthUri(secret, user.phoneE164), account: user.phoneE164, issuer: 'MonKpa' });
    }),
  );

  // Finish setup with the first code; returns ten one-time recovery codes, shown once.
  router.post(
    '/auth/mfa/enable',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = codeSchema.parse(req.body ?? {});
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpPendingEnc: true, totpLockedUntil: true, totpEnabledAt: true } });
      const now = new Date();
      if (!user.totpPendingEnc) return sendProblem(res, 409, 'mfa.no_setup', 'Start the setup again to get a new QR code.');
      if (user.totpLockedUntil && user.totpLockedUntil > now) return sendProblem(res, 429, 'locked', 'Too many wrong codes. Try again in 15 minutes.');
      const secret = open(key(), user.totpPendingEnc);
      const step = verifyTotp(secret, body.code, now.getTime());
      if (step === null) {
        await prisma.user.update({ where: { id: userId }, data: { totpFailedCount: { increment: 1 } } });
        return sendProblem(res, 422, 'invalid_code', 'That code is not right. Check the time on your phone is set automatically, then try the newest code.');
      }
      const codes = newRecoveryCodes();
      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: { totpSecretEnc: user.totpPendingEnc, totpPendingEnc: null, totpEnabledAt: now, totpLastStep: BigInt(step), totpFailedCount: 0, totpLockedUntil: null },
        }),
        prisma.staffRecoveryCode.deleteMany({ where: { userId } }),
        prisma.staffRecoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: sha256(`recovery:${normaliseRecoveryCode(code)}`) })) }),
        prisma.auditLog.create({
          data: { actorId: userId, action: user.totpEnabledAt ? 'mfa.moved' : 'mfa.enabled', entityType: 'User', entityId: userId, requestId: requestIdOf(res) },
        }),
      ]);
      res.json({ recoveryCodes: codes, verifiedUntil: await markSession(res, now) });
    }),
  );

  // The two-step check after phone sign-in: opens /admin for 8 hours on this device.
  router.post(
    '/auth/mfa/verify',
    authed,
    asyncRoute(async (req, res) => {
      const { userId } = actorOf(res.locals);
      const body = verifySchema.parse(req.body ?? {});
      const result = await checkCode(prisma, userId, body);
      if (!result.ok) return sendCodeProblem(res, result);
      const now = new Date();
      const verifiedUntil = await markSession(res, now);
      const left = result.recovery ? await prisma.staffRecoveryCode.count({ where: { userId, usedAt: null } }) : null;
      await prisma.auditLog.create({
        data: {
          actorId: userId,
          action: result.recovery ? 'staff.sign_in_recovery_code' : 'staff.sign_in',
          entityType: 'User',
          entityId: userId,
          ip: req.ip?.slice(0, 45) ?? null,
          requestId: requestIdOf(res),
        },
      });
      // Spec: "admin login alerts" (push and email, REQ-NOT-001).
      await notify(prisma, {
        userId,
        template: 'security.staff_sign_in',
        data: { recovery: String(Boolean(result.recovery)), at: `${now.toISOString().slice(0, 16).replace('T', ' ')} GMT` },
        dedupeKey: `staff-sign-in:${userId}:${now.getTime()}`,
        now,
      });
      res.json({ verifiedUntil, recoveryCodesLeft: left });
    }),
  );

  return router;
}
