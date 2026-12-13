/**
 * REQ-NOT-001 rules, kept pure for unit tests.
 *
 * Web push and email first. SMS only for sign-in codes (sent directly by the sign-in code, not
 * through here) and the last reminder before a listing drops out of search, capped at 5 texts a
 * day per person. Quiet hours 22:00–06:00 Liberia time (GMT, so UTC) hold everything else until
 * morning. A failed send is retried with backoff; after 3 failed attempts it is logged as failed.
 */

export type Channel = 'push' | 'email' | 'sms';

export const MAX_ATTEMPTS = 3;
/** Wait after the 1st and 2nd failed attempt. */
export const BACKOFF_MS = [60_000, 5 * 60_000];
export const QUIET_START_HOUR = 22;
export const QUIET_END_HOUR = 6;

export type Message = { subject: string; text: string; url?: string };

type Template = {
  /** May go by SMS (spec: only the last reminder). */
  sms: boolean;
  render: (data: Record<string, string>) => Message;
};

const short = (title: string, max = 40) => (title.length > max ? `${title.slice(0, max - 1)}…` : title);

export const TEMPLATES: Record<string, Template> = {
  'availability.reminder': {
    sms: false,
    render: (d) => ({ subject: 'Is your listing still free?', text: `MonKpa: is "${short(d.title)}" still free? Tap to answer, no sign-in needed.`, url: d.url }),
  },
  // The one reminder that may go by SMS: two days before the listing leaves search.
  'availability.last_reminder': {
    sms: true,
    render: (d) => ({ subject: 'Last reminder: your listing leaves search soon', text: `MonKpa: "${short(d.title)}" leaves search in 2 days. Still free? Tap: ${d.url}`, url: d.url }),
  },
  'availability.hidden': {
    sms: false,
    render: (d) => ({ subject: 'Your listing is hidden from search', text: `MonKpa: "${short(d.title)}" is hidden because it was not confirmed. Still free? Tap to show it again.`, url: d.url }),
  },
  'availability.asked': {
    sms: false,
    render: (d) => ({ subject: 'Someone asked if your listing is still free', text: `MonKpa: someone wants "${short(d.title)}". Is it still free? Tap to answer.`, url: d.url }),
  },
  'listing.decision': {
    sms: false,
    render: (d) => ({ subject: d.approved === 'true' ? 'Your listing is live' : 'Your listing needs changes', text: d.text, url: d.url }),
  },
  'verification.decision': {
    sms: false,
    render: (d) => ({ subject: d.subject || 'Update on your verification request', text: d.text, url: d.url }),
  },
  // Reports and users admin: what came of a report; a removal or warning for the owner; an
  // account decision; an appeal decision. None of these go by SMS.
  // Field agents: the owner's confirmation link. The spec's agent journey sends it by SMS
  // ("the owner gets an SMS to confirm"), since such owners often have no smartphone.
  'agent.owner_confirm': {
    sms: true,
    render: (d) => ({ subject: 'Please confirm your MonKpa listing', text: d.text, url: d.url }),
  },
  'agent.owner_answer': {
    sms: false,
    render: (d) => ({ subject: 'The owner answered', text: d.text, url: d.url }),
  },
  // In-app chat (feature.messaging): a new message. Never SMS.
  'chat.message': {
    sms: false,
    render: (d) => ({ subject: 'New message on MonKpa', text: d.text, url: d.url }),
  },
  // Reviews (feature.reviews). Never SMS.
  'review.new': {
    sms: false,
    render: (d) => ({ subject: 'New review of your listing', text: d.text, url: d.url }),
  },
  'review.reply': {
    sms: false,
    render: (d) => ({ subject: 'The owner replied to your review', text: d.text, url: d.url }),
  },
  // Payments (pay-to-post, deposits, promotions). The provider sends its own SMS receipt.
  'payment.succeeded': {
    sms: false,
    render: (d) => ({ subject: 'Payment received', text: d.text, url: d.url }),
  },
  'payment.failed': {
    sms: false,
    render: (d) => ({ subject: 'Payment did not go through', text: d.text, url: d.url }),
  },
  'payment.refunded': {
    sms: false,
    render: (d) => ({ subject: 'Payment refunded', text: d.text, url: d.url }),
  },
  // Booking (feature.booking). Never SMS.
  'booking.requested': {
    sms: false,
    render: (d) => ({ subject: 'New booking request', text: d.text, url: d.url }),
  },
  'booking.accepted': {
    sms: false,
    render: (d) => ({ subject: 'Booking accepted: pay the deposit', text: d.text, url: d.url }),
  },
  'booking.confirmed': {
    sms: false,
    render: (d) => ({ subject: 'Booking confirmed', text: d.text, url: d.url }),
  },
  'booking.declined': {
    sms: false,
    render: (d) => ({ subject: 'Booking not accepted', text: d.text, url: d.url }),
  },
  'booking.cancelled': {
    sms: false,
    render: (d) => ({ subject: 'Booking cancelled', text: d.text, url: d.url }),
  },
  'booking.expired': {
    sms: false,
    render: (d) => ({ subject: 'Booking lapsed', text: d.text, url: d.url }),
  },
  // Promotions and the agent portal. Never SMS.
  'promotion.live': {
    sms: false,
    render: (d) => ({ subject: 'Your banner is live', text: d.text, url: d.url }),
  },
  'promotion.rejected': {
    sms: false,
    render: (d) => ({ subject: 'Banner not approved', text: d.text, url: d.url }),
  },
  'portal.decision': {
    sms: false,
    render: (d) => ({ subject: 'Agent application', text: d.text, url: d.url }),
  },
  // Disputes (feature.disputes). Never SMS.
  'dispute.opened': {
    sms: false,
    render: (d) => ({ subject: 'A dispute was opened', text: d.text, url: d.url }),
  },
  'dispute.message': {
    sms: false,
    render: (d) => ({ subject: 'New message in a dispute', text: d.text, url: d.url }),
  },
  'dispute.resolved': {
    sms: false,
    render: (d) => ({ subject: 'Dispute decided', text: d.text, url: d.url }),
  },
  'report.outcome': {
    sms: false,
    render: (d) => ({ subject: 'Update on the listing you reported', text: d.text, url: d.url }),
  },
  'case.lister': {
    sms: false,
    render: (d) => ({ subject: d.subject || 'Update on your listing', text: d.text, url: d.url }),
  },
  'account.status': {
    sms: false,
    render: (d) => ({ subject: d.subject || 'Update on your MonKpa account', text: d.text, url: d.url }),
  },
  'appeal.decision': {
    sms: false,
    render: (d) => ({ subject: 'Decision on your appeal', text: d.text, url: d.url }),
  },
  'security.staff_sign_in': {
    sms: false,
    render: (d) => ({ subject: 'New MonKpa admin sign-in', text: `New MonKpa admin sign-in${d.recovery === 'true' ? ' with a recovery code' : ''} at ${d.at}. Not you? Secure your phone and tell the founder.` }),
  },
  test: {
    sms: false,
    render: () => ({ subject: 'MonKpa notifications work', text: 'This is a test from MonKpa. You will get reminders about your listings here.', url: '/account' }),
  },
};

export type Reach = { push: boolean; email: boolean; phone: boolean; smsSentLastDay: number; smsCap: number };

/**
 * Which channels to use. Push and email whenever the person has them; SMS only for templates
 * that allow it and while under the daily cap. Returns the channels, plus why SMS was not used
 * when it was allowed.
 */
export function chooseChannels(template: string, reach: Reach): { channels: Channel[]; smsBlocked: string | null } {
  const rule = TEMPLATES[template];
  if (!rule) throw new Error(`Unknown template ${template}`);
  const channels: Channel[] = [];
  if (reach.push) channels.push('push');
  if (reach.email) channels.push('email');
  let smsBlocked: string | null = null;
  if (rule.sms && reach.phone) {
    if (reach.smsSentLastDay >= reach.smsCap) smsBlocked = 'daily SMS cap reached';
    else channels.push('sms');
  }
  return { channels, smsBlocked };
}

/** When a message may go out: now, or 06:00 if it is quiet hours (Liberia = UTC). */
export function notBefore(now: Date, quietHours = true): Date {
  if (!quietHours) return now;
  const hour = now.getUTCHours();
  if (hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR) {
    const morning = new Date(now);
    morning.setUTCHours(QUIET_END_HOUR, 0, 0, 0);
    if (hour >= QUIET_START_HOUR) morning.setUTCDate(morning.getUTCDate() + 1);
    return morning;
  }
  return now;
}

/** After a failed attempt: when to try again, or null to give up (logged as failed). */
export function nextAttempt(attemptsSoFar: number, now: Date): Date | null {
  if (attemptsSoFar >= MAX_ATTEMPTS) return null;
  return new Date(now.getTime() + BACKOFF_MS[Math.min(attemptsSoFar - 1, BACKOFF_MS.length - 1)]);
}

/** A plain email body: the text, the link, and why they got it. */
export function emailBody(message: Message, webOrigin: string): string {
  const link = message.url ? (message.url.startsWith('http') ? message.url : `${webOrigin}${message.url}`) : null;
  return [message.text, link ? `\n${link}` : '', '\n\n—\nMonKpa · You get this because you have an account. Change what we send in Account → Notifications.'].join('');
}
