import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { normalizePhone } from '../src/modules/auth/phone.js';

/**
 * REQ-ADM-001 recovery for the server operator: a staff member lost their phone and their
 * recovery codes. Clears their authenticator app so the next admin visit asks them to set it
 * up again. Needs access to the server and database; the reset is written to the audit log.
 *
 *   npm run mfa:reset --workspace @monkpa/api -- 0770123456
 */
dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env') });

async function main() {
  const raw = process.argv[2];
  const parsed = raw ? normalizePhone(raw, false) : null;
  const phone = parsed?.ok ? parsed.e164 : null;
  if (!phone) {
    console.error('Give the staff phone number, for example: npm run mfa:reset --workspace @monkpa/api -- 0770123456');
    process.exit(1);
  }
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { phoneE164: phone }, select: { id: true } });
    if (!user) throw new Error(`No account for ${phone}.`);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: null, totpPendingEnc: null, totpEnabledAt: null, totpLastStep: null, totpFailedCount: 0, totpLockedUntil: null } }),
      prisma.staffRecoveryCode.deleteMany({ where: { userId: user.id } }),
      prisma.session.updateMany({ where: { userId: user.id }, data: { mfaAt: null } }),
      prisma.auditLog.create({ data: { actorId: null, action: 'mfa.reset_by_operator', entityType: 'User', entityId: user.id, note: 'Reset from the server command line', requestId: randomUUID() } }),
    ]);
    console.log(`Two-step sign-in cleared for ${phone}. They will set it up again on their next visit to /admin.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
