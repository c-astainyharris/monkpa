import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ApiError, confirmAvailability, getDashboard, getListingStats, type DashboardOverview, type ListingStats } from '../api';
import { useAuth } from '../auth';
import { Icon, type IconName } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BackHeader, BottomNav, Page, SiteFooter, StatusCard } from '../ui/Shell';
import { priceLabel, shortDate, whenLabel } from '../ui/format';
import { useToast } from '../ui/state';

/** REQ-DASH-001 (lister_dashboard_desktop and lister_analytics_mobile mockups). */

const STATUS_CHIP: Record<string, [string, string]> = {
  active: ['Active', 'bg-success-container text-on-success-container'],
  needs_confirmation: ['Not recently confirmed', 'bg-warning-container text-on-warning-container'],
  hidden: ['Hidden', 'bg-warning-container text-on-warning-container'],
  pending: ['Pending approval', 'bg-light-primary/10 text-light-primary'],
  queued: ['In line for review', 'bg-light-primary/10 text-light-primary'],
  rejected: ['Needs changes', 'bg-light-error-container text-light-on-error-container'],
  draft: ['Draft', 'bg-light-surface-container-high text-light-on-surface-variant'],
  closed: ['Rented / sold', 'bg-light-surface-container-high text-light-on-surface-variant'],
  expired: ['Expired', 'bg-light-surface-container-high text-light-on-surface-variant'],
  suspended: ['Suspended', 'bg-light-error-container text-light-on-error-container'],
};

function Chip({ status }: { status: string }) {
  const [label, tone] = STATUS_CHIP[status] ?? [status, 'bg-light-surface-container-high'];
  return <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm whitespace-nowrap ${tone}`}>{label}</span>;
}

function Tile({ label, value, icon, hint }: { label: string; value: number | string; icon: IconName; hint?: string }) {
  return (
    <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-sm flex flex-col gap-0.5" data-tile={label}>
      <span className="flex items-center gap-gutter-xs font-label text-label-sm text-light-on-surface-variant">
        <Icon name={icon} className="text-[16px] text-light-primary" />
        {label}
      </span>
      <span className="font-headline text-headline-md text-light-on-surface tabular-nums">{typeof value === 'number' ? value.toLocaleString('en-US') : value}</span>
      {hint && <span className="font-body text-body-sm text-light-on-surface-variant">{hint}</span>}
    </div>
  );
}

function TapNote({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low font-body text-body-sm text-light-on-surface-variant">
      <Icon name="info" className="text-[18px] shrink-0" />
      {text}
    </p>
  );
}

export function DashboardPage() {
  const { user, loading } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    getDashboard()
      .then(setData)
      .catch(() => setError('Your dashboard could not load. Check your connection and try again.'));
  }, []);
  useEffect(() => {
    if (user) load();
  }, [user, load]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/dashboard" replace />;

  const confirm = async (id: string) => {
    setBusy(id);
    try {
      await confirmAvailability(id);
      toast('Thanks: your listing is confirmed for another round.');
      load();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy('');
    }
  };

  const m = data?.last30Days;
  return (
    <Page>
      <BackHeader title="Dashboard" fallback="/account" />
      <main className="page-enter flex-1 w-full md:max-w-site md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-end justify-between gap-gutter-sm">
          <div className="flex flex-col">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface">Welcome back{user.displayName ? `, ${user.displayName}` : ''}</h1>
            <span className="font-body text-body-sm text-light-on-surface-variant">Free launch plan · figures for the last 30 days</span>
          </div>
          <Link to="/create-listing" className="press inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
            <Icon name="add" className="text-[18px]" />
            Post a listing
          </Link>
        </div>

        {error && <StatusCard icon="error" title={error} />}
        {!data && !error && [0, 1].map((key) => <span key={key} className="skeleton h-28 rounded-md" aria-hidden="true" />)}

        {data && (
          <>
            {data.attention.length > 0 && (
              <section aria-label="Needs your attention" className="flex flex-col gap-gutter-xs">
                {data.attention.map((item) => (
                  <div key={`${item.kind}-${item.listingId}`} data-attention={item.kind} className={`animate-fade-up flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm rounded-md border ${item.kind === 'rejected' ? 'border-light-error bg-light-error-container/40' : 'border-warning bg-warning-container'}`}>
                    <div className="flex items-start gap-gutter-sm min-w-0">
                      <Icon name={item.kind === 'rejected' ? 'error' : item.kind === 'verification_needs_info' ? 'upload_file' : 'schedule'} className="text-[20px] shrink-0 text-light-on-surface" />
                      <div className="flex flex-col min-w-0">
                        <span className="font-title text-title-md text-light-on-surface truncate">{item.title}</span>
                        <span className="font-body text-body-sm text-light-on-surface">
                          {item.detail}
                          {item.kind === 'confirm_due' && item.dueAt ? ` Due ${whenLabel(item.dueAt)}.` : ''}
                        </span>
                      </div>
                    </div>
                    {item.kind === 'confirm_due' || item.kind === 'confirm_overdue' ? (
                      <button type="button" disabled={busy === item.listingId} onClick={() => void confirm(item.listingId)} className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60">
                        {busy === item.listingId ? 'Confirming…' : 'Confirm still available'}
                      </button>
                    ) : item.kind === 'verification_needs_info' ? (
                      <Link to={`/my-listings/${item.listingId}/verify`} className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-md">
                        Send proof
                      </Link>
                    ) : (
                      <Link to={`/my-listings/${item.listingId}/edit`} className="press min-h-[40px] px-gutter-md rounded border border-light-primary text-light-primary inline-flex items-center font-label text-label-md">
                        Fix and resubmit
                      </Link>
                    )}
                  </div>
                ))}
              </section>
            )}

            <section aria-label="Listing and lead overview" className="flex flex-col gap-gutter-sm">
              <h2 className="font-title text-title-lg text-light-on-surface">Listing &amp; lead overview</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
                <Tile label="Total listings" value={data.counts.total} icon="house" />
                <Tile label="Active listings" value={data.counts.active} icon="check_circle" />
                <Tile label="Pending approval" value={data.counts.pending} icon="schedule" />
                <Tile label="Needs changes" value={data.counts.rejected} icon="error" />
                <Tile label="Views (30 days)" value={m!.views} icon="visibility" hint="Once per person a day" />
                <Tile label="Phone reveals" value={m!.reveals} icon="call" />
                <Tile label="Call taps" value={m!.callTaps} icon="call" />
                <Tile label="WhatsApp taps" value={m!.whatsappTaps} icon="chat" />
                <Tile label="People who reached out" value={m!.leads} icon="person" />
                <Tile label="Saved by seekers" value={data.saves} icon="favorite" />
                <Tile label="Confirmations due" value={data.confirmationsDue} icon="event" />
              </div>
              <TapNote text={data.tapNote} />
            </section>

            <section aria-label="Recent listing activity" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
              <div className="px-gutter-md py-gutter-sm border-b border-light-outline-variant flex items-center justify-between">
                <h2 className="font-title text-title-lg text-light-on-surface">Recent listing activity</h2>
                <Link to="/my-listings" className="font-label text-label-md text-light-primary">
                  Manage all listings
                </Link>
              </div>
              {data.recent.length === 0 && (
                <p className="p-gutter-md font-body text-body-md text-light-on-surface-variant">
                  No listings yet. <Link to="/create-listing" className="text-light-primary underline">Post your first one</Link>: it is free during the launch year.
                </p>
              )}
              <ul className="divide-y divide-light-outline-variant">
                {data.recent.map((item) => (
                  <li key={item.id} className="p-gutter-sm flex items-center gap-gutter-sm">
                    <div className="w-14 h-14 rounded overflow-hidden shrink-0 bg-light-surface-container-high">
                      <ListingPhoto url={item.coverUrl ?? undefined} alt={item.title} compact />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col">
                      <span className="font-title text-title-md text-light-on-surface truncate">{item.title}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                        {priceLabel(item.priceAmountMinor, item.currency, item.pricePeriod)}
                        {item.verificationLevel !== 'none' ? ` · ${item.verificationLevel === 'certified' ? 'Certified' : 'Verified'}` : ''}
                        {item.lastConfirmedAt ? ` · confirmed ${whenLabel(item.lastConfirmedAt)}` : ` · updated ${whenLabel(item.updatedAt)}`}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface">
                        {item.last30Days.views} views · {item.last30Days.callTaps} call taps · {item.last30Days.whatsappTaps} WhatsApp taps · {item.saves} saves
                      </span>
                    </div>
                    <div className="flex flex-col items-end gap-gutter-xs shrink-0">
                      <Chip status={item.status} />
                      {(item.status === 'active' || item.status === 'needs_confirmation') && (
                        <Link to={`/my-listings/${item.id}/analytics`} className="font-label text-label-sm text-light-primary">
                          Analytics
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

/** One listing's figures by day (lister_analytics_mobile). */
export function ListingAnalyticsPage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const [days, setDays] = useState<7 | 30>(7);
  const [data, setData] = useState<ListingStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setData(null);
    getListingStats(id, days)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? 'This listing was not found in your account.' : 'Figures could not load.'));
  }, [user, id, days]);

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/my-listings/${id}/analytics`} replace />;

  return (
    <Page>
      <BackHeader title="Listing analytics" fallback="/dashboard" />
      <main className="page-enter flex-1 w-full md:max-w-2xl md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-md">
        {error && <StatusCard icon="error" title={error} />}
        {!data && !error && <span className="skeleton h-40 rounded-md" aria-hidden="true" />}
        {data && (
          <>
            <div className="flex flex-col">
              <h1 className="font-title text-title-lg text-light-on-surface">{data.listing.title}</h1>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {data.listing.place ? `${data.listing.place} · ` : ''}posted {shortDate(data.listing.createdAt)}
              </span>
            </div>
            <TapNote text="Metrics track contact taps (when a signed-in seeker taps Call or WhatsApp). Taps do not guarantee a completed conversation." />
            <div className="flex gap-gutter-xs" role="tablist">
              {([7, 30] as const).map((value) => (
                <button key={value} type="button" role="tab" aria-selected={days === value} onClick={() => setDays(value)} className={`min-h-[36px] px-gutter-md rounded font-label text-label-md ${days === value ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}>
                  Last {value} days
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <Tile label="Listing views" value={data.totals.views} icon="visibility" />
              <Tile label="Phone reveals" value={data.totals.reveals} icon="call" />
              <Tile label="Call taps" value={data.totals.callTaps} icon="call" />
              <Tile label="WhatsApp taps" value={data.totals.whatsappTaps} icon="chat" />
              <Tile label="People who reached out" value={data.totals.leads} icon="person" />
              <Tile label="Saved by seekers" value={data.totals.saves} icon="favorite" hint="All time" />
            </div>
            <section aria-label="Performance by date" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
              <h2 className="px-gutter-md py-gutter-sm border-b border-light-outline-variant font-title text-title-md text-light-on-surface">Performance by date (last {data.days} days)</h2>
              <ul className="divide-y divide-light-outline-variant">
                {data.series.map((point) => {
                  const taps = point.callTaps + point.whatsappTaps;
                  const widest = Math.max(1, ...data.series.map((row) => row.views));
                  return (
                    <li key={point.day} className="px-gutter-md py-gutter-xs flex items-center gap-gutter-sm" data-day={point.day}>
                      <span className="w-24 shrink-0 font-body text-body-sm text-light-on-surface">{shortDate(`${point.day}T12:00:00Z`)}</span>
                      <span className="flex-1 h-2 rounded-full bg-light-surface-container-high overflow-hidden" aria-hidden="true">
                        <span className="block h-full bg-light-primary rounded-full" style={{ width: `${(point.views / widest) * 100}%` }} />
                      </span>
                      <span className="w-36 shrink-0 text-right font-body text-body-sm text-light-on-surface-variant">
                        {point.views} view{point.views === 1 ? '' : 's'} · {taps} tap{taps === 1 ? '' : 's'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
