/**
 * Dispute resolution centre (feature.disputes; off at launch): open a case about a booking or a
 * payment, talk it through, and see MonKpa's decision. Staff decide in the admin area.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  DISPUTE_REASONS,
  decideDispute,
  getAdminDisputes,
  getDispute,
  listDisputes,
  openDispute,
  postDisputeMessage,
  staffDisputeMessage,
  withdrawDispute,
  type Dispute,
} from '../api';
import { useAuth } from '../auth';
import { BackHeader, Page, StatusCard } from '../ui/Shell';
import { whenLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const problem = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const STATUS: Record<Dispute['status'], string> = { awaiting_response: 'Waiting for the other side', under_review: 'MonKpa is reviewing', resolved: 'Decided', withdrawn: 'Withdrawn' };
const OUTCOME: Record<string, string> = { refund: 'Refund', no_refund: 'No refund', settled_outside: 'Settled between you' };

function Off() {
  return (
    <Page bottom={0}>
      <BackHeader title="Disputes" fallback="/account" />
      <main className="flex-1 px-gutter-md py-gutter-md">
        <StatusCard icon="gavel" title="The disputes centre is not open yet">Write to MonKpa from the Feedback page.</StatusCard>
      </main>
    </Page>
  );
}

export function OpenDisputePage() {
  const { user, loading } = useAuth();
  const on = useFeature('disputes');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [reason, setReason] = useState('not_as_listed');
  const [wants, setWants] = useState('refund');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/disputes" replace />;
  if (!on) return <Off />;
  const bookingId = params.get('bookingId') ?? undefined;
  const paymentId = params.get('paymentId') ?? undefined;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      const result = await openDispute({ bookingId, paymentId, reason, wants, description });
      navigate(`/disputes/${result.dispute.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.data?.disputeId) navigate(`/disputes/${e.data.disputeId}`, { replace: true });
      else setError(problem(e, 'Not sent.'));
    }
  };
  return (
    <Page bottom={0}>
      <BackHeader title="Report a problem" fallback="/disputes" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md">
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-gutter-sm" data-dispute-form>
          <p className="font-body text-body-md">About this {bookingId ? 'booking' : 'payment'}. The other side answers within 3 days, then MonKpa decides within 5 days.</p>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">What went wrong</span>
            <select name="reason" value={reason} onChange={(event) => setReason(event.target.value)} className="min-h-[48px] px-gutter-sm rounded border border-light-outline font-body text-body-md">
              {DISPUTE_REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">What you are asking for</span>
            <select name="wants" value={wants} onChange={(event) => setWants(event.target.value)} className="min-h-[48px] px-gutter-sm rounded border border-light-outline font-body text-body-md">
              <option value="refund">My money back</option>
              <option value="partial_refund">Part of my money back</option>
              <option value="other">Something else</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">What happened (at least 20 characters)</span>
            <textarea name="description" rows={5} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} className="p-gutter-sm rounded border border-light-outline font-body text-body-md" />
          </label>
          {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
          <button type="submit" className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg">Open dispute</button>
        </form>
      </main>
    </Page>
  );
}

export function DisputesPage() {
  const { user, loading } = useAuth();
  const on = useFeature('disputes');
  const [items, setItems] = useState<Dispute[] | null>(null);
  useEffect(() => {
    if (user && on) listDisputes().then((result) => setItems(result.items)).catch(() => setItems([]));
  }, [user, on]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/disputes" replace />;
  if (!on) return <Off />;
  return (
    <Page bottom={0}>
      <BackHeader title="Disputes" fallback="/account" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-xs">
        {items?.length === 0 && <StatusCard icon="gavel" title="No disputes">Open one from a booking or a payment if something went wrong.</StatusCard>}
        {items?.map((item) => (
          <Link key={item.id} to={`/disputes/${item.id}`} data-dispute-card={item.id} className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest flex justify-between gap-gutter-sm">
            <span className="flex flex-col">
              <span className="font-label text-label-md">{item.reasonLabel}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">{item.listing?.title ?? (item.booking ? 'Booking' : 'Payment')} · {whenLabel(item.createdAt)}</span>
            </span>
            <span className="font-label text-label-sm text-light-on-surface-variant">{STATUS[item.status]}</span>
          </Link>
        ))}
      </main>
    </Page>
  );
}

function Thread({ dispute }: { dispute: Dispute }) {
  return (
    <ol className="flex flex-col gap-gutter-xs" data-dispute-thread>
      <li className="p-gutter-sm rounded bg-light-surface-container-low font-body text-body-md">
        <span className="font-label text-label-sm block">{dispute.opener.name} opened this: {dispute.reasonLabel}</span>
        {dispute.description}
      </li>
      {dispute.messages.map((m) => (
        <li key={m.id} className={`p-gutter-sm rounded font-body text-body-md ${m.side === 'staff' ? 'bg-light-primary-container text-light-on-primary-container' : 'bg-light-surface-container-low'}`}>
          <span className="font-label text-label-sm block">{m.author} · {whenLabel(m.at)}</span>
          {m.body}
        </li>
      ))}
    </ol>
  );
}

export function DisputePage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const on = useFeature('disputes');
  const toast = useToast();
  const [dispute, setDispute] = useState<Dispute | null>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => getDispute(id).then((result) => setDispute(result.dispute)).catch((e) => setError(problem(e, 'Not found.'))), [id]);
  useEffect(() => {
    if (user && on) void load();
  }, [user, on, load]);
  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/disputes/${id}`} replace />;
  if (!on) return <Off />;
  const open = dispute && ['awaiting_response', 'under_review'].includes(dispute.status);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    try {
      setDispute((await postDisputeMessage(id, body)).dispute);
      setBody('');
    } catch (e) {
      toast(problem(e, 'Not sent.'));
    }
  };
  return (
    <Page bottom={0}>
      <BackHeader title="Dispute" fallback="/disputes" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-sm">
        {error && <StatusCard icon="error" title="Dispute could not load">{error}</StatusCard>}
        {dispute && (
          <>
            <section className="p-gutter-md rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-1" data-dispute={dispute.id} data-status={dispute.status}>
              <span className="font-label text-label-md text-light-primary">{STATUS[dispute.status]}</span>
              <span className="font-title text-title-md">{dispute.listing?.title ?? 'Payment'}</span>
              {dispute.payment && <span className="font-body text-body-sm text-light-on-surface-variant">Payment {dispute.payment.amountLabel} · {dispute.payment.status}</span>}
              {dispute.status === 'awaiting_response' && <span className="font-body text-body-sm">{dispute.role === 'other' ? 'Please answer' : `${dispute.other.name} has`} until {new Date(dispute.respondBy).toLocaleString()}.</span>}
              {dispute.outcome && <p className="font-body text-body-md" data-dispute-outcome><strong>{OUTCOME[dispute.outcome]}.</strong> {dispute.outcomeNote}</p>}
            </section>
            <Thread dispute={dispute} />
            {open && (
              <form onSubmit={(event) => void send(event)} className="flex flex-col gap-gutter-xs">
                <textarea name="disputeMessage" rows={3} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Add what happened, or answer" className="p-gutter-sm rounded border border-light-outline font-body text-body-md" />
                <button type="submit" disabled={body.trim().length < 2} className="min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50">Send</button>
              </form>
            )}
            {open && dispute.role === 'opener' && (
              <button type="button" onClick={() => void withdrawDispute(id).then((result) => setDispute(result.dispute))} className="self-start font-label text-label-md text-light-error min-h-[36px]">Withdraw this dispute</button>
            )}
          </>
        )}
      </main>
    </Page>
  );
}

/** Staff: open disputes, oldest first, with both sides' numbers. */
export function DisputesAdminSection() {
  const on = useFeature('disputes');
  const toast = useToast();
  const [items, setItems] = useState<Dispute[] | null>(null);
  const load = useCallback(() => getAdminDisputes('open').then((result) => setItems(result.items)).catch(() => setItems(null)), []);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  if (!on || items === null) return null;
  const decide = async (item: Dispute, outcome: 'refund' | 'no_refund' | 'settled_outside') => {
    const note = window.prompt(`${OUTCOME[outcome]}: explain the decision to both sides.`) ?? '';
    if (note.trim().length < 5) return;
    try {
      const result = await decideDispute(item.id, outcome, note.trim());
      toast(result.refunded ? 'Decided and refunded' : 'Decided');
      void load();
    } catch (e) {
      toast(problem(e, 'Not saved.'));
    }
  };
  const write = async (item: Dispute) => {
    const body = window.prompt('Message to both sides') ?? '';
    if (body.trim().length < 2) return;
    await staffDisputeMessage(item.id, body.trim()).then(() => toast('Sent')).catch((e) => toast(problem(e, 'Not sent.')));
    void load();
  };
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Disputes">
      <div className="p-gutter-md border-b border-light-outline-variant">
        <h2 className="font-title text-title-lg">Disputes</h2>
        <span className="font-body text-body-sm text-light-on-surface-variant">Decide within 5 days. A refund goes back through the payment provider.</span>
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {items.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No open disputes.</p>}
        {items.map((item) => (
          <article key={item.id} data-admin-dispute={item.id} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap justify-between gap-gutter-xs">
              <span className="font-label text-label-md">{item.reasonLabel} · {item.listing?.title ?? 'Payment'}</span>
              <span className={`font-body text-body-sm ${item.overdue ? 'text-light-error font-medium' : 'text-light-on-surface-variant'}`}>{item.overdue ? 'Overdue' : STATUS[item.status]}</span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {item.opener.name} {item.opener.phone} vs {item.other.name} {item.other.phone} · wants {item.wants.replace('_', ' ')}
              {item.payment ? ` · ${item.payment.amountLabel} (${item.payment.status})` : ''}
            </span>
            <Thread dispute={item} />
            <div className="flex flex-wrap gap-gutter-xs">
              <button type="button" onClick={() => void decide(item, 'refund')} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Refund</button>
              <button type="button" onClick={() => void decide(item, 'no_refund')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md">No refund</button>
              <button type="button" onClick={() => void decide(item, 'settled_outside')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Settled between them</button>
              <button type="button" onClick={() => void write(item)} className="min-h-[36px] px-gutter-sm rounded font-label text-label-md text-light-primary">Write to both</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
