import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, deleteReview, getReviews, replyToReview, reportReview, writeReview, type ReviewItem, type ReviewsView } from '../api';
import { useAuth } from '../auth';
import { Icon } from './Icon';
import { Sheet } from './Shell';
import { whenLabel } from './format';
import { useToast } from './state';

/** Stars, filled up to the rating (read-only, or a picker when onPick is given). */
export function Stars({ value, onPick, size = 18 }: { value: number; onPick?: (value: number) => void; size?: number }) {
  return (
    <span className="inline-flex items-center" aria-label={onPick ? undefined : `${value} out of 5`} role={onPick ? 'radiogroup' : 'img'}>
      {[1, 2, 3, 4, 5].map((n) =>
        onPick ? (
          <button key={n} type="button" role="radio" aria-checked={n === value} aria-label={`${n} star${n === 1 ? '' : 's'}`} onClick={() => onPick(n)} className="p-1 text-warning">
            <Icon name="star" filled={n <= value} className="text-[32px]" />
          </button>
        ) : (
          <Icon key={n} name="star" filled={n <= Math.round(value)} className={`text-warning ${size <= 16 ? 'text-[16px]' : 'text-[18px]'}`} />
        ),
      )}
    </span>
  );
}

/**
 * Reviews on the listing page (feature.reviews; the page shows this only when it is on). Only
 * people who contacted the owner through MonKpa can write one.
 */
export function ReviewsSection({ listingId }: { listingId: string }) {
  const { user } = useAuth();
  const toast = useToast();
  const [view, setView] = useState<ReviewsView | null>(null);
  const [writing, setWriting] = useState(false);
  const [replying, setReplying] = useState<ReviewItem | null>(null);
  const [reporting, setReporting] = useState<ReviewItem | null>(null);
  const load = useCallback(() => {
    getReviews(listingId).then(setView).catch(() => setView(null));
  }, [listingId]);
  useEffect(load, [load, user]);
  if (!view) return null;
  const remove = async (review: ReviewItem) => {
    if (!window.confirm('Delete your review?')) return;
    await deleteReview(review.id).catch(() => undefined);
    load();
  };
  return (
    <section id="reviews" aria-label="Reviews" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <h2 className="font-title text-title-lg text-light-on-surface">Reviews</h2>
        {view.listing && (
          <span className="flex items-center gap-gutter-xs font-body text-body-md text-light-on-surface" data-rating>
            <Stars value={view.listing.average} /> {view.listing.average.toFixed(1)} · {view.listing.count} review{view.listing.count === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {view.owner && view.owner.count > (view.listing?.count ?? 0) && (
        <p className="font-body text-body-sm text-light-on-surface-variant">This owner: {view.owner.average.toFixed(1)} from {view.owner.count} reviews of all their listings.</p>
      )}
      {view.items.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No reviews yet. Only people who contacted the owner through MonKpa can review.</p>}
      <ul className="flex flex-col divide-y divide-light-outline-variant">
        {view.items.map((review) => (
          <li key={review.id} data-review={review.id} className="py-gutter-sm flex flex-col gap-gutter-xs">
            <span className="flex flex-wrap items-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
              <Stars value={review.rating} size={16} /> <strong className="text-light-on-surface">{review.author}</strong> · {whenLabel(review.createdAt)}
              {review.edited && ' · edited'}
            </span>
            {review.body && <p className="font-body text-body-md text-light-on-surface whitespace-pre-line">{review.body}</p>}
            {review.reply && (
              <p className="ml-gutter-md pl-gutter-sm border-l-2 border-light-outline-variant font-body text-body-sm text-light-on-surface">
                <strong>Owner:</strong> {review.reply.text}
              </p>
            )}
            <span className="flex gap-gutter-sm font-label text-label-md">
              {view.viewer?.isOwner && (
                <button type="button" onClick={() => setReplying(review)} className="text-light-primary">
                  {review.reply ? 'Change reply' : 'Reply'}
                </button>
              )}
              {user && !review.mine && (
                <button type="button" onClick={() => setReporting(review)} className="text-light-on-surface-variant">
                  Report
                </button>
              )}
              {review.mine && (
                <button type="button" onClick={() => void remove(review)} className="text-light-on-surface-variant">
                  Delete
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {view.viewer?.canWrite && (
        <button type="button" onClick={() => setWriting(true)} className="self-start inline-flex items-center gap-gutter-xs min-h-[40px] px-gutter-md rounded border border-light-outline font-label text-label-lg text-light-on-surface">
          <Icon name="star" className="text-[18px]" /> Write a review
        </button>
      )}
      {user && view.viewer && !view.viewer.canWrite && !view.viewer.isOwner && !view.viewer.existingId && view.viewer.reason && (
        <p className="font-body text-body-sm text-light-on-surface-variant">{view.viewer.reason}</p>
      )}
      {writing && (
        <WriteSheet
          listingId={listingId}
          onClose={() => setWriting(false)}
          onDone={() => {
            setWriting(false);
            toast('Thank you. Your review is up.');
            load();
          }}
        />
      )}
      {replying && (
        <TextSheet
          title="Reply to this review"
          label="Your reply"
          initial={replying.reply?.text ?? ''}
          onClose={() => setReplying(null)}
          onSubmit={async (value) => {
            await replyToReview(replying.id, value);
            setReplying(null);
            toast('Reply posted');
            load();
          }}
        />
      )}
      {reporting && (
        <ReportSheet
          reasons={view.reportReasons}
          onClose={() => setReporting(null)}
          onSubmit={async (reason, note) => {
            await reportReview(reporting.id, reason, note);
            setReporting(null);
            toast('Reported. A moderator will look at it.');
          }}
        />
      )}
    </section>
  );
}

function WriteSheet({ listingId, onClose, onDone }: { listingId: string; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await writeReview(listingId, rating, body.trim() || undefined);
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Not sent. Try again.');
      setBusy(false);
    }
  };
  return (
    <Sheet title="Review this place" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-sm" aria-label="Write a review">
        <Stars value={rating} onPick={setRating} />
        <textarea rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} name="reviewBody" placeholder="What was it like? Was the place as shown? (optional)" className="px-gutter-sm py-gutter-xs rounded border border-light-outline font-body text-body-md" />
        <p className="font-body text-body-sm text-light-on-surface-variant">Others see your first name and initial. Phone numbers are removed.</p>
        {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
        <button type="submit" disabled={busy || rating < 1} className="press min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
          {busy ? 'Sending…' : 'Post review'}
        </button>
      </form>
    </Sheet>
  );
}

function TextSheet({ title, label, initial, onClose, onSubmit }: { title: string; label: string; initial: string; onClose: () => void; onSubmit: (value: string) => Promise<void> }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-gutter-sm"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onSubmit(value.trim());
          } catch (e) {
            setError(e instanceof ApiError ? e.message : 'Not sent.');
          }
        }}
      >
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md">{label}</span>
          <textarea rows={3} maxLength={1000} value={value} onChange={(e) => setValue(e.target.value)} name="replyText" className="px-gutter-sm py-gutter-xs rounded border border-light-outline font-body text-body-md" />
        </label>
        {error && <p role="alert" className="font-body text-body-sm text-light-error">{error}</p>}
        <button type="submit" disabled={value.trim().length < 2} className="press min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
          Post
        </button>
      </form>
    </Sheet>
  );
}

function ReportSheet({ reasons, onClose, onSubmit }: { reasons: Record<string, string>; onClose: () => void; onSubmit: (reason: string, note?: string) => Promise<void> }) {
  const [reason, setReason] = useState(Object.keys(reasons)[0] ?? 'other');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  return (
    <Sheet title="Report this review" onClose={onClose}>
      <form
        className="flex flex-col gap-gutter-sm"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onSubmit(reason, note.trim() || undefined);
          } catch (e) {
            setError(e instanceof ApiError ? e.message : 'Not reported.');
          }
        }}
      >
        {Object.entries(reasons).map(([key, label]) => (
          <label key={key} className="flex items-center gap-gutter-xs font-body text-body-md min-h-[36px]">
            <input type="radio" name="reviewReport" checked={reason === key} onChange={() => setReason(key)} /> {label}
          </label>
        ))}
        <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to add (optional)" className="px-gutter-sm py-gutter-xs rounded border border-light-outline font-body text-body-md" />
        {error && <p role="alert" className="font-body text-body-sm text-light-error">{error}</p>}
        <button type="submit" className="press min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-lg">
          Report
        </button>
      </form>
    </Sheet>
  );
}
