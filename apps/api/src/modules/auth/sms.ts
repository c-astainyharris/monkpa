import { authConfig } from './config.js';

/**
 * Delivery of sign-in codes. The spec's provider is Orange Liberia's SMS API, with WhatsApp as
 * a fallback after 30 seconds. Only the development `console` sender exists so far: it prints
 * the code to the API terminal. A real provider is added by implementing CodeSender.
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
    throw new Error('OTP_MODE=sms but no SMS provider is configured yet.');
  }
}

let sender: CodeSender | null = null;

export function codeSender(): CodeSender {
  if (!sender) sender = authConfig().otpMode === 'console' ? new ConsoleSender() : new UnconfiguredSender();
  return sender;
}

/** For tests and for wiring a real provider at start-up. */
export function setCodeSender(next: CodeSender) {
  sender = next;
}

/** The message text, kept short for one SMS segment. */
export const codeMessage = (code: string) => `${code} is your MonKpa code. It expires in 5 minutes. Never share it, even with MonKpa staff.`;
