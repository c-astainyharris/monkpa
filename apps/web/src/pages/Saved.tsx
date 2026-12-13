import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { getContactHistory, getFavorites, type ContactHistoryItem, type ListingSummary } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BackHeader, Brand, BottomNav, Page, SiteFooter, StatusCard, TopBar } from '../ui/Shell';
import { badgeOf, confirmedLabel, priceLabel, whenLabel } from '../ui/format';
import { useSaved, useToast } from '../ui/state';

const where = (listing: ListingSummary) => [listing.community?.name, listing.district?.name].filter(Boolean).join(', ') || listing.county?.name || '';

/** Saved rooms (favourites mockup). */
export function SavedPage() {
  const { user, loading } = useAuth();
  const saved = useSaved();
  const toast = useToast();
  const [items, setItems] = useState<Array<{
    listingId: string;
    listing: ListingSummary;
  }> | null>(null);
  const [error, setError] = useState(false);
  const [removed, setRemoved] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!user) return;
    let live = true;
    getFavorites()
      .then((rows) => live && setItems(rows))
      .catch(() => live && (setError(true), setItems([])));
    return () => {
      live = false;
    };
  }, [user]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/saved" replace />;

  const visible = (items ?? []).filter((row) => !removed.has(row.listingId));

  return (
    <Page>
      <div className="hidden md:block">
        <TopBar />
      </div>
      <header className="md:hidden sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <Brand />
        <div className="flex items-center gap-gutter-sm">
          <Link
            to="/contacts"
            className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-label-md"
          >
            <Icon name="history" className="text-[16px]" />
            <span>Contacts</span>
          </Link>
          <Link to="/account" className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
            <Icon name="person" className="text-[16px]" />
            <span>Account</span>
          </Link>
        </div>
      </header>
      <main className="page-enter flex-1 w-full md:max-w-site md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <div className="flex items-baseline justify-between">
          <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">Saved listings</h1>
          {items && <span className="font-label text-label-md text-light-on-surface-variant">{visible.length} saved</span>}
        </div>

        {items === null && <p className="font-body text-body-md text-light-on-surface-variant">Loading…</p>}
        {error && (
          <StatusCard icon="error" title="Saved rooms could not load">
            Check your connection and try again.
          </StatusCard>
        )}

        {visible.length > 0 && (
          <section className="flex flex-col gap-gutter-md">
            {visible.map(({ listing }) => {
              const badge = badgeOf(listing.verificationLevel);
              return (
                <article key={listing.id} className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
                  <div className="flex gap-gutter-sm p-gutter-sm">
                    <div className="w-24 h-24 rounded overflow-hidden shrink-0 bg-light-surface-container-high">
                      <ListingPhoto url={listing.media[0]?.secureUrl ?? undefined} alt={listing.title} compact />
                    </div>
                    <div className="flex-1 flex flex-col justify-between min-w-0">
                      <div>
                        <div className="flex items-center justify-between gap-gutter-xs">
                          <span className="font-headline text-title-lg text-light-primary tabular-nums">{priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod)}</span>
                          {listing.available && badge && <span className={`px-gutter-xs py-0.5 rounded-sm ${badge.className} font-label text-label-sm`}>{badge.label}</span>}
                          {!listing.available && (
                            <span className="px-gutter-xs py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm">{listing.rented ? 'Rented' : 'Unavailable'}</span>
                          )}
                        </div>
                        <h2 className="font-title text-title-md text-light-on-surface truncate mt-0.5">{listing.title}</h2>
                        <p className="font-body text-body-sm text-light-on-surface-variant truncate">{where(listing)}</p>
                      </div>
                      <span className="font-body text-body-sm text-light-secondary">{listing.available ? confirmedLabel(listing.lastConfirmedAt) : 'No longer in search'}</span>
                    </div>
                  </div>
                  <div className="px-gutter-sm py-gutter-xs border-t border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setRemoved((current) => new Set(current).add(listing.id));
                        void saved.set(listing.id, false);
                      }}
                      className="font-label text-label-md text-light-error min-h-[36px] px-gutter-sm"
                    >
                      Remove
                    </button>
                    {listing.available ? (
                      <Link to={`/listing/${listing.id}`} className="min-h-[36px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-md">
                        Open listing
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toast('This room is no longer listed.')}
                        className="min-h-[36px] px-gutter-md rounded border border-light-outline text-light-on-surface-variant inline-flex items-center font-label text-label-md"
                      >
                        Not available
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {items && !error && visible.length === 0 && (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <Icon name="favorite_border" className="text-light-on-surface-variant text-[40px]" />
            <h2 className="font-title text-title-md text-light-on-surface">No saved rooms yet</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">Tap the heart icon on any room listing to keep track of places you want to visit.</p>
            <div className="flex flex-wrap items-center justify-center gap-gutter-sm pt-gutter-xs">
              <Link to="/search" className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-lg">
                Browse rooms
              </Link>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

const KIND: Record<ContactHistoryItem['kind'], { label: string; icon: 'call' | 'chat' | 'visibility' | 'forum'; color: string }> = {
  call_tap: { label: 'Phone call', icon: 'call', color: 'text-light-primary' },
  whatsapp_tap: {
    label: 'WhatsApp',
    icon: 'chat',
    color: 'text-light-secondary',
  },
  reveal: {
    label: 'Number viewed',
    icon: 'visibility',
    color: 'text-light-on-surface-variant',
  },
  // In-app chat (feature.messaging): starting a chat is recorded as a contact.
  message: {
    label: 'Chat message',
    icon: 'forum',
    color: 'text-light-primary',
  },
};
// A kind added later on the server still shows, as a plain contact.
const OTHER_KIND = { label: 'Contacted', icon: 'visibility' as const, color: 'text-light-on-surface-variant' };

/** Rooms the user revealed, called or messaged (contact_history mockup). */
export function ContactHistoryPage() {
  const { user, loading } = useAuth();
  const [items, setItems] = useState<ContactHistoryItem[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!user) return;
    let live = true;
    getContactHistory()
      .then((rows) => live && setItems(rows))
      .catch(() => live && (setError(true), setItems([])));
    return () => {
      live = false;
    };
  }, [user]);

  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/contacts" replace />;

  return (
    <Page>
      <BackHeader title="Contact history" fallback="/saved" backLabel="Back to saved listings" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <p className="font-body text-body-sm text-light-on-surface-variant">
          Properties you recently called or messaged on WhatsApp. If a room was already rented, open it and tap “Report this listing”.
        </p>
        {items === null && <p className="font-body text-body-md text-light-on-surface-variant">Loading…</p>}
        {error && (
          <StatusCard icon="error" title="Contact history could not load">
            Check your connection and try again.
          </StatusCard>
        )}
        {items && !error && items.length === 0 && (
          <StatusCard
            icon="history"
            title="No contacts yet"
            action={
              <Link to="/search" className="font-label text-label-md text-light-primary">
                Find a room
              </Link>
            }
          >
            When you call or WhatsApp an owner, the room shows here.
          </StatusCard>
        )}
        {items?.map((row) => {
          const kind = KIND[row.kind] ?? OTHER_KIND;
          const { listing } = row;
          const price = priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod);
          return (
            <article
              key={row.listingId}
              className={`${listing.available ? 'bg-light-surface-container-lowest' : 'bg-light-surface-container-low'} border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm`}
            >
              <div className="flex items-start justify-between gap-gutter-sm">
                <div className="flex flex-col min-w-0">
                  {listing.available ? (
                    <Link to={`/listing/${listing.id}`} className="font-title text-title-md text-light-on-surface hover:text-light-primary">
                      {listing.title}
                    </Link>
                  ) : (
                    <span className="font-title text-title-md text-light-on-surface-variant">{listing.title}</span>
                  )}
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {where(listing)} · {price}
                  </span>
                </div>
                {listing.available ? (
                  <span className="px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm shrink-0">Active</span>
                ) : (
                  <span className="px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm shrink-0">{listing.rented ? 'Rented' : 'Unavailable'}</span>
                )}
              </div>
              <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant">
                <span className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                  <Icon name={kind.icon} className={`text-[16px] ${listing.available ? kind.color : ''}`} />
                  <span>
                    {kind.label} · {whenLabel(row.at)}
                  </span>
                </span>
                {listing.available ? (
                  <Link to={`/listing/${listing.id}`} className="font-label text-label-md text-light-primary">
                    Open
                  </Link>
                ) : (
                  <span className="font-body text-body-sm text-light-on-surface-variant">No longer available</span>
                )}
              </div>
            </article>
          );
        })}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
