import { useCallback, useEffect, useState } from 'react';
import { ApiError, getAddedCommunities, getAdminFeedback, getMessageLog, getRateHistory, retryMessage, reviewCommunity, setFeedbackStatus, setRate, type AddedCommunity, type FeedbackItem, type MessageLog } from '../api';
import { whenLabel } from '../ui/format';
import { useToast } from '../ui/state';

const KIND_TEXT: Record<FeedbackItem['kind'], string> = { idea: 'Idea', problem: 'Problem', praise: 'Praise', other: 'Other' };
const KIND_CLASS: Record<FeedbackItem['kind'], string> = {
  idea: 'bg-light-primary-container text-light-on-primary-container',
  problem: 'bg-light-error-container text-light-on-error-container',
  praise: 'bg-success-container text-on-success-container',
  other: 'bg-light-surface-container-low text-light-on-surface',
};
const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col';
const smallButton = 'press min-h-[32px] px-gutter-sm rounded font-label text-label-md border border-light-outline-variant hover:border-light-primary disabled:opacity-50';

/** Feedback and suggestions from guests and users. */
export function FeedbackSection() {
  const toast = useToast();
  const [status, setStatus] = useState<'new' | 'read' | 'done' | ''>('new');
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setItems(null);
    getAdminFeedback(status)
      .then((result) => {
        setItems(result.items);
        setCounts(result.counts);
      })
      .catch((e) => {
        setItems([]);
        setError(e instanceof ApiError ? e.message : 'Feedback could not load.');
      });
  }, [status]);
  useEffect(load, [load]);

  const mark = async (item: FeedbackItem, next: FeedbackItem['status']) => {
    try {
      await setFeedbackStatus(item.id, next);
      toast(next === 'done' ? 'Marked as done' : 'Marked as read');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not update.');
    }
  };

  const tabs: Array<[typeof status, string]> = [
    ['new', `New (${counts.new ?? 0})`],
    ['read', `Read (${counts.read ?? 0})`],
    ['done', `Done (${counts.done ?? 0})`],
    ['', 'All'],
  ];

  return (
    <section className={card} aria-labelledby="feedback-heading">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <h2 id="feedback-heading" className="font-title text-title-lg text-light-on-surface">
          Feedback and suggestions
        </h2>
        <div className="flex flex-wrap gap-gutter-xs" role="tablist">
          {tabs.map(([value, label]) => (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={status === value}
              onClick={() => setStatus(value)}
              className={`press min-h-[36px] px-gutter-sm rounded font-label text-label-md ${status === value ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="p-gutter-md font-body text-body-sm text-light-error">{error}</p>}
      <ul className="divide-y divide-light-outline-variant">
        {items === null && <li className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</li>}
        {items?.length === 0 && <li className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Nothing here.</li>}
        {items?.map((item) => (
          <li key={item.id} className="p-gutter-md flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm ${KIND_CLASS[item.kind]}`}>{KIND_TEXT[item.kind]}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.from ? `${item.from.name ?? 'User'} · ${item.from.phone}` : `Guest${item.contact ? ` · ${item.contact}` : ''}`} · {whenLabel(item.createdAt)}
                {item.page ? ` · from ${item.page}` : ''}
              </span>
            </div>
            <p className="font-body text-body-md text-light-on-surface whitespace-pre-line">{item.message}</p>
            <div className="flex gap-gutter-xs">
              {item.status === 'new' && (
                <button type="button" onClick={() => void mark(item, 'read')} className={smallButton}>
                  Mark as read
                </button>
              )}
              {item.status !== 'done' && (
                <button type="button" onClick={() => void mark(item, 'done')} className={smallButton}>
                  Done
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Communities that listers typed in because they were missing from the list. */
export function AddedCommunitiesSection() {
  const toast = useToast();
  const [items, setItems] = useState<AddedCommunity[] | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(() => {
    getAddedCommunities()
      .then((result) => setItems(result.items))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 403) setAllowed(false);
        setItems([]);
      });
  }, []);
  useEffect(load, [load]);

  const act = async (item: AddedCommunity, body: Parameters<typeof reviewCommunity>[1], message: string) => {
    setBusy(item.id);
    try {
      await reviewCommunity(item.id, body);
      toast(message);
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not update.');
    } finally {
      setBusy('');
    }
  };

  if (!allowed) return null;
  return (
    <section className={card} aria-labelledby="added-heading">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-col gap-gutter-xs">
        <h2 id="added-heading" className="font-title text-title-lg text-light-on-surface">
          Communities added by listers
        </h2>
        <p className="font-body text-body-sm text-light-on-surface-variant">These show in the lists already. Keep correct names, fix spelling, or merge a duplicate into the existing community.</p>
      </div>
      <ul className="divide-y divide-light-outline-variant">
        {items === null && <li className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</li>}
        {items?.length === 0 && <li className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Nothing to review.</li>}
        {items?.map((item) => (
          <li key={item.id} className="p-gutter-md flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
              <span className="font-title text-title-md text-light-on-surface">{item.name}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.district.name}, {item.county.name} · {item.listings} listing{item.listings === 1 ? '' : 's'} · {whenLabel(item.createdAt)}
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">Added by {item.addedBy ? `${item.addedBy.name ?? 'a lister'} (${item.addedBy.phone})` : 'a lister'}</span>
            <div className="flex flex-wrap items-center gap-gutter-xs">
              <button type="button" disabled={busy === item.id} onClick={() => void act(item, { action: 'approve' }, 'Kept')} className={smallButton}>
                Keep
              </button>
              {editing?.id === item.id ? (
                <span className="inline-flex items-center gap-gutter-xs">
                  <input
                    aria-label="Correct spelling"
                    value={editing.name}
                    onChange={(e) => setEditing({ id: item.id, name: e.target.value })}
                    className="min-h-[32px] px-gutter-sm rounded border border-light-outline font-body text-body-sm"
                  />
                  <button
                    type="button"
                    disabled={busy === item.id || editing.name.trim().length < 2}
                    onClick={() => {
                      void act(item, { action: 'approve', name: editing.name.trim() }, 'Name corrected');
                      setEditing(null);
                    }}
                    className={smallButton}
                  >
                    Save
                  </button>
                </span>
              ) : (
                <button type="button" disabled={busy === item.id} onClick={() => setEditing({ id: item.id, name: item.name })} className={smallButton}>
                  Fix spelling
                </button>
              )}
              {item.similar.map((other) => (
                <button key={other.id} type="button" disabled={busy === item.id} onClick={() => void act(item, { action: 'merge', intoId: other.id }, `Merged into ${other.name}`)} className={smallButton}>
                  Same as {other.name}
                </button>
              ))}
              {item.listings === 0 && (
                <button type="button" disabled={busy === item.id} onClick={() => void act(item, { action: 'remove' }, 'Removed')} className={`${smallButton} text-light-error`}>
                  Remove
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** REQ-CUR-001: today's USD/LRD reference rate (super admin). Search uses it for "≈" prices. */
export function ExchangeRateSection() {
  const toast = useToast();
  const [data, setData] = useState<Awaited<ReturnType<typeof getRateHistory>> | null>(null);
  const [rate, setRateValue] = useState('');
  const [source, setSource] = useState('Central Bank of Liberia');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    getRateHistory()
      .then(setData)
      .catch(() => setError('The rate could not load.'));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    const value = Number(rate.replace(',', '.'));
    if (!Number.isFinite(value) || value < 50 || value > 1000) return setError('Enter Liberian dollars for one US dollar, for example 190.');
    if (source.trim().length < 3) return setError('Say where the rate comes from.');
    setBusy(true);
    setError('');
    try {
      await setRate(value, source.trim());
      setRateValue('');
      toast(`Rate set: US$1 = L$${value}.`);
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The rate could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card} aria-label="Exchange rate">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-col gap-0.5">
        <h2 className="font-title text-title-lg text-light-on-surface">USD/LRD reference rate</h2>
        <span className="font-body text-body-sm text-light-on-surface-variant">
          {data?.current
            ? `US$1 = L$${data.current.rate.toLocaleString('en-US')} since ${whenLabel(data.current.effectiveAt)} (${data.current.source}). Search converts prices with it and marks them ≈.`
            : 'No rate set yet: a USD price filter only finds listings priced in USD.'}
          {data?.current && data.stale && <span className="block text-light-error">Older than 7 days: set today’s rate.</span>}
        </span>
      </div>
      <div className="p-gutter-md flex flex-wrap items-end gap-gutter-sm">
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">L$ for US$1</span>
          <input value={rate} onChange={(e) => setRateValue(e.target.value)} inputMode="decimal" placeholder="190" aria-label="Liberian dollars for one US dollar" className="w-28 min-h-[40px] px-gutter-sm rounded border border-light-outline font-mono text-mono-md" />
        </label>
        <label className="flex flex-col gap-gutter-xs flex-1 min-w-[180px]">
          <span className="font-label text-label-md text-light-on-surface-variant">Source</span>
          <input value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} aria-label="Rate source" className="min-h-[40px] px-gutter-sm rounded border border-light-outline font-body text-body-md" />
        </label>
        <button type="button" disabled={busy} onClick={() => void save()} className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60">
          {busy ? 'Saving…' : 'Set today’s rate'}
        </button>
      </div>
      {error && <p role="alert" className="mx-gutter-md mb-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      {data && data.items.length > 1 && (
        <p className="px-gutter-md pb-gutter-md font-body text-body-sm text-light-on-surface-variant">
          Earlier: {data.items.slice(1, 5).map((row) => `L$${row.rate} (${whenLabel(row.effectiveAt)})`).join(', ')}
        </p>
      )}
    </section>
  );
}

const MESSAGE_TABS: Array<['failed' | 'queued' | 'sent' | 'skipped', string]> = [
  ['failed', 'Failed'],
  ['queued', 'Waiting'],
  ['sent', 'Sent'],
  ['skipped', 'Not sent'],
];

/** REQ-NOT-001: the message log (super admin). Failed messages can be sent again. */
export function MessagesSection() {
  const toast = useToast();
  const [status, setStatus] = useState<'failed' | 'queued' | 'sent' | 'skipped'>('failed');
  const [log, setLog] = useState<MessageLog | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setLog(null);
    getMessageLog(status)
      .then(setLog)
      .catch(() => setError('The message log could not load.'));
  }, [status]);
  useEffect(load, [load]);

  const total = (wanted: string) => (log?.counts ?? []).filter((row) => row.status === wanted).reduce((sum, row) => sum + row.count, 0);
  return (
    <section className={card} aria-label="Messages">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Messages (last 7 days)</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">
            {log ? `${total('sent')} sent · ${total('failed')} failed · ${total('skipped')} not sent · SMS ${log.providers.sms}, email ${log.providers.email}, push ${log.providers.push}` : 'Loading…'}
          </span>
        </div>
        <div className="flex gap-gutter-xs" role="tablist">
          {MESSAGE_TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={status === key} onClick={() => setStatus(key)} className={`min-h-[32px] px-gutter-sm rounded font-label text-label-md ${status === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <ul className="divide-y divide-light-outline-variant max-h-[360px] overflow-y-auto">
        {log?.items.length === 0 && <li className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Nothing here.</li>}
        {log?.items.map((item) => (
          <li key={item.id} className="px-gutter-md py-gutter-sm flex flex-wrap items-start justify-between gap-gutter-sm" data-message={item.template}>
            <div className="flex flex-col min-w-0">
              <span className="font-body text-body-md text-light-on-surface">{item.subject ?? item.template}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.channel.toUpperCase()} {item.destination ? `to ${item.destination}` : ''} · {whenLabel(item.createdAt)} · {item.attempts} attempt{item.attempts === 1 ? '' : 's'}
              </span>
              {item.lastError && <span className="font-body text-body-sm text-light-error break-all">{item.lastError}</span>}
            </div>
            {item.status === 'failed' && (
              <button
                type="button"
                className={smallButton}
                onClick={() =>
                  void retryMessage(item.id)
                    .then(() => {
                      toast('Sent again.');
                      load();
                    })
                    .catch((e) => setError(e instanceof ApiError ? e.message : 'Could not retry.'))
                }
              >
                Retry
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
