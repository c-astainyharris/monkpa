import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, getMyAppeals, sendAppeal, type MyAppeals } from '../api';
import { Icon } from './Icon';
import { shortDate } from './format';

/**
 * An appeal against an account decision or a removed listing, within 14 days (spec: "the
 * decision can be appealed within 14 days"). Signed in, or with the token from a suspended sign-in.
 */
export function AppealForm({ kind, listingId, appealToken, onSent }: { kind: 'account' | 'listing'; listingId?: string; appealToken?: string; onSent?: () => void }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await sendAppeal({ kind, ...(listingId ? { listingId } : {}), message: message.trim(), ...(appealToken ? { appealToken } : {}) });
      setSent(true);
      onSent?.();
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields[0]?.message ?? e.message) : 'Your appeal was not sent. Try again.');
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <p role="status" className="flex items-center gap-gutter-xs p-gutter-sm rounded bg-success-container text-on-success-container font-body text-body-sm">
        <Icon name="check_circle" className="text-[18px]" />
        Appeal sent. MonKpa will look at it and tell you the decision.
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-gutter-xs" aria-label="Appeal">
      <label className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface">Why should MonKpa change this decision?</span>
        <textarea
          required
          minLength={10}
          maxLength={1000}
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          name="appealMessage"
          className="px-gutter-sm py-gutter-xs rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface"
          placeholder="For example: this is my own house and I can show the papers."
        />
      </label>
      {error && (
        <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || message.trim().length < 10} className="self-start min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">
        {busy ? 'Sending…' : 'Send appeal'}
      </button>
    </form>
  );
}

export type SuspendedInfo = { reason: string | null; note: string | null; appealUntil: string | null; appealToken: string | null };

/** Shown at sign-in instead of a session when the account is suspended. */
export function SuspendedNotice({ info, onBack }: { info: SuspendedInfo; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-gutter-md" data-suspended>
      <div role="alert" className="p-gutter-md rounded bg-light-error-container text-light-on-error-container flex flex-col gap-gutter-xs">
        <span className="flex items-center gap-gutter-xs font-title text-title-md">
          <Icon name="block" className="text-[20px]" />
          This account is suspended
        </span>
        <span className="font-body text-body-md">
          Reason: {info.reason ?? 'not given'}
          {info.note ? `. ${info.note}` : ''}
        </span>
        <span className="font-body text-body-sm">Your listings are out of search while the account is suspended.</span>
      </div>
      {info.appealToken ? (
        <>
          <p className="font-body text-body-sm text-light-on-surface-variant">You can appeal until {info.appealUntil ? shortDate(info.appealUntil) : 'the deadline'}. Send it within 30 minutes of signing in.</p>
          <AppealForm kind="account" appealToken={info.appealToken} />
        </>
      ) : (
        <p className="font-body text-body-sm text-light-on-surface-variant">The 14 days for an appeal have passed, or an appeal is already waiting for a decision.</p>
      )}
      <button type="button" onClick={onBack} className="self-start font-label text-label-md text-light-primary min-h-[36px]">
        Use another number
      </button>
    </div>
  );
}

/** Account page: the account decision and removed listings that can still be appealed. */
export function AppealsPanel() {
  const [data, setData] = useState<MyAppeals | null>(null);
  const load = useCallback(() => {
    getMyAppeals().then(setData).catch(() => setData(null));
  }, []);
  useEffect(load, [load]);
  if (!data) return null;
  const waiting = data.appeals.filter((row) => row.status === 'open');
  const decided = data.appeals.filter((row) => row.status !== 'open').slice(0, 3);
  if (!data.account && data.listings.length === 0 && data.appeals.length === 0) return null;
  return (
    <section id="appeals" aria-label="Decisions and appeals" className="flex flex-col gap-gutter-md p-gutter-md rounded-md border border-warning bg-warning-container/40">
      <h2 className="font-title text-title-lg text-light-on-surface">Decisions and appeals</h2>
      {data.account && (
        <div className="flex flex-col gap-gutter-sm" data-account-decision={data.account.status}>
          <p className="font-body text-body-md text-light-on-surface">
            <strong>Your account is {data.account.status}</strong>
            {data.account.reason ? `: ${data.account.reason}` : ''}
            {data.account.note ? `. ${data.account.note}` : ''}
          </p>
          {data.account.status === 'restricted' && (
            <p className="font-body text-body-sm text-light-on-surface-variant">You can browse, save and keep your listings up to date, but not post or edit listings, see owners’ numbers or report.</p>
          )}
          {data.account.canAppeal ? (
            <>
              <p className="font-body text-body-sm text-light-on-surface-variant">You can appeal until {data.account.appealUntil ? shortDate(data.account.appealUntil) : 'the deadline'}.</p>
              <AppealForm kind="account" onSent={load} />
            </>
          ) : (
            !waiting.some((row) => row.kind === 'account') && <p className="font-body text-body-sm text-light-on-surface-variant">The 14 days for an appeal have passed.</p>
          )}
        </div>
      )}
      {data.listings.map((listing) => (
        <div key={listing.id} className="flex flex-col gap-gutter-sm" data-removed-listing={listing.id}>
          <p className="font-body text-body-md text-light-on-surface">
            <strong>“{listing.title}”</strong> was removed after a report{listing.removedAt ? ` on ${shortDate(listing.removedAt)}` : ''}.
          </p>
          {listing.canAppeal ? (
            <>
              <p className="font-body text-body-sm text-light-on-surface-variant">You can appeal until {listing.appealUntil ? shortDate(listing.appealUntil) : 'the deadline'}.</p>
              <AppealForm kind="listing" listingId={listing.id} onSent={load} />
            </>
          ) : null}
        </div>
      ))}
      {waiting.length > 0 && (
        <p className="flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface">
          <Icon name="hourglass_top" className="text-[18px]" />
          {waiting.length === 1 ? 'Your appeal is waiting for a decision.' : `${waiting.length} appeals are waiting for a decision.`}
        </p>
      )}
      {decided.map((row) => (
        <p key={row.id} className="font-body text-body-sm text-light-on-surface-variant">
          Appeal {row.status === 'overturned' ? 'accepted' : 'not accepted'}
          {row.decidedAt ? ` on ${shortDate(row.decidedAt)}` : ''}: {row.decisionNote}
        </p>
      ))}
    </section>
  );
}

/** My listings: a short notice when the account is limited or a listing can be appealed. */
export function DecisionBanner() {
  const [data, setData] = useState<MyAppeals | null>(null);
  useEffect(() => {
    getMyAppeals().then(setData).catch(() => setData(null));
  }, []);
  if (!data) return null;
  const removable = data.listings.filter((row) => row.canAppeal).length;
  if (!data.account && removable === 0) return null;
  const text = data.account
    ? `Your account is ${data.account.status}${data.account.reason ? `: ${data.account.reason}` : ''}.`
    : `${removable} listing${removable === 1 ? ' was' : 's were'} removed after a report. You can appeal within 14 days.`;
  return (
    <div role="status" data-decision-banner className="w-full md:max-w-site md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-sm">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm rounded border border-warning bg-warning-container text-on-warning-container">
        <span className="flex items-center gap-gutter-xs font-body text-body-sm">
          <Icon name="info" className="text-[18px]" />
          {text}
        </span>
        <a href="/account#appeals" className="font-label text-label-md underline">
          See why and appeal
        </a>
      </div>
    </div>
  );
}
