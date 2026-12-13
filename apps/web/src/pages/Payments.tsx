/**
 * Payments screens (off at launch): pay for a listing period (pay-to-post), my payments, and the
 * finance list for admins. The payer approves each charge on the phone (Orange Money or MTN
 * MoMo prompt); MonKpa never holds the money.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  getAdminPayments,
  getListingFeeQuote,
  getPayment,
  listMyPayments,
  payListingFee,
  reconcilePaymentsAdmin,
  refundPaymentAdmin,
  submitListing,
  testPaymentDecision,
  type AdminPayments,
  type ListingFeeQuote,
  type Payment,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { BackHeader, Page, StatusCard } from '../ui/Shell';
import { whenLabel } from '../ui/format';
import { loadConfig, useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const problem = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const PURPOSE: Record<string, string> = { listing_fee: 'Listing period', booking_deposit: 'Booking deposit', promotion: 'Featured listing' };
const STATUS: Record<Payment['status'], string> = { pending: 'Waiting for approval', succeeded: 'Paid', failed: 'Did not go through', cancelled: 'Cancelled', refunded: 'Refunded' };
const STATUS_TONE: Record<Payment['status'], string> = {
  pending: 'bg-light-surface-container-high text-light-on-surface',
  succeeded: 'bg-light-primary-container text-light-on-primary-container',
  failed: 'bg-light-error-container text-light-on-error-container',
  cancelled: 'bg-light-surface-container-high text-light-on-surface-variant',
  refunded: 'bg-light-surface-container-high text-light-on-surface-variant',
};
const PAYMENT_FEATURES = ['paid_listings', 'payments', 'promotions'];

/** True while any feature that takes payments is switched on. */
export function usePaymentsOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    loadConfig().then((config) => live && setOn(config.features.some((name) => PAYMENT_FEATURES.includes(name))));
    return () => {
      live = false;
    };
  }, []);
  return on;
}

function StatusPill({ status }: { status: Payment['status'] }) {
  return <span className={`px-gutter-xs py-0.5 rounded font-label text-label-sm ${STATUS_TONE[status]}`}>{STATUS[status]}</span>;
}

/** Pay for a listing's period, then (from the wizard) send it to review. */
export function PayListingPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const thenSubmit = params.get('then') === 'submit';
  const { user, loading } = useAuth();
  const on = useFeature('paid_listings');
  const navigate = useNavigate();
  const toast = useToast();
  const [quote, setQuote] = useState<ListingFeeQuote | null>(null);
  const [phone, setPhone] = useState('');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user && on) getListingFeeQuote(id).then(setQuote).catch((e) => setError(problem(e, 'The price could not load.')));
  }, [user, on, id]);

  const finish = useCallback(async () => {
    if (!thenSubmit) {
      toast('Payment received');
      navigate('/my-listings');
      return;
    }
    try {
      const result = await submitListing(id);
      toast(result.notices[0] ?? 'Sent for review');
    } catch (e) {
      toast(problem(e, 'Paid. Open the listing to send it for review.'));
    }
    navigate('/my-listings');
  }, [thenSubmit, id, navigate, toast]);

  // While the payer approves on the phone, ask every 3 seconds.
  useEffect(() => {
    if (!payment || payment.status !== 'pending') return;
    const timer = window.setInterval(() => {
      getPayment(payment.id)
        .then((result) => setPayment(result.payment))
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [payment]);
  useEffect(() => {
    if (payment?.status === 'succeeded') void finish();
  }, [payment?.status, finish]);

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/my-listings/${id}/pay`} replace />;

  const pay = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await payListingFee(id, phone);
      setPayment(result.payment);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'payments.already_pending' && e.data?.payment) setPayment(e.data.payment as Payment);
      else setError(problem(e, 'The payment could not start.'));
    } finally {
      setBusy(false);
    }
  };
  const decide = async (approve: boolean) => {
    if (!payment) return;
    try {
      setPayment((await testPaymentDecision(payment.id, approve)).payment);
    } catch (e) {
      setError(problem(e, 'Not saved.'));
    }
  };

  return (
    <Page bottom={0}>
      <BackHeader title="Pay to post" fallback="/my-listings" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {!on && <StatusCard icon="payments" title="Listing is free">Posting a listing is free right now.</StatusCard>}
        {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
        {on && quote && (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm" data-fee-quote>
            <h2 className="font-title text-title-lg text-light-on-surface">{quote.listing.title}</h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              {quote.listing.category} · <strong className="text-light-on-surface">{quote.amountLabel}</strong> for {quote.days} days
            </p>
            {quote.paidUntil && <p className="font-body text-body-sm text-light-on-surface-variant">Paid until {new Date(quote.paidUntil).toLocaleDateString()}. Paying again adds {quote.days} days after that.</p>}
            <p className="font-body text-body-sm text-light-on-surface-variant">Verification stays free. Paid listings show first in “Most relevant”, marked “Paid listing”. The badge is never for sale.</p>
            {!quote.provider.available && <p role="alert" className="font-body text-body-sm text-light-error">{quote.provider.label} is not connected yet.</p>}
          </section>
        )}
        {on && quote && !payment && (
          <form onSubmit={(event) => void pay(event)} className="flex flex-col gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">Orange Money or MTN MoMo number</span>
              <input name="payPhone" type="tel" inputMode="tel" placeholder="077 123 4567" value={phone} onChange={(event) => setPhone(event.target.value)} className="min-h-[48px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-lg" />
            </label>
            <button type="submit" disabled={busy || !quote.provider.available} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">
              Pay {quote.amountLabel}
            </button>
          </form>
        )}
        {payment && (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm" data-payment={payment.id} aria-live="polite">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-title text-title-md text-light-on-surface">{payment.amountLabel}</span>
              <StatusPill status={payment.status} />
            </div>
            {payment.status === 'pending' && <p className="font-body text-body-md text-light-on-surface">Approve the payment on your phone. This page updates by itself.</p>}
            {payment.status === 'failed' || payment.status === 'cancelled' ? (
              <>
                <p className="font-body text-body-md text-light-error">{payment.failureReason}</p>
                <button type="button" onClick={() => setPayment(null)} className="min-h-[44px] rounded border border-light-outline font-label text-label-md">
                  Try again
                </button>
              </>
            ) : null}
            {payment.status === 'pending' && payment.provider === 'test' && (
              <div className="flex flex-col gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low" data-test-provider>
                <span className="font-body text-body-sm text-light-on-surface-variant">Test payments: no real money moves. Act as the phone:</span>
                <div className="flex gap-gutter-xs">
                  <button type="button" onClick={() => void decide(true)} className="min-h-[40px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Approve on phone</button>
                  <button type="button" onClick={() => void decide(false)} className="min-h-[40px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Decline</button>
                </div>
              </div>
            )}
          </section>
        )}
        <p className="font-body text-body-sm text-light-on-surface-variant flex gap-gutter-xs">
          <Icon name="payments" className="text-[18px]" /> MonKpa never asks you to send money to a person. Pay only on this page.
        </p>
      </main>
    </Page>
  );
}

/** My payments: every charge, with its state. */
export function MyPaymentsPage() {
  const { user, loading } = useAuth();
  const on = usePaymentsOn();
  const disputesOn = useFeature('disputes');
  const [items, setItems] = useState<Payment[] | null>(null);
  useEffect(() => {
    if (user && on) listMyPayments().then((result) => setItems(result.items)).catch(() => setItems([]));
  }, [user, on]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/account/payments" replace />;
  return (
    <Page bottom={0}>
      <BackHeader title="Payments" fallback="/account" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-sm">
        {!on && <StatusCard icon="payments" title="No payments">MonKpa is free right now.</StatusCard>}
        {on && items?.length === 0 && <StatusCard icon="payments" title="No payments yet" />}
        <ul className="flex flex-col gap-gutter-xs" data-my-payments>
          {items?.map((item) => (
            <li key={item.id} className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-gutter-sm">
              <span className="flex flex-col">
                <span className="font-label text-label-md text-light-on-surface">{PURPOSE[item.purpose] ?? item.purpose} · {item.amountLabel}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">{whenLabel(item.createdAt)}{item.failureReason && item.status !== 'succeeded' ? ` · ${item.failureReason}` : ''}</span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <StatusPill status={item.status} />
                {disputesOn && ['succeeded', 'refunded'].includes(item.status) && <Link to={`/disputes/new?paymentId=${item.id}`} className="font-label text-label-sm text-light-primary">Dispute</Link>}
              </span>
            </li>
          ))}
        </ul>
        <Link to="/my-listings" className="font-label text-label-md text-light-primary">My listings</Link>
      </main>
    </Page>
  );
}

/** Finance: payments, ledger totals, refunds, reconciliation (super admin and admin). */
export function PaymentsAdminSection() {
  const on = usePaymentsOn();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [data, setData] = useState<AdminPayments | null>(null);
  const [hidden, setHidden] = useState(false);
  const load = useCallback(() => {
    getAdminPayments(status)
      .then(setData)
      .catch(() => setHidden(true));
  }, [status]);
  useEffect(() => {
    if (on) load();
  }, [on, load]);
  if (!on || hidden) return null;

  const refund = async (item: AdminPayments['items'][number]) => {
    const note = window.prompt(`Refund ${item.amountLabel} to ${item.phone}? Say why (kept in the audit log).`);
    if (!note || note.trim().length < 3) return;
    try {
      await refundPaymentAdmin(item.id, note.trim());
      toast('Refunded');
      load();
    } catch (e) {
      toast(problem(e, 'Not refunded.'));
    }
  };
  const reconcile = async () => {
    try {
      const result = await reconcilePaymentsAdmin();
      toast(`Checked ${result.checked}: ${result.settled} settled, ${result.expired} cancelled`);
      load();
    } catch (e) {
      toast(problem(e, 'Not run.'));
    }
  };
  const sum = (kind: string, payee: string) =>
    (data?.totals ?? []).filter((row) => row.kind === kind && row.payee === payee).map((row) => `${row.currency} ${(Number(row.amountMinor) / 100).toFixed(2)}`).join(' · ') || '0';

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Payments">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Payments</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">
            Provider: {data?.provider.label ?? '…'}{data && !data.provider.available ? ' (not connected)' : ''}. Fees received: {sum('charge', 'monkpa')}. Refunded: {sum('refund', 'monkpa')}. Deposits passed to owners: {sum('charge', 'owner')}.
          </span>
        </div>
        <div className="flex gap-gutter-xs items-center">
          <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value)} className="min-h-[36px] rounded border border-light-outline px-gutter-xs font-body text-body-sm">
            <option value="">All</option>
            {Object.entries(STATUS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <button type="button" onClick={() => void reconcile()} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Check pending now</button>
        </div>
      </div>
      <div className="p-gutter-md overflow-x-auto">
        {data?.items.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No payments.</p>}
        {data && data.items.length > 0 && (
          <table className="w-full text-left font-body text-body-sm">
            <thead>
              <tr className="text-light-on-surface-variant">
                <th className="py-1 pr-gutter-sm">When</th>
                <th className="py-1 pr-gutter-sm">Payer</th>
                <th className="py-1 pr-gutter-sm">For</th>
                <th className="py-1 pr-gutter-sm">Amount</th>
                <th className="py-1 pr-gutter-sm">State</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id} data-admin-payment={item.id} className="border-t border-light-outline-variant">
                  <td className="py-1 pr-gutter-sm">{whenLabel(item.createdAt)}</td>
                  <td className="py-1 pr-gutter-sm">{item.payer} <span className="text-light-on-surface-variant">{item.phone}</span></td>
                  <td className="py-1 pr-gutter-sm">{PURPOSE[item.purpose] ?? item.purpose}{item.payee === 'owner' ? ' (to owner)' : ''}</td>
                  <td className="py-1 pr-gutter-sm">{item.amountLabel}</td>
                  <td className="py-1 pr-gutter-sm"><StatusPill status={item.status} /></td>
                  <td className="py-1">
                    {item.status === 'succeeded' && (
                      <button type="button" onClick={() => void refund(item)} className="min-h-[32px] px-gutter-xs rounded border border-light-outline font-label text-label-sm">Refund</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
