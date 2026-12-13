import webpush from 'web-push';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * REQ-NOT-001 delivery adapters. Each is chosen by environment variables; the default in
 * development is "console", which prints the message in the API terminal.
 *
 *   SMS   SMS_PROVIDER=orange  Orange Liberia SMS API (OAuth2 client credentials, then
 *                              POST /smsmessaging/v1/outbound/tel:+{sender}/requests)
 *   Email EMAIL_PROVIDER=smtp  any SMTP service (business mail, Brevo, Mailgun, SES …)
 *   Push  VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY set   standard Web Push to the browser
 */

export class ProviderError extends Error {
  constructor(
    message: string,
    /** The subscription or address no longer exists: do not retry, remove it. */
    public gone = false,
  ) {
    super(message);
  }
}

const env = (name: string) => (process.env[name] ?? '').trim();

// ---------- SMS ----------

export const smsMode = () => (env('SMS_PROVIDER') === 'orange' ? 'orange' : 'console');

let orangeToken: { value: string; expiresAt: number } | null = null;

async function orangeAccessToken(): Promise<string> {
  if (orangeToken && orangeToken.expiresAt > Date.now() + 60_000) return orangeToken.value;
  const basic = Buffer.from(`${env('ORANGE_CLIENT_ID')}:${env('ORANGE_CLIENT_SECRET')}`).toString('base64');
  const response = await fetch(`${env('ORANGE_API_BASE') || 'https://api.orange.com'}/oauth/v3/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ProviderError(`Orange token request failed (${response.status})`);
  const body = (await response.json()) as { access_token: string; expires_in: number | string };
  // The token lasts an hour; it is reused until a minute before it ends.
  orangeToken = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in || 3600) * 1000 };
  return orangeToken.value;
}

/** Send one SMS. Returns the provider's reference. */
export async function sendSms(toE164: string, text: string): Promise<string> {
  if (smsMode() === 'console') {
    console.log(`[sms] to ${toE164}: ${text}  (SMS_PROVIDER=console, development only)`);
    return 'console';
  }
  const sender = env('ORANGE_SENDER_NUMBER').replace(/^\+/, '');
  if (!sender || !env('ORANGE_CLIENT_ID')) throw new ProviderError('SMS_PROVIDER=orange needs ORANGE_CLIENT_ID, ORANGE_CLIENT_SECRET and ORANGE_SENDER_NUMBER.');
  const token = await orangeAccessToken();
  const response = await fetch(`${env('ORANGE_API_BASE') || 'https://api.orange.com'}/smsmessaging/v1/outbound/${encodeURIComponent(`tel:+${sender}`)}/requests`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      outboundSMSMessageRequest: {
        address: `tel:${toE164}`,
        senderAddress: `tel:+${sender}`,
        ...(env('ORANGE_SENDER_NAME') ? { senderName: env('ORANGE_SENDER_NAME') } : {}),
        outboundSMSTextMessage: { message: text },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 401) orangeToken = null; // expired early: fetch a new one next time
  if (!response.ok) throw new ProviderError(`Orange SMS failed (${response.status})`);
  const body = (await response.json().catch(() => ({}))) as { outboundSMSMessageRequest?: { resourceURL?: string } };
  return body.outboundSMSMessageRequest?.resourceURL?.split('/').pop()?.slice(0, 120) ?? 'orange';
}

// ---------- Email ----------

export const emailMode = () => (env('EMAIL_PROVIDER') === 'smtp' ? 'smtp' : 'console');

let transporter: Transporter | null = null;
function smtp(): Transporter {
  if (transporter) return transporter;
  if (!env('SMTP_HOST')) throw new ProviderError('EMAIL_PROVIDER=smtp needs SMTP_HOST (and usually SMTP_USER, SMTP_PASS).');
  transporter = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port: Number(env('SMTP_PORT') || 587),
    secure: env('SMTP_SECURE') === 'true',
    auth: env('SMTP_USER') ? { user: env('SMTP_USER'), pass: env('SMTP_PASS') } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
  });
  return transporter;
}

export async function sendEmail(to: string, subject: string, text: string): Promise<string> {
  if (emailMode() === 'console') {
    console.log(`[email] to ${to}: ${subject} | ${text.replace(/\s+/g, ' ').slice(0, 300)}  (EMAIL_PROVIDER=console, development only)`);
    return 'console';
  }
  try {
    const info = await smtp().sendMail({ from: env('EMAIL_FROM') || 'MonKpa <no-reply@monkpa.app>', to, subject, text });
    return String(info.messageId ?? 'smtp').slice(0, 120);
  } catch (error) {
    const code = (error as { responseCode?: number }).responseCode;
    // 550-553: the mailbox does not exist; do not keep retrying.
    throw new ProviderError(`SMTP send failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 400), code !== undefined && code >= 550 && code <= 553);
  }
}

// ---------- Web push ----------

export const pushConfigured = () => Boolean(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY'));
export const pushPublicKey = () => (pushConfigured() ? env('VAPID_PUBLIC_KEY') : null);

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/**
 * Send one push message (encrypted per RFC 8291 by web-push, delivered with fetch). A 404 or
 * 410 from the push service means the browser unsubscribed: the subscription is removed.
 */
export async function sendPush(target: PushTarget, payload: { title: string; body: string; url?: string }): Promise<string> {
  if (!pushConfigured()) {
    console.log(`[push] to ${target.endpoint.slice(0, 60)}…: ${payload.title} | ${payload.body}  (no VAPID keys, development only)`);
    return 'console';
  }
  const details = webpush.generateRequestDetails({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(payload), {
    vapidDetails: { subject: env('VAPID_SUBJECT') || 'mailto:support@monkpa.app', publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY') },
    TTL: 24 * 60 * 60,
    urgency: 'normal',
  });
  const response = await fetch(details.endpoint, {
    method: details.method,
    headers: details.headers as Record<string, string>,
    body: details.body ?? undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404 || response.status === 410) throw new ProviderError(`Push subscription gone (${response.status})`, true);
  if (!response.ok) throw new ProviderError(`Push failed (${response.status})`);
  return (response.headers.get('location') ?? 'push').slice(-120);
}

/** A new VAPID key pair, for setting up production (npm run push:keys). */
export const newVapidKeys = () => webpush.generateVAPIDKeys();
