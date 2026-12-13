import { useCallback, useEffect, useState } from 'react';
import { ApiError, decideChatReport, decideReview, getChatReports, getReportedReviews, type ChatReport, type ReportedReview } from '../api';
import { whenLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const REASON: Record<string, string> = { scam: 'Asking for money or a scam', harassment: 'Rude or harassing', spam: 'Spam', other: 'Something else' };

/**
 * Reported chat messages (feature.messaging): spec "turn on when moderators can review reported
 * messages within 12 hours". Shown under Reports & Cases only while chat is switched on.
 */
export function ChatReportsSection() {
  const on = useFeature('messaging');
  const toast = useToast();
  const [tab, setTab] = useState<'open' | 'decided'>('open');
  const [items, setItems] = useState<ChatReport[] | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    setItems(null);
    getChatReports(tab)
      .then((result) => setItems(result.items))
      .catch(() => setItems([]));
  }, [tab]);
  useEffect(() => {
    if (on) load();
  }, [on, load]);
  if (!on) return null;

  const decide = async (item: ChatReport, outcome: 'remove' | 'dismiss') => {
    setBusy(item.messageId);
    try {
      await decideChatReport(item.messageId, outcome);
      toast(outcome === 'remove' ? 'Message removed' : 'Message kept');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Not saved.');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Reported messages">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Reported chat messages</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">Decide within 12 hours. Removing hides the text from both people; the sender can be restricted under Users.</span>
        </div>
        <div className="flex gap-gutter-xs" role="tablist">
          {(['open', 'decided'] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${tab === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}>
              {key === 'open' ? 'Waiting' : 'Decided'}
            </button>
          ))}
        </div>
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {items === null && <p className="font-body text-body-sm text-light-on-surface-variant">Loading…</p>}
        {items?.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">{tab === 'open' ? 'No reported messages.' : 'Nothing decided yet.'}</p>}
        {items?.map((item) => (
          <article key={item.messageId} data-chat-report={item.messageId} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface">
                From {item.sender.name} about “{item.listing?.title ?? 'a listing'}”
              </span>
              <span className={`font-body text-body-sm ${item.overdue ? 'text-light-error font-medium' : 'text-light-on-surface-variant'}`}>
                {tab === 'open' ? (item.overdue ? 'Overdue' : `Reported ${whenLabel(item.reportedAt)}`) : item.hidden ? 'Removed' : 'Kept'}
              </span>
            </div>
            <ol className="flex flex-col gap-1 p-gutter-xs rounded bg-light-surface-container-low">
              {item.context.map((line) => (
                <li key={line.id} className={`font-body text-body-sm ${line.reported ? 'text-light-on-surface font-medium' : 'text-light-on-surface-variant'}`}>
                  <span className="font-label text-label-sm">{line.fromSender ? item.sender.name : 'Other person'}:</span> {line.body}
                </li>
              ))}
            </ol>
            <ul className="flex flex-col">
              {item.reasons.map((reason, index) => (
                <li key={index} className="font-body text-body-sm text-light-on-surface">
                  {REASON[reason.reason] ?? reason.reason} — {reason.by}
                  {reason.note ? `: “${reason.note}”` : ''}
                </li>
              ))}
            </ul>
            {tab === 'open' && (
              <div className="flex gap-gutter-xs">
                <button type="button" disabled={busy === item.messageId} onClick={() => void decide(item, 'remove')} className="min-h-[36px] px-gutter-sm rounded bg-light-error text-light-on-error font-label text-label-md disabled:opacity-50">
                  Remove message
                </button>
                <button type="button" disabled={busy === item.messageId} onClick={() => void decide(item, 'dismiss')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline text-light-on-surface font-label text-label-md disabled:opacity-50">
                  Keep it
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

const REVIEW_REASON: Record<string, string> = { fake: 'Not a real visit or contact', abusive: 'Rude or abusive', personal: 'Shares private details', other: 'Something else' };
const CONTACT: Record<string, string> = { reveal: 'saw the number', call_tap: 'tapped Call', whatsapp_tap: 'tapped WhatsApp', message: 'sent a chat message' };

/** Reported reviews (feature.reviews), with the author's contacts as proof of a real interaction. */
export function ReviewReportsSection() {
  const on = useFeature('reviews');
  const toast = useToast();
  const [items, setItems] = useState<ReportedReview[] | null>(null);
  const load = useCallback(() => {
    getReportedReviews()
      .then((result) => setItems(result.items))
      .catch(() => setItems([]));
  }, []);
  useEffect(() => {
    if (on) load();
  }, [on, load]);
  if (!on) return null;
  const decide = async (id: string, outcome: 'keep' | 'hide') => {
    try {
      await decideReview(id, outcome);
      toast(outcome === 'hide' ? 'Review hidden' : 'Review kept');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Not saved.');
    }
  };
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Reported reviews">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-col">
        <h2 className="font-title text-title-lg text-light-on-surface">Reported reviews</h2>
        <span className="font-body text-body-sm text-light-on-surface-variant">The author's contacts with the listing show whether the interaction was real.</span>
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {items === null && <p className="font-body text-body-sm text-light-on-surface-variant">Loading…</p>}
        {items?.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No reported reviews.</p>}
        {items?.map((item) => (
          <article key={item.id} data-review-report={item.id} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">
              {item.rating}★ by {item.author} on “{item.listing?.title ?? 'a listing'}” (owner {item.owner})
            </span>
            {item.body && <p className="font-body text-body-md text-light-on-surface">“{item.body}”</p>}
            <span className="font-body text-body-sm text-light-on-surface">
              Reported by {item.reportedBy}: {REVIEW_REASON[item.reason ?? ''] ?? item.reason}
              {item.note ? ` — “${item.note}”` : ''}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Author's contacts: {item.contacts.length ? item.contacts.map((contact) => `${CONTACT[contact.kind] ?? contact.kind} ${whenLabel(contact.at)}`).join('; ') : 'none'}
            </span>
            <div className="flex gap-gutter-xs">
              <button type="button" onClick={() => void decide(item.id, 'hide')} className="min-h-[36px] px-gutter-sm rounded bg-light-error text-light-on-error font-label text-label-md">
                Hide review
              </button>
              <button type="button" onClick={() => void decide(item.id, 'keep')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline text-light-on-surface font-label text-label-md">
                Keep it
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
