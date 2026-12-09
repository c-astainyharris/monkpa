import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError, closeListing, confirmAvailability, deleteListing, getMyListings, type OwnerListing } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BottomNav, Page, StatusCard } from '../ui/Shell';
import { confirmedLabel, priceLabel, shortDate } from '../ui/format';
import { useToast } from '../ui/state';

// Mockup tabs and the statuses each one shows.
const TABS: Array<[string, string[]]> = [
  ['All', []],
  ['Active', ['active']],
  ['Pending', ['pending', 'queued']],
  ['Needs Confirmation', ['needs_confirmation', 'hidden']],
  ['Rejected', ['rejected']],
  ['Rented/Sold', ['closed']],
  ['Draft', ['draft']],
  ['Expired', ['expired']],
];

function badgeClass(status: string) {
  if (status === 'active') return 'bg-success-container text-on-success-container';
  if (['pending', 'queued', 'needs_confirmation', 'hidden'].includes(status)) return 'bg-warning-container text-on-warning-container';
  if (['rejected', 'expired', 'suspended'].includes(status)) return 'bg-light-error-container text-light-on-error-container';
  return 'bg-light-surface-container-low text-light-on-surface-variant';
}

const REJECT_TEXT: Record<string, string> = {
  photos_unclear: 'Photos are unclear',
  wrong_category: 'Wrong category',
  incomplete_details: 'Details missing or wrong',
  contact_in_text: 'Phone number or link in photos or text',
  duplicate: 'Duplicate listing',
  outside_area: 'Location or pin is wrong',
  suspected_scam: 'Did not pass checks',
};

function subline(listing: OwnerListing): string {
  switch (listing.status) {
    case 'draft':
      return `Draft saved ${shortDate(listing.updatedAt)}`;
    case 'pending':
      return 'Waiting for MonKpa review';
    case 'queued':
      return 'In line for review';
    case 'rejected':
      return listing.rejection ? listing.rejection.note || REJECT_TEXT[listing.rejection.reasonCode ?? ''] || 'Not approved' : 'Not approved';
    case 'closed':
      return `Closed ${shortDate(listing.updatedAt)}`;
    case 'expired':
      return 'Expired: post it again when it is free';
    case 'suspended':
      return 'On hold while MonKpa checks a report';
    case 'needs_confirmation':
    case 'hidden':
      return `${confirmedLabel(listing.lastConfirmedAt)} · confirm it is still free`;
    default:
      return confirmedLabel(listing.lastConfirmedAt);
  }
}

/** My listings (my_listings mockup): every status, with edit, view, confirm and close. */
export function MyListingsPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [items, setItems] = useState<OwnerListing[] | null>(null);
  const [tab, setTab] = useState('All');
  const [closing, setClosing] = useState<OwnerListing | null>(null);
  const [error, setError] = useState(false);

  const load = () =>
    getMyListings()
      .then((result) => setItems(result.items))
      .catch(() => (setError(true), setItems([])));

  useEffect(() => {
    if (user) void load();
  }, [user]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/my-listings" replace />;

  const statuses = TABS.find(([name]) => name === tab)?.[1] ?? [];
  const visible = (items ?? []).filter((item) => !statuses.length || statuses.includes(item.status));

  const replace = (next: OwnerListing) => setItems((current) => (current ?? []).map((item) => (item.id === next.id ? next : item)));

  const act = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    }
  };

  return (
    <Page>
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm">
          <button type="button" onClick={() => navigate('/account')} className="w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low" aria-label="Back to Account">
            <Icon name="arrow_back" className="text-[22px]" />
          </button>
          <h1 className="font-headline text-headline-md text-light-on-surface">My listings</h1>
        </div>
        <Link to="/create-listing" className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
          <Icon name="add" className="text-[16px]" />
          <span>Post</span>
        </Link>
      </header>
      <div className="bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center gap-gutter-xs overflow-x-auto" role="tablist" aria-label="Listing status tabs">
        {TABS.map(([name]) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md shrink-0 ${tab === name ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
          >
            {name}
          </button>
        ))}
      </div>
      <main className="flex-1 flex flex-col gap-gutter-md px-gutter-md pt-gutter-md pb-gutter-md">
        {items === null && <p className="font-body text-body-md text-light-on-surface-variant">Loading…</p>}
        {error && <StatusCard icon="error" title="Your listings could not load">Check your connection and try again.</StatusCard>}
        {items && !error && items.length === 0 && (
          <StatusCard
            icon="add_circle"
            title="You have not posted yet"
            action={
              <Link to="/create-listing" className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-lg">
                Post a room
              </Link>
            }
          >
            Listing is free. MonKpa checks every new listing before it shows.
          </StatusCard>
        )}
        {items && items.length > 0 && visible.length === 0 && (
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center">
            <p className="font-body text-body-md text-light-on-surface-variant">No listings in “{tab}”.</p>
          </div>
        )}
        {visible.map((listing) => {
          const cover = listing.media.find((item) => item.kind === 'photo');
          const live = ['active', 'needs_confirmation', 'hidden'].includes(listing.status);
          const editable = ['draft', 'rejected', 'queued', 'pending', 'active', 'needs_confirmation', 'hidden'].includes(listing.status);
          const where = [listing.community?.name, listing.district?.name].filter(Boolean).join(', ') || listing.county.name;
          return (
            <article key={listing.id} className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
              <div className="flex gap-gutter-sm p-gutter-sm">
                <div className="w-24 h-24 rounded overflow-hidden shrink-0 bg-light-surface-container-high">
                  <ListingPhoto url={cover?.thumbUrl ?? undefined} alt={listing.title} compact />
                </div>
                <div className="flex-1 flex flex-col justify-between min-w-0">
                  <div>
                    <div className="flex items-center justify-between gap-gutter-xs">
                      <span className="font-headline text-title-md text-light-primary tabular-nums">{priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod)}</span>
                      <span className={`px-gutter-xs py-0.5 rounded-sm ${badgeClass(listing.status)} font-label text-label-sm shrink-0`}>{listing.statusLabel}</span>
                    </div>
                    <h2 className="font-title text-title-md text-light-on-surface truncate mt-0.5">{listing.title}</h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant truncate">{where}</p>
                  </div>
                  <span className={`font-body text-body-sm ${listing.status === 'rejected' ? 'text-light-error' : 'text-light-on-surface-variant'}`}>{subline(listing)}</span>
                </div>
              </div>
              {['needs_confirmation', 'hidden'].includes(listing.status) && (
                <div className="px-gutter-sm pb-gutter-sm">
                  <button
                    type="button"
                    onClick={() =>
                      void act(async () => {
                        replace((await confirmAvailability(listing.id)).item);
                        toast('Thanks! Your listing is back at the top of search.');
                      })
                    }
                    className="w-full min-h-[40px] rounded bg-light-secondary text-light-on-secondary font-label text-label-md"
                  >
                    Yes, it is still available
                  </button>
                </div>
              )}
              <div className="px-gutter-sm py-gutter-xs border-t border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-gutter-xs">
                {editable ? (
                  <Link to={`/my-listings/${listing.id}/edit`} className="min-h-[36px] px-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest inline-flex items-center font-label text-label-md text-light-on-surface">
                    {listing.status === 'draft' ? 'Continue' : 'Edit'}
                  </Link>
                ) : (
                  <span />
                )}
                {live ? (
                  <Link to={`/listing/${listing.id}`} className="min-h-[36px] px-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest inline-flex items-center font-label text-label-md text-light-primary">
                    View
                  </Link>
                ) : (
                  <span />
                )}
                {['draft', 'closed', 'expired', 'rejected'].includes(listing.status) ? (
                  <button
                    type="button"
                    onClick={() =>
                      void act(async () => {
                        if (!window.confirm('Delete this listing? This cannot be undone.')) return;
                        await deleteListing(listing.id);
                        setItems((current) => (current ?? []).filter((item) => item.id !== listing.id));
                        toast('Listing deleted');
                      })
                    }
                    className="min-h-[36px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md text-light-error"
                  >
                    Delete
                  </button>
                ) : listing.status === 'suspended' ? (
                  <span className="font-body text-body-sm text-light-on-surface-variant">On hold</span>
                ) : (
                  <button type="button" onClick={() => setClosing(listing)} className="min-h-[36px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-md text-light-error">
                    Close listing
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </main>
      {closing && (
        <div className="fixed inset-0 z-50 bg-light-scrim/50 flex items-end sm:items-center justify-center p-gutter-md" onClick={() => setClosing(null)}>
          <div role="dialog" aria-modal="true" aria-label="Close listing" onClick={(e) => e.stopPropagation()} className="w-full max-w-[390px] bg-light-surface-container-lowest rounded-lg p-gutter-lg flex flex-col gap-gutter-sm border border-light-outline-variant">
            <h2 className="font-headline text-headline-md text-light-on-surface">Close this listing?</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">It leaves search straight away. It stays in your history.</p>
            {(
              [
                ['rented', 'It is rented'],
                ['sold', 'It is sold'],
                ['withdrawn', 'I am taking it down'],
              ] as const
            ).map(([reason, label]) => (
              <button
                key={reason}
                type="button"
                onClick={() =>
                  void act(async () => {
                    replace((await closeListing(closing.id, reason)).item);
                    setClosing(null);
                    toast('Listing closed');
                  })
                }
                className="min-h-[44px] rounded border border-light-outline text-light-on-surface font-label text-label-lg"
              >
                {label}
              </button>
            ))}
            <button type="button" onClick={() => setClosing(null)} className="min-h-[40px] font-label text-label-md text-light-primary">
              Keep it open
            </button>
          </div>
        </div>
      )}
      <BottomNav />
    </Page>
  );
}
