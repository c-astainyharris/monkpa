/** Pay on the phone: number, then wait for the Orange Money / MTN MoMo prompt (test: approve here). */
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, getPayment, testPaymentDecision, type Payment } from '../api';

export function PayBox({ amountLabel, start, onPaid, disabled = false }: { amountLabel: string; start: (phone: string) => Promise<Payment>; onPaid: (payment: Payment) => void; disabled?: boolean }) {
  const [phone, setPhone] = useState('');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!payment || payment.status !== 'pending') return;
    const timer = window.setInterval(() => getPayment(payment.id).then((result) => setPayment(result.payment)).catch(() => undefined), 3000);
    return () => window.clearInterval(timer);
  }, [payment]);
  useEffect(() => {
    if (payment?.status === 'succeeded') onPaid(payment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.status]);
  const pay = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      setPayment(await start(phone));
    } catch (e) {
      if (e instanceof ApiError && e.data?.payment) setPayment(e.data.payment as Payment);
      else setError(e instanceof ApiError ? e.message : 'The payment could not start.');
    }
  };
  const decide = (approve: boolean) => payment && void testPaymentDecision(payment.id, approve).then((result) => setPayment(result.payment)).catch(() => setError('Not saved.'));
  return (
    <div className="flex flex-col gap-gutter-xs" data-paybox>
      {!payment || payment.status === 'failed' || payment.status === 'cancelled' ? (
        <form onSubmit={(event) => void pay(event)} className="flex flex-col gap-gutter-xs">
          {payment?.failureReason && <p role="alert" className="font-body text-body-sm text-light-error">{payment.failureReason}</p>}
          <input name="payPhone" type="tel" inputMode="tel" placeholder="Orange Money or MTN MoMo number" aria-label="Orange Money or MTN MoMo number" value={phone} onChange={(event) => setPhone(event.target.value)} className="min-h-[48px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-lg" />
          <button type="submit" disabled={disabled} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">Pay {amountLabel}</button>
        </form>
      ) : (
        <p className="font-body text-body-md" aria-live="polite">{payment.status === 'pending' ? 'Approve the payment on your phone. This page updates by itself.' : 'Paid.'}</p>
      )}
      {payment?.status === 'pending' && payment.provider === 'test' && (
        <div className="flex gap-gutter-xs" data-test-provider>
          <button type="button" onClick={() => decide(true)} className="min-h-[40px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Approve on phone (test)</button>
          <button type="button" onClick={() => decide(false)} className="min-h-[40px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Decline</button>
        </div>
      )}
      {error && <p role="alert" className="font-body text-body-sm text-light-error">{error}</p>}
    </div>
  );
}
