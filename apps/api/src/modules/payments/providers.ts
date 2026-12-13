/**
 * Mobile-money providers behind one adapter (spec: "Payment is by Orange Money or MTN MoMo
 * through a pass-through provider, so MonKpa never holds a renter's money").
 *
 * The flow is the same for every provider: MonKpa asks the provider to charge a number; the
 * payer approves on the phone (USSD prompt); the provider tells MonKpa the outcome by a signed
 * callback, and MonKpa can also ask for the status (reconciliation). Money for the owner
 * (booking deposits) is paid to the owner's number by the provider; MonKpa records it but never
 * holds it.
 *
 * PAYMENT_PROVIDER picks the adapter: "test" (default) or "orange_money" / "mtn_momo". The live
 * adapters need the merchant keys from a signed merchant agreement; until then they report
 * themselves unavailable and no payment can start.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export type ProviderStatus = 'pending' | 'succeeded' | 'failed';
export type ChargeRequest = { paymentId: string; amountMinor: number; currency: 'USD' | 'LRD'; phoneE164: string; description: string; payeePhone?: string | null };
export type ChargeResult = { providerRef: string; status: ProviderStatus; failureReason?: string };
export type CallbackResult = { providerRef: string; status: ProviderStatus; failureReason?: string };

export interface PaymentProvider {
  readonly key: string;
  readonly label: string;
  /** False when the provider cannot take payments (no merchant keys). */
  available(): boolean;
  charge(request: ChargeRequest): Promise<ChargeResult>;
  status(providerRef: string): Promise<{ status: ProviderStatus; failureReason?: string }>;
  refund(providerRef: string, amountMinor: number): Promise<{ ok: boolean; failureReason?: string }>;
  /** Check a callback's signature and read it; null when the signature is wrong. */
  readCallback(headers: Record<string, string | string[] | undefined>, rawBody: string): CallbackResult | null;
}

export const signBody = (secret: string, rawBody: string) => createHmac('sha256', secret).update(rawBody).digest('hex');

function signatureOk(secret: string, rawBody: string, given: string | string[] | undefined): boolean {
  if (typeof given !== 'string' || !/^[0-9a-f]{64}$/i.test(given)) return false;
  const want = Buffer.from(signBody(secret, rawBody), 'hex');
  const got = Buffer.from(given, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * Test provider: no real money moves. A charge waits for "approval on the phone", which tests and
 * the development screen give through /payments/test/:id/approve or /decline (or a signed
 * callback). Numbers ending in 0000 are declined at once ("Not enough money in the wallet").
 */
export class TestProvider implements PaymentProvider {
  readonly key = 'test';
  readonly label = 'Test mobile money (no real money)';
  private readonly outcomes = new Map<string, { status: ProviderStatus; failureReason?: string }>();
  constructor(private readonly secret: string) {}
  available() { return true; }
  async charge(request: ChargeRequest): Promise<ChargeResult> {
    const providerRef = `test_${randomUUID()}`;
    if (request.phoneE164.endsWith('0000')) {
      const outcome = { status: 'failed' as const, failureReason: 'Not enough money in the wallet.' };
      this.outcomes.set(providerRef, outcome);
      return { providerRef, ...outcome };
    }
    this.outcomes.set(providerRef, { status: 'pending' });
    return { providerRef, status: 'pending' };
  }
  /** What the payer did on the phone (test only). */
  decide(providerRef: string, approve: boolean) {
    this.outcomes.set(providerRef, approve ? { status: 'succeeded' } : { status: 'failed', failureReason: 'The payer declined on the phone.' });
  }
  async status(providerRef: string) { return this.outcomes.get(providerRef) ?? { status: 'pending' as const }; }
  async refund() { return { ok: true }; }
  readCallback(headers: Record<string, string | string[] | undefined>, rawBody: string): CallbackResult | null {
    if (!signatureOk(this.secret, rawBody, headers['x-monkpa-signature'])) return null;
    try {
      const body = JSON.parse(rawBody) as { providerRef?: unknown; status?: unknown; failureReason?: unknown };
      if (typeof body.providerRef !== 'string' || !['pending', 'succeeded', 'failed'].includes(String(body.status))) return null;
      return { providerRef: body.providerRef, status: body.status as ProviderStatus, failureReason: typeof body.failureReason === 'string' ? body.failureReason.slice(0, 200) : undefined };
    } catch {
      return null;
    }
  }
}

/**
 * Orange Money and MTN MoMo: the place for the live connection once a merchant agreement gives
 * keys. Until then they say they are unavailable, so no payment can be started with them.
 */
class NotConnectedProvider implements PaymentProvider {
  constructor(readonly key: string, readonly label: string) {}
  available() { return false; }
  private refuse(): never { throw new Error(`${this.label} is not connected yet (no merchant keys).`); }
  async charge(): Promise<ChargeResult> { return this.refuse(); }
  async status(): Promise<{ status: ProviderStatus }> { return this.refuse(); }
  async refund(): Promise<{ ok: boolean }> { return this.refuse(); }
  readCallback() { return null; }
}

let current: PaymentProvider | null = null;

export function paymentProvider(): PaymentProvider {
  if (current) return current;
  const key = (process.env.PAYMENT_PROVIDER ?? 'test').trim();
  const secret = process.env.PAYMENT_WEBHOOK_SECRET ?? 'monkpa-test-payments';
  if (key === 'orange_money') current = new NotConnectedProvider('orange_money', 'Orange Money');
  else if (key === 'mtn_momo') current = new NotConnectedProvider('mtn_momo', 'MTN MoMo');
  // The test provider lets a payer approve their own charge, so production refuses it unless a
  // staging deployment says otherwise.
  else if (process.env.NODE_ENV === 'production' && process.env.PAYMENT_ALLOW_TEST !== 'true') current = new NotConnectedProvider('test', 'Test payments (not allowed in production)');
  else current = new TestProvider(secret);
  return current;
}
