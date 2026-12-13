import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ApiError,
  decideListing,
  getAdminListing,
  getAdminOverview,
  getReasonCodes,
  getMfaStatus,
  getReviewQueue,
  type AdminListing,
  type AdminOverview,
  type MfaStatus,
  type QueueItem,
  type ReasonCodes,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { priceLabel, shortDate, whenLabel } from '../ui/format';
import { useToast } from '../ui/state';
import { AddedCommunitiesSection, ExchangeRateSection, FeedbackSection, MessagesSection } from './AdminExtras';
import { VerificationSection } from './AdminVerify';
import { MfaGate } from './AdminMfa';
import { SettingsAuditSection } from './AdminSettings';
import { ReportsSection, UsersSection } from './AdminReports';
import { AgentsSection, FieldWorkSection, confirmationChip } from './AdminField';
import { CategoriesSection, LocationsSection } from './AdminLocations';
import { PaymentsAdminSection } from './Payments';
import { PromotionsReviewSection } from './Promotions';
import { DisputesAdminSection } from './Disputes';
import { AgentApplicationsSection } from './AgentPortal';
import { ChatReportsSection, ReviewReportsSection } from './AdminChat';

const STAFF = ['super_admin', 'admin', 'moderator', 'field_agent'];
type QueueName = 'pending' | 'queued' | 'suspended';
const QUEUE_TABS: Array<[QueueName, string]> = [
  ['pending', 'Pending review'],
  ['queued', 'In line (daily cap)'],
  ['suspended', 'On hold (reports)'],
];
const FLAG_TEXT: Record<string, string> = { duplicate_image: 'Photo used by another account', scam_phrase: 'Scam wording' };

/**
 * Admin overview and the listing review queue (admin_overview_queue mockup), REQ-MOD-001.
 * Only staff roles reach it; the API checks the role on every call.
 */
export function AdminPage() {
  const { user, loading } = useAuth();
  const toast = useToast();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [queue, setQueue] = useState<QueueName>('pending');
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // A field agent only has Field work; everyone else starts on the overview.
  const fieldOnly = Boolean(user?.roles.includes('field_agent') && !user.roles.some((role) => ['super_admin', 'admin', 'moderator'].includes(role)));
  const [view, setView] = useState<'overview' | 'reports' | 'users' | 'field' | 'agents' | 'places' | 'verify' | 'settings'>(fieldOnly ? 'field' : 'overview');
  // The roles can arrive after the first render (sign-in still loading): move an agent to Field work then.
  useEffect(() => {
    if (fieldOnly) setView('field');
  }, [fieldOnly]);
  // "Open in Users" from a report case.
  const [openUserId, setOpenUserId] = useState<string | null>(null);
  const clearOpenUser = useCallback(() => setOpenUserId(null), []);
  // REQ-ADM-001: the two-step check (authenticator app) before anything loads.
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const loadMfa = useCallback(() => {
    getMfaStatus()
      .then(setMfa)
      .catch(() => setMfa({ staff: true, required: true, enrolled: true, verified: false, verifiedUntil: null, lockedUntil: null }));
  }, []);

  const refresh = useCallback(() => {
    getAdminOverview().then(setOverview).catch(() => setError('The overview could not load.'));
    setItems(null);
    getReviewQueue(queue)
      .then((result) => setItems(result.items))
      .catch((e) => {
        setItems([]);
        // 8 hours passed since the code: ask again.
        if (e instanceof ApiError && (e.code === 'mfa_required' || e.code === 'mfa_setup_required')) return loadMfa();
        setError(e instanceof ApiError ? e.message : 'The queue could not load.');
      });
  }, [queue, loadMfa]);

  const isStaff = Boolean(user?.roles.some((role) => STAFF.includes(role)));
  const gated = !mfa || (mfa.required && !mfa.verified);
  useEffect(() => {
    if (isStaff) loadMfa();
  }, [isStaff, loadMfa]);
  // Load the overview, and load it again each time someone comes back to it from another view.
  useEffect(() => {
    if (isStaff && !gated && !fieldOnly && view === 'overview') refresh();
  }, [isStaff, gated, fieldOnly, view, refresh]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/admin" replace />;
  if (!isStaff) {
    return (
      <main className="min-h-screen flex items-center justify-center p-gutter-md bg-light-surface">
        <div className="max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col gap-gutter-sm">
          <Icon name="lock" className="text-light-on-surface-variant text-[36px] mx-auto" />
          <h1 className="font-title text-title-lg">Staff only</h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">This area is for MonKpa staff.</p>
          <Link to="/" className="font-label text-label-md text-light-primary">
            Go to the home page
          </Link>
        </div>
      </main>
    );
  }

  if (!mfa) return null;
  if (gated) return <MfaGate status={mfa} onDone={loadMfa} />;

  const m = overview?.metrics;
  const metrics: Array<[string, string, string]> = m
    ? [
        ['Registered users', String(m.users), 'text-light-on-surface'],
        ['Total listings', String(m.listings), 'text-light-on-surface'],
        ['Active listings', String(m.active), 'text-light-secondary'],
        ['Pending review', String(m.pending), 'text-warning'],
        ['In line', String(m.queued), 'text-warning'],
        ['Rejected', String(m.rejected), 'text-light-error'],
        ['Verified / Certified', `${m.verified} / ${m.certified}`, 'text-light-primary'],
        ['Open reports', String(m.openReports), 'text-warning'],
        ['On hold', String(m.suspended), 'text-light-error'],
        ['Confirmations due', String(m.confirmationsDue), 'text-warning'],
        ['Submitted today', String(m.submittedToday), 'text-light-on-surface'],
      ]
    : [];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface">
      <aside className="w-full lg:w-[250px] shrink-0 bg-light-primary text-light-on-primary p-gutter-md flex flex-col justify-between gap-gutter-lg">
        <div className="flex flex-col gap-gutter-lg">
          <Link to="/admin" className="flex items-center gap-gutter-sm">
            <span className="w-9 h-9 rounded bg-light-on-primary/15 flex items-center justify-center shrink-0">
              <Icon name="verified_user" className="text-[20px]" />
            </span>
            <div className="flex flex-col">
              <span className="font-headline text-title-lg leading-none">MonKpa Admin</span>
              <span className="font-body text-body-sm text-light-on-primary-container leading-none mt-0.5">Restricted route</span>
            </div>
          </Link>
          <nav aria-label="Admin navigation" className="flex flex-row lg:flex-col gap-gutter-xs overflow-x-auto">
            {(
              [
                ['overview', 'grid_view', 'Overview & Queue'],
                ['reports', 'flag', 'Reports & Cases'],
                ['users', 'group', 'Users & Appeals'],
                ['field', 'my_location', 'Field work'],
                ['agents', 'pin_drop', 'Field agents'],
                ['places', 'map', 'Locations & Categories'],
                ['verify', 'verified_user', 'Review & Verify'],
                ['settings', 'tune', 'Settings & Audit'],
              ] as const
            ).map(([key, icon, label]) => {
              // Moderators handle reports; users and appeals are for the super admin and admins.
              if (fieldOnly && key !== 'field') return null;
              if (key === 'field' && !user.roles.some((role) => ['field_agent', 'super_admin', 'admin'].includes(role))) return null;
              const allowed =
                key === 'overview' ||
                (key === 'field' && user.roles.includes('field_agent')) ||
                (key === 'agents' && user.roles.includes('admin')) ||
                (key === 'places' && user.roles.includes('admin')) ||
                user.roles.includes('super_admin') ||
                (key === 'reports' && user.roles.some((role) => role === 'admin' || role === 'moderator')) ||
                (key === 'users' && user.roles.includes('admin'));
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!allowed}
                  aria-current={view === key ? 'page' : undefined}
                  title={allowed ? undefined : 'For the super admin'}
                  onClick={() => setView(key)}
                  className={`inline-flex items-center gap-gutter-sm min-h-[40px] px-gutter-sm rounded font-label text-label-md shrink-0 text-left ${
                    view === key ? 'bg-light-on-primary/20 text-light-on-primary' : 'text-light-on-primary-container hover:bg-light-on-primary/10 disabled:opacity-50 disabled:hover:bg-transparent'
                  }`}
                >
                  <Icon name={icon} className="text-[18px]" />
                  {label}
                </button>
              );
            })}
            <Link to="/" className="inline-flex items-center gap-gutter-sm min-h-[40px] px-gutter-sm rounded text-light-on-primary-container hover:bg-light-on-primary/10 font-label text-label-md shrink-0">
              <Icon name="arrow_back" className="text-[18px]" />
              Back to site
            </Link>
          </nav>
        </div>
        <div className="hidden lg:flex flex-col gap-gutter-xs pt-gutter-md border-t border-light-on-primary/20">
          <span className="font-title text-title-md">{user.displayName ?? 'Staff'}</span>
          <span className="font-body text-body-sm text-light-on-primary-container">{user.roles.includes('super_admin') ? 'Super admin' : user.roles.includes('admin') ? 'Admin' : user.roles.includes('moderator') ? 'Moderator' : 'Field agent'}</span>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md lg:px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-md">
          <span className="font-body text-body-sm text-light-on-surface-variant">{fieldOnly ? 'Field agent' : `All 15 counties · Review-All ${overview?.reviewAll === false ? 'OFF' : 'ON'}`}</span>
          <div className="flex items-center gap-gutter-sm">
            {Boolean(m?.scamAlerts) && (
              <button type="button" onClick={() => setView('reports')} className="inline-flex items-center gap-gutter-xs px-gutter-sm py-1 rounded bg-light-error-container text-light-on-error-container font-label text-label-sm">
                <Icon name="flag" className="text-[14px]" />
                {m!.scamAlerts} Scam alert{m!.scamAlerts === 1 ? '' : 's'}
              </button>
            )}
            {!fieldOnly && (
              <button type="button" onClick={refresh} className="px-gutter-sm py-1 rounded bg-light-surface-container-low font-label text-label-md text-light-on-surface">
                Refresh
              </button>
            )}
          </div>
        </header>
        <main className="flex-1 p-gutter-md lg:p-gutter-lg flex flex-col gap-gutter-lg">
          <h1 className="font-headline text-headline-lg text-light-on-surface">{view === 'verify' ? 'Review & Verify' : view === 'settings' ? 'Settings & Audit' : view === 'reports' ? 'Reports & Cases' : view === 'users' ? 'Users & Appeals' : view === 'field' ? 'Field work' : view === 'agents' ? 'Field agents' : view === 'places' ? 'Locations & Categories' : 'Platform Overview'}</h1>
          {error && (
            <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
              {error}
            </p>
          )}
          {view === 'field' ? (
            <FieldWorkSection />
          ) : view === 'agents' ? (
            <AgentsSection />
          ) : view === 'places' ? (
            <>
              <CategoriesSection />
              <LocationsSection />
              <AddedCommunitiesSection />
            </>
          ) : view === 'reports' ? (
            <>
              <ReportsSection
                onOpenUser={(id) => {
                  setOpenUserId(id);
                  setView('users');
                }}
              />
              <ChatReportsSection />
              <ReviewReportsSection />
              <PromotionsReviewSection />
              <DisputesAdminSection />
            </>
          ) : view === 'users' ? (
            <>
              <UsersSection openUserId={openUserId} onUserOpened={clearOpenUser} />
              <AgentApplicationsSection />
            </>
          ) : view === 'settings' ? (
            <>
              <PaymentsAdminSection />
              <SettingsAuditSection />
            </>
          ) : view === 'verify' ? (
            <VerificationSection />
          ) : (
            <>
              <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-gutter-sm" aria-label="Platform metrics">
                {metrics.map(([label, value, color]) => (
                  <div key={label} className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-sm flex flex-col">
                    <span className="font-label text-label-sm text-light-on-surface-variant">{label}</span>
                    <span className={`font-headline text-headline-md tabular-nums ${color}`}>{value}</span>
                  </div>
                ))}
              </section>
  
              <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
                <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
                  <h2 className="font-title text-title-lg text-light-on-surface">Listing Moderation Queue</h2>
                  <div className="flex flex-wrap gap-gutter-xs" role="tablist">
                    {QUEUE_TABS.map(([name, label]) => (
                      <button
                        key={name}
                        type="button"
                        role="tab"
                        aria-selected={queue === name}
                        onClick={() => setQueue(name)}
                        className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${queue === name ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
                      <tr>
                        {['Listing', 'Lister', 'Location', 'Price', 'Risk', 'Waiting', 'Actions'].map((heading) => (
                          <th key={heading} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-light-outline-variant">
                      {items === null && (
                        <tr>
                          <td colSpan={7} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">
                            Loading…
                          </td>
                        </tr>
                      )}
                      {items?.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">
                            Nothing waiting here.
                          </td>
                        </tr>
                      )}
                      {items?.map((item) => (
                        <tr key={item.id} className="align-top">
                          <td className="p-gutter-sm">
                            <div className="flex items-center gap-gutter-sm min-w-[220px]">
                              <span className="w-12 h-12 rounded overflow-hidden bg-light-surface-container-high shrink-0">{item.coverUrl && <img src={item.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
                              <div className="flex flex-col min-w-0">
                                <span className="font-title text-title-md text-light-on-surface truncate">{item.title}</span>
                                <span className="font-body text-body-sm text-light-on-surface-variant">
                                  {item.category.label} · {item.photos} photos
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="p-gutter-sm">
                            <div className="flex flex-col">
                              <span className="font-body text-body-md text-light-on-surface">{item.lister.name ?? '—'}</span>
                              <span className="font-mono text-mono-md text-light-on-surface-variant">{item.lister.phone}</span>
                            </div>
                          </td>
                          <td className="p-gutter-sm font-body text-body-sm text-light-on-surface">{item.place}</td>
                          <td className="p-gutter-sm font-body text-body-sm text-light-on-surface tabular-nums">{priceLabel(item.priceAmountMinor, item.currency, item.pricePeriod)}</td>
                          <td className="p-gutter-sm">
                            {item.onBehalf && <div className="mb-gutter-xs">{confirmationChip(item.onBehalf.confirmation)}</div>}
                            {item.riskFlags.length === 0 && item.openReports === 0 ? (
                              <span className="px-gutter-xs py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm">Low</span>
                            ) : (
                              <div className="flex flex-col gap-gutter-xs">
                                {item.riskFlags.map((flag) => (
                                  <span key={flag} className="px-gutter-xs py-0.5 rounded-sm bg-light-error-container text-light-on-error-container font-label text-label-sm">
                                    {FLAG_TEXT[flag] ?? flag}
                                  </span>
                                ))}
                                {item.openReports > 0 && (
                                  <span className="px-gutter-xs py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">
                                    {item.openReports} open report{item.openReports === 1 ? '' : 's'}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-gutter-sm font-body text-body-sm text-light-on-surface-variant">{whenLabel(item.waitingSince)}</td>
                          <td className="p-gutter-sm">
                            <button type="button" onClick={() => setOpenId(item.id)} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
                              Review
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
  
              {user.roles.includes('super_admin') && overview?.rate?.stale && (
                <div role="alert" data-rate-warning className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-md rounded-md border border-warning bg-warning-container text-on-warning-container">
                  <span className="flex items-center gap-gutter-sm font-body text-body-md">
                    <Icon name="info" className="text-[20px]" />
                    {overview.rate.effectiveAt
                      ? `The USD/LRD rate is ${overview.rate.ageDays} days old (set ${shortDate(overview.rate.effectiveAt)}). Set today's rate so "≈" prices stay right.`
                      : 'No USD/LRD rate is set. Price filters only find listings in their own currency until you set one.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => document.querySelector('section[aria-label="Exchange rate"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    className="press min-h-[36px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md"
                  >
                    Set today’s rate
                  </button>
                </div>
              )}
              {user.roles.includes('super_admin') && (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-gutter-lg items-start">
                  <ExchangeRateSection />
                  <MessagesSection />
                </div>
              )}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-gutter-lg items-start">
                <FeedbackSection />
              </div>
            </>
          )}
        </main>
      </div>

      {openId && (
        <ReviewPanel
          id={openId}
          onClose={() => setOpenId(null)}
          onDone={(message) => {
            setOpenId(null);
            toast(message);
            refresh();
          }}
        />
      )}
    </div>
  );
}

/** One listing in full, with the approve / reject decision and its reason code. */
function ReviewPanel({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (message: string) => void }) {
  const [item, setItem] = useState<AdminListing | null>(null);
  const [codes, setCodes] = useState<ReasonCodes | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState(0);

  useEffect(() => {
    getAdminListing(id).then(setItem).catch(() => setError('This listing could not load.'));
    getReasonCodes().then(setCodes).catch(() => undefined);
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const choose = (next: 'approve' | 'reject') => {
    setDecision(next);
    setError('');
    const list = next === 'approve' ? codes?.approve : codes?.reject;
    const preferred = next === 'approve' ? (item?.status === 'suspended' ? 'cleared_after_report' : 'checks_passed') : item?.status === 'suspended' ? 'removed_for_fraud' : '';
    setReasonCode(list?.some((code) => code.code === preferred) ? preferred : '');
  };

  const confirm = async () => {
    if (!decision || !item) return;
    if (!reasonCode) {
      setError('Choose a reason. It is recorded in the audit log.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await decideListing(item.id, decision, reasonCode, note);
      onDone(result.status === 'active' ? 'Approved: the listing is live.' : result.status === 'closed' ? 'Removed.' : 'Rejected: the lister sees your reason.');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The decision could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const photos = item?.media.filter((row) => row.kind === 'photo') ?? [];
  const video = item?.media.find((row) => row.kind === 'video');
  const show = (value: AdminListing['details'][number]) => {
    if (value.value === null || value.value === undefined || value.value === '') return '—';
    if (value.options) return value.options.find((option) => option.value === value.value)?.label ?? String(value.value);
    if (typeof value.value === 'boolean') return value.value ? 'Yes' : 'No';
    return String(value.value);
  };
  const suspended = item?.status === 'suspended';

  return (
    <div className="fixed inset-0 z-50 bg-light-scrim/50 flex justify-end" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Review listing" onClick={(e) => e.stopPropagation()} className="w-full max-w-[560px] h-full overflow-y-auto bg-light-surface-container-lowest border-l border-light-outline-variant flex flex-col">
        <div className="sticky top-0 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between">
          <h2 className="font-headline text-headline-md text-light-on-surface">Review listing</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant">
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>
        {!item && <p className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">{error || 'Loading…'}</p>}
        {item && (
          <div className="p-gutter-md flex flex-col gap-gutter-md">
            {photos.length > 0 && (
              <div className="flex flex-col gap-gutter-xs">
                <div className="h-64 rounded overflow-hidden bg-light-surface-container-high">
                  <img src={photos[photo]?.url ?? ''} alt={`Photo ${photo + 1}`} className="w-full h-full object-contain" />
                </div>
                <div className="grid grid-cols-5 gap-gutter-xs">
                  {photos.map((row, index) => (
                    <button key={row.id} type="button" onClick={() => setPhoto(index)} className={`h-14 rounded overflow-hidden ${index === photo ? 'border-2 border-light-primary' : 'border border-light-outline-variant'}`}>
                      <img src={row.thumbUrl ?? row.url ?? ''} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
                {video?.url && (
                  <a href={video.url} target="_blank" rel="noopener noreferrer" className="font-label text-label-md text-light-primary">
                    Open walkthrough video
                  </a>
                )}
              </div>
            )}
            {item.onBehalf && (
              <div data-on-behalf className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-gutter-xs">
                <span className="flex flex-wrap items-center gap-gutter-xs font-label text-label-md text-light-on-surface">
                  Listed for the owner by {item.onBehalf.agentName ?? 'a field agent'} {confirmationChip(item.onBehalf.confirmation)}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  Consent: {item.onBehalf.method}, {shortDate(item.onBehalf.consentAt)}
                  {item.onBehalf.note ? ` — “${item.onBehalf.note}”` : ''}
                </span>
                {item.onBehalf.confirmation !== 'confirmed' && <span className="font-body text-body-sm text-light-on-surface">It can be approved once the owner confirms by the SMS link.</span>}
              </div>
            )}
            {item.riskFlags.length > 0 && (
              <div className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
                Risk: {item.riskFlags.map((flag) => FLAG_TEXT[flag] ?? flag).join(', ')}
              </div>
            )}
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {item.category.label} · {item.status}
              </span>
              <h3 className="font-title text-title-lg text-light-on-surface">{item.title}</h3>
              <span className="font-headline text-headline-md text-light-primary tabular-nums">{priceLabel(item.priceAmountMinor, item.currency, item.pricePeriod)}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {[item.place.community, item.place.district, item.place.county].filter(Boolean).join(', ')} · pin {item.lat?.toFixed(5)}, {item.lng?.toFixed(5)}{' '}
                {item.lat !== null && item.lng !== null && (
                  <a className="text-light-primary underline" href={`https://www.openstreetmap.org/?mlat=${item.lat}&mlon=${item.lng}#map=17/${item.lat}/${item.lng}`} target="_blank" rel="noopener noreferrer">
                    open map
                  </a>
                )}
              </span>
              <p className="font-body text-body-md text-light-on-surface whitespace-pre-line">{item.description}</p>
            </div>
            {item.details.length > 0 && (
              <div className="grid grid-cols-2 gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant">
                {item.details.map((detail) => (
                  <div key={detail.key} className="flex flex-col">
                    <span className="font-label text-label-sm text-light-on-surface-variant">{detail.label}</span>
                    <span className="font-body text-body-md text-light-on-surface">{show(detail)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
              <span className="font-title text-title-md text-light-on-surface">Lister</span>
              <span className="font-body text-body-md text-light-on-surface">{item.lister.name ?? '—'}</span>
              <span className="font-mono text-mono-md text-light-on-surface">
                <a href={`tel:${item.lister.phone}`} className="text-light-primary">
                  {item.lister.phone}
                </a>
                {item.lister.whatsapp && item.lister.whatsapp !== item.lister.phone ? ` · WhatsApp ${item.lister.whatsapp}` : ''}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.lister.phoneConfirmed ? 'Phone confirmed' : 'Phone not confirmed'} · member since {shortDate(item.lister.memberSince)} · {item.lister.otherListings} other listing{item.lister.otherListings === 1 ? '' : 's'}
              </span>
            </div>
            {item.reports.length > 0 && (
              <div className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-light-on-surface">Reports</span>
                {item.reports.map((report) => (
                  <span key={report.id} className="font-body text-body-sm text-light-on-surface">
                    {shortDate(report.createdAt)} · {report.reason.replace('_', ' ')}
                    {report.note ? `: “${report.note}”` : ''} {report.open ? '(open)' : ''}
                  </span>
                ))}
              </div>
            )}
            <details className="p-gutter-sm rounded border border-light-outline-variant">
              <summary className="font-title text-title-md text-light-on-surface cursor-pointer">History</summary>
              <ul className="pt-gutter-xs flex flex-col gap-gutter-xs">
                {item.history.map((row) => (
                  <li key={row.occurredAt + row.toStatus} className="font-body text-body-sm text-light-on-surface-variant">
                    {shortDate(row.occurredAt)} · {row.fromStatus ?? 'new'} → {row.toStatus}
                    {row.reasonCode ? ` (${row.reasonCode})` : ''}
                    {row.note ? `: ${row.note}` : ''}
                  </li>
                ))}
              </ul>
            </details>

            <div className="sticky bottom-0 bg-light-surface-container-lowest border-t border-light-outline-variant pt-gutter-sm flex flex-col gap-gutter-sm">
              {decision && (
                <>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface-variant">Reason (recorded in the audit log)</span>
                    <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className="min-h-[44px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md">
                      <option value="">Choose a reason…</option>
                      {(decision === 'approve' ? codes?.approve : codes?.reject)?.map((code) => (
                        <option key={code.code} value={code.code}>
                          {code.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface-variant">Note {decision === 'reject' ? '(shown to the lister)' : '(optional)'}</span>
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className="px-gutter-sm py-gutter-xs rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md" />
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
                  {error}
                </p>
              )}
              <div className="flex items-center justify-end gap-gutter-sm">
                {decision ? (
                  <>
                    <button type="button" onClick={() => setDecision(null)} className="min-h-[40px] px-gutter-md rounded border border-light-outline-variant font-label text-label-md">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void confirm()}
                      className={`min-h-[40px] px-gutter-md rounded font-label text-label-md disabled:opacity-60 ${decision === 'approve' ? 'bg-light-primary text-light-on-primary' : 'bg-light-error text-light-on-error'}`}
                    >
                      {busy ? 'Saving…' : `Confirm ${decision === 'approve' ? (suspended ? 'clear' : 'approve') : suspended ? 'removal' : 'reject'}`}
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => choose('reject')} className="min-h-[40px] px-gutter-md rounded border border-light-error text-light-error font-label text-label-md">
                      {suspended ? 'Remove for fraud' : 'Reject'}
                    </button>
                    <button type="button" onClick={() => choose('approve')} className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md">
                      {suspended ? 'Clear and restore' : 'Approve'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
