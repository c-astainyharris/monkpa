/**
 * Booking screens (feature.booking; off at launch): ask a hotel or guest house for dates, my
 * bookings and requests for my places, and one booking with its next step. With payments on, an
 * accepted request is held by a deposit paid on the phone straight to the owner's number.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  answerBooking,
  cancelBooking,
  getBooking,
  getListing,
  getPayment,
  listBookings,
  payBookingDeposit,
  requestBooking,
  testPaymentDecision,
  type Booking,
  type Listing,
  type Payment,
  type PaymentProviderInfo,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { BackHeader, Page, SafetyAlert, StatusCard } from '../ui/Shell';
import { priceLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const problem = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const STATUS: Record<Booking['status'], string> = {
  requested: 'Waiting for the owner',
  accepted: 'Accepted: deposit due',
  confirmed: 'Confirmed',
  declined: 'Not accepted',
  cancelled: 'Cancelled',
  expired: 'Lapsed',
};
const today = (plus = 0) => new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);
const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Off() {
  return (
    <Page bottom={0}>
      <BackHeader title="Bookings" fallback="/" />
      <main className="flex-1 px-gutter-md py-gutter-md">
        <StatusCard icon="calendar_month" title="Booking is not open yet">Call the hotel or guest house to ask about rooms.</StatusCard>
      </main>
    </Page>
  );
}

/** Ask for dates. */
export function BookPage() {
  const { listingId = '' } = useParams();
  const { user, loading } = useAuth();
  const on = useFeature('booking');
  const navigate = useNavigate();
  const [listing, setListing] = useState<Listing | null>(null);
  const [checkIn, setCheckIn] = useState(today(1));
  const [checkOut, setCheckOut] = useState(today(2));
  const [guests, setGuests] = useState(1);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getListing(listingId).then((result) => setListing(result.item)).catch(() => setError('This place could not load.'));
  }, [listingId]);
  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/book/${listingId}`} replace />;
  if (!on) return <Off />;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await requestBooking({ listingId, checkIn, checkOut, guests, ...(note.trim() ? { note: note.trim() } : {}) });
      navigate(`/bookings/${result.booking.id}`, { replace: true });
    } catch (e) {
      setError(problem(e, 'The request was not sent.'));
    } finally {
      setBusy(false);
    }
  };
  const field = 'min-h-[48px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-lg';
  return (
    <Page bottom={0}>
      <BackHeader title="Request to book" fallback={`/listing/${listingId}`} />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {listing && (
          <p className="font-title text-title-lg text-light-on-surface">
            {listing.title} <span className="block font-body text-body-md text-light-on-surface-variant">{priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod)}</span>
          </p>
        )}
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-gutter-sm" data-book-form>
          <div className="grid grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Check-in</span>
              <input name="checkIn" type="date" min={today()} value={checkIn} onChange={(event) => setCheckIn(event.target.value)} className={field} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Check-out</span>
              <input name="checkOut" type="date" min={checkIn} value={checkOut} onChange={(event) => setCheckOut(event.target.value)} className={field} />
            </label>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">Guests</span>
            <input name="guests" type="number" min={1} max={20} value={guests} onChange={(event) => setGuests(Number(event.target.value) || 1)} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">Note for the owner (optional)</span>
            <textarea name="bookingNote" maxLength={500} rows={3} value={note} onChange={(event) => setNote(event.target.value)} className="p-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md" />
          </label>
          {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
          <button type="submit" disabled={busy} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">
            Send request
          </button>
          <p className="font-body text-body-sm text-light-on-surface-variant">The owner answers within a day. Nothing is paid until the owner accepts.</p>
        </form>
      </main>
    </Page>
  );
}

function Card({ item }: { item: Booking }) {
  return (
    <Link to={`/bookings/${item.id}`} data-booking-card={item.id} className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest flex items-center gap-gutter-sm">
      <span className="w-14 h-14 rounded overflow-hidden bg-light-surface-container-high shrink-0">{item.listing?.coverUrl && <img src={item.listing.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
      <span className="flex flex-col min-w-0 flex-1">
        <span className="font-title text-title-md text-light-on-surface truncate">{item.listing?.title ?? 'A listing'}</span>
        <span className="font-body text-body-sm text-light-on-surface-variant">
          {fmt(item.checkIn)} – {fmt(item.checkOut)} · {item.guests} guest{item.guests > 1 ? 's' : ''}
          {item.role === 'owner' ? ` · ${item.guest.name}` : ''}
        </span>
      </span>
      <span className="font-label text-label-sm text-light-on-surface-variant text-right">{STATUS[item.status]}</span>
    </Link>
  );
}

/** My trips, and requests for my places. */
export function BookingsPage() {
  const { user, loading } = useAuth();
  const on = useFeature('booking');
  const [params, setParams] = useSearchParams();
  const as = params.get('as') === 'owner' ? 'owner' : 'guest';
  const [items, setItems] = useState<Booking[] | null>(null);
  useEffect(() => {
    if (!user || !on) return;
    setItems(null);
    listBookings(as).then((result) => setItems(result.items)).catch(() => setItems([]));
  }, [user, on, as]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/bookings" replace />;
  if (!on) return <Off />;
  return (
    <Page bottom={0}>
      <BackHeader title="Bookings" fallback="/account" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex gap-gutter-xs" role="tablist">
          {(['guest', 'owner'] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={as === key} onClick={() => setParams(key === 'owner' ? { as: 'owner' } : {})} className={`min-h-[40px] px-gutter-sm rounded font-label text-label-md ${as === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}>
              {key === 'guest' ? 'My trips' : 'Requests for my places'}
            </button>
          ))}
        </div>
        {items === null && <p className="font-body text-body-sm text-light-on-surface-variant">Loading…</p>}
        {items?.length === 0 && <StatusCard icon="calendar_month" title={as === 'guest' ? 'No bookings yet' : 'No requests yet'} />}
        <div className="flex flex-col gap-gutter-xs">{items?.map((item) => <Card key={item.id} item={item} />)}</div>
      </main>
    </Page>
  );
}

/** Pay the deposit on the phone (test provider: approve here). */
function DepositBox({ booking, provider, onPaid }: { booking: Booking; provider: PaymentProviderInfo | null; onPaid: () => void }) {
  // The signed-in number is shown masked, so the payer types the mobile-money number.
  const [phone, setPhone] = useState('');
  const [payment, setPayment] = useState<Payment | null>(booking.payment?.status === 'pending' ? booking.payment : null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!payment || payment.status !== 'pending') return;
    const timer = window.setInterval(() => getPayment(payment.id).then((result) => setPayment(result.payment)).catch(() => undefined), 3000);
    return () => window.clearInterval(timer);
  }, [payment]);
  useEffect(() => {
    if (payment?.status === 'succeeded') onPaid();
  }, [payment?.status, onPaid]);
  const pay = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      setPayment((await payBookingDeposit(booking.id, phone)).payment);
    } catch (e) {
      if (e instanceof ApiError && e.data?.payment) setPayment(e.data.payment as Payment);
      else setError(problem(e, 'The payment could not start.'));
    }
  };
  return (
    <section className="p-gutter-md rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-sm" data-deposit>
      <h2 className="font-title text-title-md">Pay the {booking.deposit.label} deposit</h2>
      <p className="font-body text-body-sm text-light-on-surface-variant">It goes straight to the owner's mobile-money number. Pay by {new Date(booking.dueAt).toLocaleString()} or the booking lapses.</p>
      {!payment || payment.status === 'failed' || payment.status === 'cancelled' ? (
        <form onSubmit={(event) => void pay(event)} className="flex flex-col gap-gutter-xs">
          {payment?.failureReason && <p role="alert" className="font-body text-body-sm text-light-error">{payment.failureReason}</p>}
          <input name="payPhone" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} aria-label="Orange Money or MTN MoMo number" placeholder="Orange Money or MTN MoMo number" className="min-h-[48px] px-gutter-sm rounded border border-light-outline font-body text-body-lg" />
          <button type="submit" disabled={provider?.available === false} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">Pay {booking.deposit.label}</button>
        </form>
      ) : (
        <p className="font-body text-body-md" aria-live="polite">{payment.status === 'pending' ? 'Approve the payment on your phone. This page updates by itself.' : 'Paid.'}</p>
      )}
      {payment?.status === 'pending' && payment.provider === 'test' && (
        <div className="flex gap-gutter-xs" data-test-provider>
          <button type="button" onClick={() => void testPaymentDecision(payment.id, true).then((result) => setPayment(result.payment))} className="min-h-[40px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Approve on phone (test)</button>
          <button type="button" onClick={() => void testPaymentDecision(payment.id, false).then((result) => setPayment(result.payment))} className="min-h-[40px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Decline</button>
        </div>
      )}
      {error && <p role="alert" className="font-body text-body-sm text-light-error">{error}</p>}
    </section>
  );
}

/** One booking and its next step. */
export function BookingPage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const on = useFeature('booking');
  const disputesOn = useFeature('disputes');
  const toast = useToast();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [provider, setProvider] = useState<PaymentProviderInfo | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const reload = useCallback(() => {
    getBooking(id)
      .then((result) => {
        setBooking(result.booking);
        setProvider(result.provider);
      })
      .catch((e) => setError(problem(e, 'This booking could not load.')));
  }, [id]);
  useEffect(() => {
    if (user && on) reload();
  }, [user, on, reload]);
  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/bookings/${id}`} replace />;
  if (!on) return <Off />;
  const act = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      toast(done);
      setNote('');
      reload();
    } catch (e) {
      toast(problem(e, 'That did not work.'));
    }
  };
  const b = booking;
  const other = b?.role === 'owner' ? b.guest : b?.owner;
  return (
    <Page bottom={0}>
      <BackHeader title="Booking" fallback={b?.role === 'owner' ? '/bookings?as=owner' : '/bookings'} />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {error && <StatusCard icon="error" title="Booking could not load">{error}</StatusCard>}
        {b && (
          <>
            <section className="p-gutter-md rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-xs" data-booking={b.id} data-status={b.status}>
              <span className="font-label text-label-md text-light-primary">{STATUS[b.status]}</span>
              <Link to={`/listing/${b.listing?.id}`} className="font-title text-title-lg text-light-on-surface">{b.listing?.title}</Link>
              <span className="font-body text-body-md">
                <Icon name="calendar_month" className="text-[18px] align-[-3px]" /> {fmt(b.checkIn)} – {fmt(b.checkOut)} · {b.nights} night{b.nights > 1 ? 's' : ''} · {b.guests} guest{b.guests > 1 ? 's' : ''}
              </span>
              {Number(b.deposit.amountMinor) > 0 && <span className="font-body text-body-sm text-light-on-surface-variant">Deposit {b.deposit.label}{b.payment?.status === 'succeeded' ? ' · paid' : b.payment?.status === 'refunded' ? ' · refunded' : ''}</span>}
              {b.note && <p className="font-body text-body-sm">Guest note: “{b.note}”</p>}
              {b.ownerNote && <p className="font-body text-body-sm">Owner: “{b.ownerNote}”</p>}
              {b.cancelReason && <p className="font-body text-body-sm">Cancelled by the {b.cancelledBy}: “{b.cancelReason}”</p>}
              {other && (
                <p className="font-body text-body-md">
                  {b.role === 'owner' ? 'Guest' : 'Owner'}: {other.name}
                  {other.phone ? (
                    <a href={`tel:${other.phone}`} className="ml-gutter-xs font-label text-label-md text-light-primary">{other.phone}</a>
                  ) : (
                    <span className="block font-body text-body-sm text-light-on-surface-variant">Numbers are shared once the owner accepts.</span>
                  )}
                </p>
              )}
            </section>
            {b.role === 'owner' && b.status === 'requested' && (
              <section className="flex flex-col gap-gutter-xs">
                <textarea name="ownerNote" rows={2} maxLength={500} placeholder="Note to the guest (optional)" value={note} onChange={(event) => setNote(event.target.value)} className="p-gutter-sm rounded border border-light-outline font-body text-body-md" />
                <div className="grid grid-cols-2 gap-gutter-xs">
                  <button type="button" onClick={() => void act(() => answerBooking(b.id, 'accept', note.trim() || undefined), 'Accepted')} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg">Accept</button>
                  <button type="button" onClick={() => void act(() => answerBooking(b.id, 'decline', note.trim() || undefined), 'Declined')} className="min-h-[48px] rounded border border-light-outline font-label text-label-lg">Decline</button>
                </div>
              </section>
            )}
            {b.role === 'guest' && b.status === 'accepted' && <DepositBox booking={b} provider={provider} onPaid={reload} />}
            {((b.role === 'guest' && ['requested', 'accepted', 'confirmed'].includes(b.status)) || (b.role === 'owner' && ['accepted', 'confirmed'].includes(b.status))) && (
              <details className="rounded border border-light-outline-variant p-gutter-sm">
                <summary className="font-label text-label-md text-light-error cursor-pointer">Cancel this booking</summary>
                <div className="flex flex-col gap-gutter-xs pt-gutter-xs">
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {b.role === 'owner' ? 'The guest gets any deposit back.' : 'A paid deposit comes back if you cancel at least 48 hours before check-in.'}
                  </p>
                  <textarea name="cancelNote" rows={2} maxLength={500} placeholder={b.role === 'owner' ? 'Why (the guest sees this)' : 'Why (optional)'} value={note} onChange={(event) => setNote(event.target.value)} className="p-gutter-sm rounded border border-light-outline font-body text-body-md" />
                  <button type="button" onClick={() => void act(() => cancelBooking(b.id, note.trim() || undefined), 'Cancelled')} className="min-h-[44px] rounded bg-light-error text-light-on-error font-label text-label-md">Cancel booking</button>
                </div>
              </details>
            )}
            {disputesOn && ['confirmed', 'cancelled'].includes(b.status) && b.role !== 'staff' && (
              <Link to={`/disputes/new?bookingId=${b.id}`} data-open-dispute className="self-start font-label text-label-md text-light-primary min-h-[36px] inline-flex items-center">
                Something went wrong? Open a dispute
              </Link>
            )}
            <SafetyAlert>Pay deposits only on this page. MonKpa never asks you to send money to a person.</SafetyAlert>
          </>
        )}
      </main>
    </Page>
  );
}
