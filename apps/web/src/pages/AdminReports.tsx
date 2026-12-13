import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  ApiError,
  actOnCase,
  claimCase,
  decideAppeal,
  getAdminUser,
  getAppeals,
  getCase,
  getCaseReasons,
  getCases,
  getUserReasons,
  releaseCase,
  searchUsers,
  setRole,
  setUserStatus,
  type AccountStatus,
  type AppealItem,
  type CaseAction,
  type CaseDetail,
  type CaseItem,
  type Reason,
  type UserDetail,
  type UserRow,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { priceLabel, shortDate, whenLabel } from '../ui/format';
import { useToast } from '../ui/state';

/**
 * Admin console: "Reports and cases: claim a case, see the listing's history, act, notify the
 * reporter" and "Users: search by phone, restrict or suspend with a reason, see listings and
 * reports", with appeals within 14 days. The API checks the role on every call.
 */

export const REPORT_REASON: Record<string, string> = {
  scam: 'Scam or fake owner',
  already_rented: 'Already taken',
  wrong_info: 'Wrong information',
  duplicate: 'Duplicate listing',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
};
const OUTCOME: Record<string, string> = { upheld: 'Upheld', not_upheld: 'Not upheld', lister_warned: 'Owner warned' };
const ACTIONS: Array<[CaseAction, string, string]> = [
  ['dismiss', 'Dismiss', 'Report not upheld. A held listing goes back into search.'],
  ['warn', 'Warn the owner', 'The listing stays; the owner is told what to correct.'],
  ['hold', 'Hold the listing', 'Take it out of search while you check. The case stays open.'],
  ['remove', 'Remove the listing', 'Report upheld. The owner may appeal within 14 days.'],
];
const ACCOUNT_STATUS: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-success-container text-on-success-container' },
  restricted: { label: 'Restricted', className: 'bg-warning-container text-on-warning-container' },
  suspended: { label: 'Suspended', className: 'bg-light-error-container text-light-on-error-container' },
  deleted: { label: 'Deleted', className: 'bg-light-surface-container-high text-light-on-surface-variant' },
};

const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md';
const field = 'min-h-[40px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface';
const chip = (className: string, text: ReactNode) => <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm whitespace-nowrap ${className}`}>{text}</span>;
const statusChip = (status: string) => chip(ACCOUNT_STATUS[status]?.className ?? 'bg-light-surface-container-high text-light-on-surface-variant', ACCOUNT_STATUS[status]?.label ?? status);
const problem = (error: unknown, fallback: string) => (error instanceof ApiError ? (error.fields[0]?.message ? `${error.message} ${error.fields[0].message}` : error.message) : fallback);

/** "Due in 3 h", "Overdue by 2 h". */
function dueLabel(iso: string, now = Date.now()) {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000);
  const span = (value: number) => (Math.abs(value) >= 60 ? `${Math.round(Math.abs(value) / 60)} h` : `${Math.abs(value)} min`);
  return minutes >= 0 ? `Due in ${span(minutes)}` : `Overdue by ${span(minutes)}`;
}

function Tabs<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return (
    <div className="flex flex-wrap gap-gutter-xs" role="tablist">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${value === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Drawer({ title, label, onClose, children }: { title: ReactNode; label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-light-scrim/50 flex justify-end" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} className="w-full max-w-[600px] h-full overflow-y-auto bg-light-surface-container-lowest border-l border-light-outline-variant flex flex-col">
        <div className="sticky top-0 z-10 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
          <h2 className="font-headline text-headline-md text-light-on-surface">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant">
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>
        <div className="p-gutter-md flex flex-col gap-gutter-md">{children}</div>
      </div>
    </div>
  );
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-gutter-xs">
    <h3 className="font-title text-title-md text-light-on-surface">{title}</h3>
    {children}
  </section>
);
const Empty = ({ text }: { text: string }) => <p className="font-body text-body-sm text-light-on-surface-variant">{text}</p>;

// ---------- Reports and cases ----------

export function ReportsSection({ onOpenUser }: { onOpenUser: (id: string) => void }) {
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [items, setItems] = useState<CaseItem[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setItems(null);
    getCases(tab)
      .then((result) => setItems(result.items))
      .catch((e) => {
        setItems([]);
        setError(problem(e, 'The cases could not load.'));
      });
  }, [tab]);
  useEffect(load, [load]);

  return (
    <section className={`${card} overflow-hidden flex flex-col`} aria-label="Reports and cases">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Reports and cases</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">Scam reports the same day, others within 24 hours. Claim a case before acting.</span>
        </div>
        <Tabs value={tab} onChange={setTab} options={[['open', 'Open'], ['resolved', 'Closed']]} />
      </div>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              {['Listing', 'Owner', 'Reports', tab === 'open' ? 'Due' : 'Outcome', tab === 'open' ? 'Working on it' : 'Closed by', ''].map((heading, index) => (
                <th key={index} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {items === null && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</td>
              </tr>
            )}
            {items?.length === 0 && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">{tab === 'open' ? 'No open reports. Well done.' : 'No closed cases yet.'}</td>
              </tr>
            )}
            {items?.map((item) => (
              <tr key={item.id} data-case-row={item.id} className="align-top">
                <td className="p-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-[220px]">
                    <span className="w-12 h-12 rounded overflow-hidden bg-light-surface-container-high shrink-0">{item.listing?.coverUrl && <img src={item.listing.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-light-on-surface truncate">{item.listing?.title ?? 'Listing removed'}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {item.listing?.place} · {item.listing?.status}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="p-gutter-sm">
                  <div className="flex flex-col items-start gap-0.5">
                    <span className="font-body text-body-md text-light-on-surface">{item.listing?.owner.name ?? '—'}</span>
                    <span className="font-mono text-mono-md text-light-on-surface-variant">{item.listing?.owner.phone}</span>
                    {item.listing && item.listing.owner.status !== 'active' && statusChip(item.listing.owner.status)}
                  </div>
                </td>
                <td className="p-gutter-sm">
                  <div className="flex flex-wrap gap-gutter-xs max-w-[240px]">
                    {item.priority === 'high' && chip('bg-light-error text-light-on-error', 'High priority')}
                    {Object.entries(item.reasons).map(([reason, count]) =>
                      chip(reason === 'scam' ? 'bg-light-error-container text-light-on-error-container' : 'bg-warning-container text-on-warning-container', `${REPORT_REASON[reason] ?? reason}${count > 1 ? ` ×${count}` : ''}`),
                    )}
                  </div>
                </td>
                <td className="p-gutter-sm font-body text-body-sm whitespace-nowrap">
                  {tab === 'open' ? <span className={item.overdue ? 'text-light-error font-label text-label-md' : 'text-light-on-surface-variant'}>{dueLabel(item.dueAt)}</span> : <span className="text-light-on-surface">{OUTCOME[item.outcome ?? ''] ?? item.outcome}</span>}
                </td>
                <td className="p-gutter-sm font-body text-body-sm text-light-on-surface-variant">
                  {tab === 'open' ? (item.claimedBy ? item.claimedBy.name ?? 'Staff' : '—') : `${item.resolvedBy ?? '—'}${item.resolvedAt ? ` · ${whenLabel(item.resolvedAt)}` : ''}`}
                </td>
                <td className="p-gutter-sm">
                  <button type="button" onClick={() => setOpenId(item.id)} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openId && (
        <CasePanel
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={load}
          onOpenUser={(userId) => {
            setOpenId(null);
            onOpenUser(userId);
          }}
        />
      )}
    </section>
  );
}

let reasonCache: Record<CaseAction, Reason[]> | null = null;

function CasePanel({ id, onClose, onChanged, onOpenUser }: { id: string; onClose: () => void; onChanged: () => void; onOpenUser: (id: string) => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [item, setItem] = useState<CaseDetail | null>(null);
  const [reasons, setReasons] = useState(reasonCache);
  const [error, setError] = useState('');
  const [action, setAction] = useState<CaseAction | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const canManageUsers = Boolean(user?.roles.some((role) => role === 'super_admin' || role === 'admin'));

  const load = useCallback(() => {
    getCase(id)
      .then((result) => setItem(result.item))
      .catch((e) => setError(problem(e, 'The case could not load.')));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!reasonCache) getCaseReasons().then((result) => setReasons((reasonCache = result.actions))).catch(() => undefined);
  }, []);

  const mine = item?.claimedBy?.id === user?.id;
  const otherClaim = Boolean(item?.claimedBy && !mine);
  const run = async (task: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      await task();
      toast(done);
      load();
      onChanged();
      return true;
    } catch (e) {
      setError(problem(e, 'That did not work. Try again.'));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!action || !reasonCode) return;
    const ok = await run(() => actOnCase(id, { action, reasonCode, ...(note.trim() ? { note: note.trim() } : {}) }), action === 'hold' ? 'Listing on hold. The case stays open.' : 'Case closed. The reporters will be told.');
    if (ok) {
      setAction(null);
      setReasonCode('');
      setNote('');
    }
  };

  return (
    <Drawer
      label="Report case"
      onClose={onClose}
      title={
        <span className="flex items-center gap-gutter-sm">
          Case {item?.priority === 'high' && chip('bg-light-error text-light-on-error', 'High priority')}
        </span>
      }
    >
      {!item && <p className="font-body text-body-sm text-light-on-surface-variant">{error || 'Loading…'}</p>}
      {item && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm rounded bg-light-surface-container-low">
            <span className="font-body text-body-sm text-light-on-surface" data-claim>
              {item.status === 'resolved'
                ? `Closed: ${OUTCOME[item.outcome ?? ''] ?? item.outcome}${item.resolvedAt ? `, ${shortDate(item.resolvedAt)}` : ''}`
                : item.claimedBy
                  ? `${mine ? 'You are' : `${item.claimedBy.name ?? 'Someone'} is`} working on it until ${new Date(item.claimedUntil!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                  : `Open · ${dueLabel(item.dueAt)}`}
            </span>
            {item.status !== 'resolved' &&
              (mine ? (
                <button type="button" disabled={busy} onClick={() => void run(() => releaseCase(id), 'Case released')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md text-light-on-surface">
                  Release
                </button>
              ) : (
                <button type="button" disabled={busy || otherClaim} onClick={() => void run(() => claimCase(id), 'Case claimed for 30 minutes')} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50">
                  Claim
                </button>
              ))}
          </div>
          {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}

          <div className="flex gap-gutter-sm">
            {item.listing.photos.slice(0, 3).map((url, index) => (
              <span key={index} className="w-24 h-20 rounded overflow-hidden bg-light-surface-container-high">{url && <img src={url} alt={`Photo ${index + 1}`} className="w-full h-full object-cover" />}</span>
            ))}
          </div>
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              {item.listing.place} · status {item.listing.status}
            </span>
            <h3 className="font-title text-title-lg text-light-on-surface">{item.listing.title}</h3>
            <span className="font-headline text-headline-md text-light-primary tabular-nums">{priceLabel(item.listing.priceAmountMinor, item.listing.currency, item.listing.pricePeriod)}</span>
            {item.listing.description && <p className="font-body text-body-md text-light-on-surface whitespace-pre-line line-clamp-6">{item.listing.description}</p>}
            <a href={`/listing/${item.listing.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-primary">
              Open the listing page <Icon name="open_in_new" className="text-[16px]" />
            </a>
          </div>

          <Block title="Owner">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant">
              <div className="flex flex-col">
                <span className="font-body text-body-md text-light-on-surface">
                  {item.owner.name ?? '—'} {item.owner.status !== 'active' && statusChip(item.owner.status)}
                </span>
                <span className="font-mono text-mono-md text-light-on-surface-variant">{item.owner.phone}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Member since {shortDate(item.owner.memberSince)} · {item.owner.listings} listing{item.owner.listings === 1 ? '' : 's'} · {item.owner.upheldReports} upheld report{item.owner.upheldReports === 1 ? '' : 's'}
                </span>
              </div>
              {canManageUsers && (
                <button type="button" onClick={() => onOpenUser(item.owner.id)} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md text-light-on-surface">
                  Open in Users
                </button>
              )}
            </div>
          </Block>

          <Block title={`Reports (${item.reports.filter((report) => report.inThisCase).length} in this case)`}>
            <ul className="flex flex-col gap-gutter-xs" data-reports>
              {item.reports.map((report) => (
                <li key={report.id} className={`p-gutter-sm rounded border ${report.inThisCase ? 'border-light-outline' : 'border-light-outline-variant opacity-70'} flex flex-col gap-0.5`}>
                  <span className="flex flex-wrap items-center gap-gutter-xs font-label text-label-md text-light-on-surface">
                    {REPORT_REASON[report.reason] ?? report.reason}
                    {report.outcome && chip('bg-light-surface-container-high text-light-on-surface-variant', OUTCOME[report.outcome] ?? report.outcome)}
                    {!report.inThisCase && chip('bg-light-surface-container-high text-light-on-surface-variant', 'Earlier case')}
                  </span>
                  {report.note && <span className="font-body text-body-sm text-light-on-surface">“{report.note}”</span>}
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {report.reporter.name ?? 'Someone'} · <span className="font-mono">{report.reporter.phone}</span> · {whenLabel(report.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </Block>

          {item.status !== 'resolved' && (
            <form onSubmit={submit} className="flex flex-col gap-gutter-sm p-gutter-sm rounded border border-light-primary/40 bg-light-surface-container-low" aria-label="Decide">
              <h3 className="font-title text-title-md text-light-on-surface">Decide</h3>
              {otherClaim && <Empty text="Someone else is working on this case. You can act when their 30 minutes are up." />}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                {ACTIONS.filter(([key]) => key !== 'hold' || ['active', 'needs_confirmation', 'hidden'].includes(item.listing.status)).map(([key, label, help]) => (
                  <label key={key} data-action={key} className={`p-gutter-sm rounded border cursor-pointer flex flex-col gap-0.5 ${action === key ? 'border-light-primary bg-light-surface-container-lowest' : 'border-light-outline-variant'}`}>
                    <span className="flex items-center gap-gutter-xs font-label text-label-md text-light-on-surface">
                      <input type="radio" name="case-action" checked={action === key} onChange={() => { setAction(key); setReasonCode(''); }} disabled={otherClaim} />
                      {label}
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">{help}</span>
                  </label>
                ))}
              </div>
              {action && (
                <>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface">Reason (required)</span>
                    <select required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={field} name="reasonCode">
                      <option value="">Choose a reason</option>
                      {reasons?.[action]?.map((reason) => (
                        <option key={reason.code} value={reason.code}>
                          {reason.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface">Note {reasonCode === 'other' ? '(required)' : '(optional; the owner sees it for a removal or warning)'}</span>
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className={`${field} py-gutter-xs`} name="note" />
                  </label>
                  <button type="submit" disabled={busy || !reasonCode || (reasonCode === 'other' && !note.trim())} className="self-start min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">
                    {busy ? 'Saving…' : ACTIONS.find(([key]) => key === action)?.[1]}
                  </button>
                </>
              )}
            </form>
          )}

          <Block title="Listing history">
            {item.history.length === 0 ? (
              <Empty text="No status changes." />
            ) : (
              <ol className="flex flex-col gap-gutter-xs">
                {item.history.map((row, index) => (
                  <li key={index} className="font-body text-body-sm text-light-on-surface">
                    <span className="text-light-on-surface-variant">{shortDate(row.occurredAt)}</span> · {row.fromStatus ?? 'new'} → <strong>{row.toStatus}</strong> {row.reasonCode && <span className="text-light-on-surface-variant">({row.reasonCode})</span>} {row.by && <span className="text-light-on-surface-variant">by {row.by}</span>}
                    {row.note && <span className="block text-light-on-surface-variant">“{row.note}”</span>}
                  </li>
                ))}
              </ol>
            )}
          </Block>
          {item.actions.length > 0 && (
            <Block title="Steps taken">
              <ol className="flex flex-col gap-gutter-xs">
                {item.actions.map((row, index) => (
                  <li key={index} className="font-body text-body-sm text-light-on-surface">
                    <span className="text-light-on-surface-variant">{whenLabel(row.createdAt)}</span> · {row.by ?? 'Staff'}: {row.action}
                    {row.reasonCode && ` (${row.reasonCode})`}
                    {row.note && <span className="block text-light-on-surface-variant">“{row.note}”</span>}
                  </li>
                ))}
              </ol>
            </Block>
          )}
        </>
      )}
    </Drawer>
  );
}

// ---------- Users and appeals ----------

export function UsersSection({ openUserId, onUserOpened }: { openUserId: string | null; onUserOpened: () => void }) {
  const [tab, setTab] = useState<'users' | 'appeals'>('users');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<UserRow[] | null>(null);
  const [userId, setUserId] = useState<string | null>(openUserId);
  const [error, setError] = useState('');
  const load = useCallback((query: string) => {
    setItems(null);
    setError('');
    searchUsers(query)
      .then((result) => setItems(result.items))
      .catch((e) => {
        setItems([]);
        setError(problem(e, 'The users could not load.'));
      });
  }, []);
  useEffect(() => load(''), [load]);
  useEffect(() => {
    if (openUserId) {
      setUserId(openUserId);
      onUserOpened();
    }
  }, [openUserId, onUserOpened]);

  return (
    <section className={`${card} overflow-hidden flex flex-col`} aria-label="Users">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Users</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">No account is banned automatically. Every decision needs a reason and can be appealed within 14 days.</span>
        </div>
        <Tabs value={tab} onChange={setTab} options={[['users', 'Find a user'], ['appeals', 'Appeals']]} />
      </div>
      {tab === 'appeals' ? (
        <AppealsList onOpenUser={setUserId} />
      ) : (
        <>
          <form
            className="p-gutter-md flex flex-wrap gap-gutter-sm items-end"
            onSubmit={(e) => {
              e.preventDefault();
              load(q.trim());
            }}
            role="search"
          >
            <label className="flex flex-col gap-gutter-xs flex-1 min-w-[220px]">
              <span className="font-label text-label-md text-light-on-surface">Phone number or name</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="0770 123 456" className={field} name="q" type="search" />
            </label>
            <button type="submit" className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
              Search
            </button>
          </form>
          {error && <p role="alert" className="mx-gutter-md mb-gutter-sm p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
          <p className="px-gutter-md pb-gutter-xs font-label text-label-sm text-light-on-surface-variant">{q.trim() && items ? `${items.length} found` : 'Restricted and suspended accounts'}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low border-y border-light-outline-variant">
                <tr>
                  {['Person', 'Status', 'Listings', 'Reports against', 'Reports made', ''].map((heading, index) => (
                    <th key={index} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {items === null && (
                  <tr>
                    <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</td>
                  </tr>
                )}
                {items?.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">{q.trim() ? 'No one matches.' : 'No restricted or suspended accounts.'}</td>
                  </tr>
                )}
                {items?.map((row) => (
                  <tr key={row.id} data-user-row={row.id}>
                    <td className="p-gutter-sm">
                      <div className="flex flex-col">
                        <span className="font-body text-body-md text-light-on-surface">
                          {row.name ?? '—'} {row.roles.some((role) => role !== 'lister' && role !== 'seeker') && chip('bg-light-primary-container text-light-on-primary-container', row.roles.join(', '))}
                        </span>
                        <span className="font-mono text-mono-md text-light-on-surface-variant">{row.phone}</span>
                      </div>
                    </td>
                    <td className="p-gutter-sm">{statusChip(row.status)}</td>
                    <td className="p-gutter-sm font-body text-body-sm tabular-nums">{row.listings}</td>
                    <td className="p-gutter-sm font-body text-body-sm tabular-nums">{row.reportsAgainst}</td>
                    <td className="p-gutter-sm font-body text-body-sm tabular-nums">{row.reportsMade}</td>
                    <td className="p-gutter-sm">
                      <button type="button" onClick={() => setUserId(row.id)} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {userId && <UserPanel id={userId} onClose={() => setUserId(null)} onChanged={() => load(q.trim())} />}
    </section>
  );
}

let accountReasonCache: Record<AccountStatus, Reason[]> | null = null;
const CHANGE_LABEL: Record<AccountStatus, string> = { restricted: 'Restrict', suspended: 'Suspend', active: 'Restore' };
const CHANGE_HELP: Record<AccountStatus, string> = {
  restricted: 'They can still sign in, browse and keep their listings up to date, but cannot post or edit listings, see owners’ numbers, report or ask for badges.',
  suspended: 'Signs them out everywhere and takes their listings out of search until the account is restored.',
  active: 'Lifts the limits. Listings held because of a suspension go back to where they were.',
};

function UserPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [item, setItem] = useState<UserDetail | null>(null);
  const [reasons, setReasons] = useState(accountReasonCache);
  const [error, setError] = useState('');
  const [to, setTo] = useState<AccountStatus | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    getAdminUser(id)
      .then((result) => setItem(result.item))
      .catch((e) => setError(problem(e, 'This account could not load.')));
  }, [id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!accountReasonCache) getUserReasons().then((result) => setReasons((accountReasonCache = result))).catch(() => undefined);
  }, []);

  const choices: AccountStatus[] = item ? (['restricted', 'suspended', 'active'] as AccountStatus[]).filter((status) => status !== item.status) : [];
  const liveListings = item?.listings.filter((row) => ['active', 'needs_confirmation', 'hidden', 'pending', 'queued'].includes(row.status)).length ?? 0;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!to || !reasonCode) return;
    if (to === 'suspended' && !window.confirm(`Suspend ${item?.name ?? 'this account'}? They are signed out and ${liveListings} listing${liveListings === 1 ? '' : 's'} leave search.`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await setUserStatus(id, { status: to, reasonCode, ...(note.trim() ? { note: note.trim() } : {}) });
      toast(`Account ${result.status}${result.listingsMoved ? ` · ${result.listingsMoved} listing${result.listingsMoved === 1 ? '' : 's'} moved` : ''}`);
      setTo(null);
      setReasonCode('');
      setNote('');
      load();
      onChanged();
    } catch (e) {
      setError(problem(e, 'The change was not saved.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer label="User" onClose={onClose} title={item?.name ?? 'User'}>
      {!item && <p className="font-body text-body-sm text-light-on-surface-variant">{error || 'Loading…'}</p>}
      {item && (
        <>
          <div className="flex flex-col gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low" data-account-status={item.status}>
            <span className="flex flex-wrap items-center gap-gutter-sm">
              {statusChip(item.status)}
              <span className="font-mono text-mono-md text-light-on-surface">{item.phone}</span>
              {item.roles.length > 0 && <span className="font-body text-body-sm text-light-on-surface-variant">{item.roles.join(', ')}</span>}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Member since {shortDate(item.memberSince)} · {item.activeSessions} signed-in device{item.activeSessions === 1 ? '' : 's'}
              {item.email ? ` · ${item.email}` : ''}
            </span>
            {item.statusReasonLabel && (
              <span className="font-body text-body-sm text-light-on-surface">
                {item.status === 'active' ? 'Last change' : 'Reason'}: {item.statusReasonLabel}
                {item.statusNote ? ` — “${item.statusNote}”` : ''} {item.statusChangedAt && `(${shortDate(item.statusChangedAt)}${item.statusChangedBy ? `, ${item.statusChangedBy}` : ''})`}
              </span>
            )}
            {item.appealUntil && item.status !== 'active' && <span className="font-body text-body-sm text-light-on-surface-variant">Can appeal until {shortDate(item.appealUntil)}</span>}
          </div>
          {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}

          <RolesBlock item={item} onChanged={() => { load(); onChanged(); }} />
          {item.staff ? (
            <Empty text="Staff account: it is not restricted or suspended here. Remove the staff role first." />
          ) : (
            item.status !== 'deleted' && (
              <form onSubmit={submit} className="flex flex-col gap-gutter-sm p-gutter-sm rounded border border-light-primary/40" aria-label="Change account status">
                <div className="flex flex-wrap gap-gutter-xs">
                  {choices.map((status) => (
                    <button
                      key={status}
                      type="button"
                      data-change={status}
                      onClick={() => {
                        setTo(status);
                        setReasonCode('');
                      }}
                      className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${to === status ? 'bg-light-primary text-light-on-primary' : status === 'suspended' ? 'border border-light-error text-light-error' : 'border border-light-outline text-light-on-surface'}`}
                    >
                      {CHANGE_LABEL[status]}
                    </button>
                  ))}
                </div>
                {to && (
                  <>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{CHANGE_HELP[to]}</p>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface">Reason (required; the person sees it)</span>
                      <select required value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className={field} name="accountReason">
                        <option value="">Choose a reason</option>
                        {reasons?.[to]?.map((reason) => (
                          <option key={reason.code} value={reason.code}>
                            {reason.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface">Note {reasonCode === 'other' ? '(required)' : '(optional)'}</span>
                      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} className={`${field} py-gutter-xs`} name="accountNote" />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !reasonCode || (reasonCode === 'other' && !note.trim())}
                      className={`self-start min-h-[40px] px-gutter-md rounded font-label text-label-lg disabled:opacity-50 ${to === 'suspended' ? 'bg-light-error text-light-on-error' : 'bg-light-primary text-light-on-primary'}`}
                    >
                      {busy ? 'Saving…' : `${CHANGE_LABEL[to]} account`}
                    </button>
                  </>
                )}
              </form>
            )
          )}

          <Block title={`Listings (${item.listings.length})`}>
            {item.listings.length === 0 ? (
              <Empty text="No listings." />
            ) : (
              <ul className="flex flex-col divide-y divide-light-outline-variant border border-light-outline-variant rounded" data-user-listings>
                {item.listings.map((row) => (
                  <li key={row.id} className="p-gutter-sm flex items-center justify-between gap-gutter-sm">
                    <a href={`/listing/${row.id}`} target="_blank" rel="noopener noreferrer" className="font-body text-body-md text-light-on-surface truncate hover:underline">
                      {row.title}
                    </a>
                    <span className="flex items-center gap-gutter-xs shrink-0">
                      {row.reports > 0 && chip('bg-warning-container text-on-warning-container', `${row.reports} report${row.reports === 1 ? '' : 's'}`)}
                      {chip('bg-light-surface-container-high text-light-on-surface-variant', row.status)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={`Reports on their listings (${item.reportsAgainst.length})`}>
            {item.reportsAgainst.length === 0 ? (
              <Empty text="None." />
            ) : (
              <ul className="flex flex-col gap-gutter-xs">
                {item.reportsAgainst.map((row) => (
                  <li key={row.id} className="font-body text-body-sm text-light-on-surface">
                    {REPORT_REASON[row.reason] ?? row.reason} · <span className="text-light-on-surface-variant">{row.listing.title}</span> · {row.outcome ? OUTCOME[row.outcome] ?? row.outcome : 'open'} · <span className="text-light-on-surface-variant">{shortDate(row.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={`Reports they made (${item.reportsMade.length})`}>
            {item.reportsMade.length === 0 ? (
              <Empty text="None." />
            ) : (
              <ul className="flex flex-col gap-gutter-xs">
                {item.reportsMade.map((row) => (
                  <li key={row.id} className="font-body text-body-sm text-light-on-surface">
                    {REPORT_REASON[row.reason] ?? row.reason} · <span className="text-light-on-surface-variant">{row.listing.title}</span> · {row.outcome ? OUTCOME[row.outcome] ?? row.outcome : 'open'}
                  </li>
                ))}
              </ul>
            )}
          </Block>
          {item.appeals.length > 0 && (
            <Block title="Appeals">
              <ul className="flex flex-col gap-gutter-xs">
                {item.appeals.map((row) => (
                  <li key={row.id} className="font-body text-body-sm text-light-on-surface">
                    {row.kind === 'account' ? 'Account' : 'Listing'} · {row.status} · <span className="text-light-on-surface-variant">{shortDate(row.createdAt)}</span>
                    <span className="block text-light-on-surface-variant">“{row.message}”</span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </>
      )}
    </Drawer>
  );
}

function AppealsList({ onOpenUser }: { onOpenUser: (id: string) => void }) {
  const toast = useToast();
  const [tab, setTab] = useState<'open' | 'decided'>('open');
  const [items, setItems] = useState<AppealItem[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setItems(null);
    getAppeals(tab)
      .then((result) => setItems(result.items))
      .catch((e) => {
        setItems([]);
        setError(problem(e, 'The appeals could not load.'));
      });
  }, [tab]);
  useEffect(load, [load]);
  const decide = async (appeal: AppealItem, outcome: 'upheld' | 'overturned') => {
    setBusy(appeal.id);
    setError('');
    try {
      await decideAppeal(appeal.id, { outcome, note: (notes[appeal.id] ?? '').trim() });
      toast(outcome === 'overturned' ? 'Appeal accepted. The person is told.' : 'Decision kept. The person is told.');
      load();
    } catch (e) {
      setError(problem(e, 'The decision was not saved.'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="p-gutter-md flex flex-col gap-gutter-sm">
      <Tabs value={tab} onChange={setTab} options={[['open', 'Waiting'], ['decided', 'Decided']]} />
      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      {items === null && <Empty text="Loading…" />}
      {items?.length === 0 && <Empty text={tab === 'open' ? 'No appeals waiting.' : 'No decided appeals yet.'} />}
      {items?.map((appeal) => (
        <article key={appeal.id} data-appeal={appeal.kind} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <span className="font-title text-title-md text-light-on-surface">
              {appeal.kind === 'account' ? 'Account decision' : `Removed listing: ${appeal.listing?.title ?? ''}`}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">{whenLabel(appeal.createdAt)}</span>
          </div>
          {appeal.user && (
            <span className="flex flex-wrap items-center gap-gutter-xs font-body text-body-sm text-light-on-surface">
              {appeal.user.name ?? '—'} · <span className="font-mono">{appeal.user.phone}</span> {statusChip(appeal.user.status)}
              <button type="button" onClick={() => onOpenUser(appeal.user!.id)} className="font-label text-label-md text-light-primary">
                Open account
              </button>
            </span>
          )}
          <p className="font-body text-body-md text-light-on-surface whitespace-pre-line">“{appeal.message}”</p>
          {appeal.status === 'open' ? (
            <>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">Reason for your decision (the person sees it)</span>
                <textarea rows={2} maxLength={1000} value={notes[appeal.id] ?? ''} onChange={(e) => setNotes((all) => ({ ...all, [appeal.id]: e.target.value }))} className={`${field} py-gutter-xs`} name="decisionNote" />
              </label>
              <div className="flex flex-wrap gap-gutter-xs">
                <button type="button" disabled={busy === appeal.id || (notes[appeal.id] ?? '').trim().length < 3} onClick={() => void decide(appeal, 'overturned')} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50">
                  Accept appeal
                </button>
                <button type="button" disabled={busy === appeal.id || (notes[appeal.id] ?? '').trim().length < 3} onClick={() => void decide(appeal, 'upheld')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline text-light-on-surface font-label text-label-md disabled:opacity-50">
                  Keep the decision
                </button>
              </div>
            </>
          ) : (
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {appeal.status === 'overturned' ? 'Accepted' : 'Decision kept'} {appeal.decidedAt && `on ${shortDate(appeal.decidedAt)}`}: {appeal.decisionNote}
            </span>
          )}
        </article>
      ))}
    </div>
  );
}

const ROLE_LABEL: Array<['field_agent' | 'moderator' | 'admin' | 'bulk_uploader', string, string]> = [
  ['field_agent', 'Field agent', 'Lists rooms for owners in assigned communities and records site visits.'],
  ['moderator', 'Moderator', 'Reviews listings and handles reports.'],
  ['admin', 'Admin', 'Everything a moderator does, plus users, appeals and field agents.'],
  ['bulk_uploader', 'Bulk uploader', 'NGOs, government offices and school proprietors: may import listings from a spreadsheet (when bulk upload is on). Not a staff role.'],
];

/** Super admin only: "adding a team later means assigning a role, not changing code". */
function RolesBlock({ item, onChanged }: { item: UserDetail; onChanged: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!user?.roles.includes('super_admin') || item.id === user.id || item.roles.includes('super_admin') || item.status !== 'active') return null;
  const toggle = async (role: 'field_agent' | 'moderator' | 'admin' | 'bulk_uploader', grant: boolean) => {
    if (grant && role !== 'bulk_uploader' && !window.confirm(`Make ${item.name ?? 'this person'} a ${role.replace('_', ' ')}? They will need an authenticator app to open the admin area.`)) return;
    setBusy(true);
    try {
      await setRole(item.id, role, grant);
      toast(grant ? 'Role given' : 'Role removed');
      onChanged();
    } catch (e) {
      toast(problem(e, 'The role was not changed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Block title="Staff roles">
      <ul className="flex flex-col gap-gutter-xs" data-roles>
        {ROLE_LABEL.map(([role, label, help]) => {
          const has = item.roles.includes(role);
          return (
            <li key={role} className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant">
              <span className="flex flex-col">
                <span className="font-label text-label-md text-light-on-surface">{label}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">{help}</span>
              </span>
              <button type="button" disabled={busy} data-role={role} onClick={() => void toggle(role, !has)} className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${has ? 'border border-light-outline text-light-on-surface' : 'bg-light-primary text-light-on-primary'}`}>
                {has ? 'Remove' : 'Give role'}
              </button>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}
