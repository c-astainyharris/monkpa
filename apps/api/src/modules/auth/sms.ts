import { authConfig } from './config.js';
import { sendSms, smsMode } from '../notify/providers.js';

/**
 * Delivery of sign-in codes. OTP_MODE=sms sends them through Orange Liberia's SMS API
 * (SMS_PROVIDER=orange, REQ-NOT-001); OTP_MODE=console prints them in the API terminal for
 * development. Codes go straight out (no queue, no quiet hours, not counted in the daily cap).
 * WhatsApp delivery is not connected yet, so a WhatsApp request is sent by SMS.
 */
export type Channel = 'sms' | 'whatsapp';

export interface CodeSender {
  send(phoneE164: string, code: string, channel: Channel): Promise<void>;
}

class ConsoleSender implements CodeSender {
  async send(phoneE164: string, code: string, channel: Channel) {
    console.log(`[otp] ${channel} code for ${phoneE164}: ${code}  (OTP_MODE=console, development only)`);
  }
}

class UnconfiguredSender implements CodeSender {
  async send(): Promise<void> {
    throw new Error('OTP_MODE=sms needs SMS_PROVIDER=orange with the ORANGE_* settings.');
  }
}

/** Orange SMS, with one quick retry: a code is useless if it arrives late. */
class OrangeCodeSender implements CodeSender {
  async send(phoneE164: string, code: string) {
    try {
      await sendSms(phoneE164, codeMessage(code));
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await sendSms(phoneE164, codeMessage(code));
    }
  }
}

let sender: CodeSender | null = null;

export function codeSender(): CodeSender {
  if (!sender) sender = authConfig().otpMode === 'console' ? new ConsoleSender() : smsMode() === 'orange' ? new OrangeCodeSender() : new UnconfiguredSender();
  return sender;
}

/** For tests and for wiring a real provider at start-up. */
export function setCodeSender(next: CodeSender) {
  sender = next;
}

/** The message text, kept short for one SMS segment. */
export const codeMessage = (code: string) => `${code} is your MonKpa code. It expires in 5 minutes. Never share it, even with MonKpa staff.`;
