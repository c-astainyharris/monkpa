import { Prisma, type PrismaClient } from '@prisma/client';
import { getBooleanSetting, getNumberSetting } from '../../settings.js';
import { authConfig } from '../auth/config.js';
import { TEMPLATES, chooseChannels, emailBody, nextAttempt, notBefore, type Channel } from './policy.js';
import { ProviderError, sendEmail, sendPush, sendSms } from './providers.js';

/**
 * REQ-NOT-001: queue a message to one person and send it. notify() writes one Notification row
 * per channel (deduplicated by key); the outbox job sends rows that are due, retries failures
 * with backoff and gives up after 3 attempts. Nothing here throws to the caller: a message
 * problem never breaks the action that caused it.
 */

const DAY_MS = 86_400_000;
const webOrigin = () => authConfig().webOrigins[0] ?? '';

export type NotifyInput = {
  userId: string;
  template: keyof typeof TEMPLATES | string;
  data: Record<string, string>;
  /** Stable key for this message, so a retried action does not message twice. */
  dedupeKey: string;
  now?: Date;
};

export async function notify(prisma: PrismaClient, input: NotifyInput): Promise<{ queued: Channel[]; skipped: string | null }> {
  try {
    return await queue(prisma, input);
  } catch (error) {
    console.error('[notify] could not queue', input.template, error);
    return { queued: [], skipped: 'error' };
  }
}

async function queue(prisma: PrismaClient, input: NotifyInput) {
  const now = input.now ?? new Date();
  const template = TEMPLATES[input.template];
  if (!template) throw new Error(`Unknown template ${input.template}`);
  const message = template.render(input.data);
  const [user, subscriptions, smsSentLastDay, smsCap, quiet] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.userId }, select: { phoneE164: true, status: true, profile: { select: { email: true, notifyEmail: true, notifyPush: true } } } }),
    prisma.pushSubscription.findMany({ where: { userId: input.userId }, select: { id: true } }),
    prisma.notification.count({ where: { userId: input.userId, channel: 'sms', status: { in: ['queued', 'sending', 'sent'] }, createdAt: { gt: new Date(now.getTime() - DAY_MS) } } }),
    getNumberSetting(prisma, 'sms.daily_cap_per_user'),
    getBooleanSetting(prisma, 'notify.quiet_hours'),
  ]);
  // A suspended person still hears the decision on their appeal.
  if (!user || user.status === 'deleted' || (user.status === 'suspended' && input.template !== 'appeal.decision')) return { queued: [], skipped: 'account inactive' };
  const wantsPush = user.profile?.notifyPush !== false && subscriptions.length > 0;
  const email = user.profile?.notifyEmail !== false ? (user.profile?.email ?? null) : null;
  const { channels, smsBlocked } = chooseChannels(input.template, { push: wantsPush, email: Boolean(email), phone: Boolean(user.phoneE164), smsSentLastDay, smsCap });
  const sendAfter = notBefore(now, quiet);

  const rows: Prisma.NotificationCreateManyInput[] = [];
  const base = { userId: input.userId, template: input.template, subject: message.subject, body: message.text, url: message.url ?? null, sendAfter, createdAt: now };
  // One push row per device.
  if (channels.includes('push')) subscriptions.forEach((sub) => rows.push({ ...base, channel: 'push', status: 'queued', destination: sub.id, dedupeKey: `${input.dedupeKey}:push:${sub.id}`.slice(0, 160) }));
  if (channels.includes('email') && email) rows.push({ ...base, channel: 'email', status: 'queued', destination: email, dedupeKey: `${input.dedupeKey}:email`.slice(0, 160) });
  if (channels.includes('sms')) rows.push({ ...base, channel: 'sms', status: 'queued', destination: user.phoneE164, dedupeKey: `${input.dedupeKey}:sms`.slice(0, 160) });
  // A record of what could not be sent, for the admin's message log.
  if (smsBlocked) rows.push({ ...base, channel: 'sms', status: 'skipped', destination: user.phoneE164, lastError: smsBlocked, dedupeKey: `${input.dedupeKey}:sms`.slice(0, 160) });
  if (!rows.length) rows.push({ ...base, channel: 'none', status: 'skipped', lastError: 'no push or email on file', dedupeKey: `${input.dedupeKey}:none`.slice(0, 160) });

  const created = await prisma.notification.createMany({ data: rows, skipDuplicates: true });
  if (created.count && sendAfter <= now) kick(prisma);
  return { queued: channels, skipped: smsBlocked ?? (channels.length ? null : 'no push or email on file') };
}

// ---------- The outbox ----------

export type OutboxResult = { sent: number; retried: number; failed: number };

/** Send every due message once. Safe to run from several places: each row is claimed first. */
export async function runOutbox(prisma: PrismaClient, now = new Date()): Promise<OutboxResult> {
  const result: OutboxResult = { sent: 0, retried: 0, failed: 0 };
  // A row stuck in "sending" (process stopped mid-send) goes back to the queue after 10 minutes.
  await prisma.notification.updateMany({ where: { status: 'sending', sendAfter: { lt: new Date(now.getTime() - 10 * 60_000) } }, data: { status: 'queued' } });
  const due = await prisma.notification.findMany({ where: { status: 'queued', sendAfter: { lte: now } }, orderBy: { sendAfter: 'asc' }, take: 50 });
  for (const row of due) {
    const claimed = await prisma.notification.updateMany({ where: { id: row.id, status: 'queued' }, data: { status: 'sending', sendAfter: now, attempts: { increment: 1 } } });
    if (claimed.count !== 1) continue;
    const attempt = row.attempts + 1;
    try {
      const ref = await deliver(prisma, row);
      await prisma.notification.update({ where: { id: row.id }, data: { status: 'sent', sentAt: new Date(), providerRef: ref, lastError: null } });
      result.sent += 1;
    } catch (error) {
      const gone = error instanceof ProviderError && error.gone;
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      const retryAt = gone ? null : nextAttempt(attempt, new Date());
      if (gone && row.channel === 'push' && row.destination) await prisma.pushSubscription.deleteMany({ where: { id: row.destination } });
      if (retryAt) {
        await prisma.notification.update({ where: { id: row.id }, data: { status: 'queued', sendAfter: retryAt, lastError: message } });
        result.retried += 1;
      } else {
        await prisma.notification.update({ where: { id: row.id }, data: { status: 'failed', lastError: message } });
        console.error(`[notify] ${row.channel} ${row.template} failed after ${attempt} attempt(s): ${message}`);
        result.failed += 1;
      }
    }
  }
  return result;
}

async function deliver(prisma: PrismaClient, row: { channel: string; destination: string | null; subject: string | null; body: string; url: string | null }) {
  if (!row.destination) throw new ProviderError('No destination', true);
  if (row.channel === 'sms') return sendSms(row.destination, row.body);
  if (row.channel === 'email') return sendEmail(row.destination, row.subject ?? 'MonKpa', emailBody({ subject: row.subject ?? '', text: row.body, url: row.url ?? undefined }, webOrigin()));
  if (row.channel === 'push') {
    const sub = await prisma.pushSubscription.findUnique({ where: { id: row.destination } });
    if (!sub) throw new ProviderError('Push subscription removed', true);
    const ref = await sendPush(sub, { title: row.subject ?? 'MonKpa', body: row.body, url: row.url ?? '/' });
    await prisma.pushSubscription.update({ where: { id: sub.id }, data: { lastSuccessAt: new Date() } });
    return ref;
  }
  throw new ProviderError(`Unknown channel ${row.channel}`, true);
}

let running = false;
let again = false;
/** Send soon after something is queued, without waiting for the next tick. */
function kick(prisma: PrismaClient) {
  if (process.env.JOBS_ENABLED === 'false') return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  setImmediate(() => {
    runOutbox(prisma)
      .catch((error) => console.error('[notify] outbox failed', error))
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          kick(prisma);
        }
      });
  });
}

export function startOutbox(prisma: PrismaClient) {
  setInterval(() => kick(prisma), 20_000).unref();
  setTimeout(() => kick(prisma), 5_000).unref();
}
