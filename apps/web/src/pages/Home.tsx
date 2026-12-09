import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getListings, getPopularCommunities, type Listing, type PopularCommunity } from '../api';
import { Icon, type IconName } from '../ui/Icon';
import { ListingCard, ListingPhoto } from '../ui/ListingCard';
import { BottomNav, Page, SafetyAlert, TopBar } from '../ui/Shell';
import { badgeOf, confirmedLabel, placeLine, priceLabel, POWER } from '../ui/format';
import { loadPlace, placeParams, storePlace } from '../ui/state';

// Secondary category tiles; "Empty Room" is the first and largest tile (spec: rooms first).
const TILES: Array<{ label: string; note: string; icon: IconName; category: string }> = [
  { label: 'Apartment', note: '1–3 bedroom units', icon: 'apartment', category: 'apartment' },
  { label: 'Whole House', note: 'Family compounds', icon: 'house', category: 'whole_house' },
  { label: 'Shops & Offices', note: 'Commercial spaces', icon: 'storefront', category: 'shop,office' },
  { label: 'Hotels & Guest Houses', note: 'Short stays', icon: 'hotel', category: 'hotel,guest_house' },
];

const searchUrl = (params: Record<string, string>) => `/search?${new URLSearchParams(params)}`;

export function Home() {
  const navigate = useNavigate();
  const place = loadPlace();
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<Listing[] | null>(null);
  const [verified, setVerified] = useState<Listing | null>(null);
  const [communities, setCommunities] = useState<PopularCommunity[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    getListings({ category: 'empty_single_room', sort: 'confirmed', limit: '3', ...placeParams(place) })
      .then((result) => live && setRecent(result.items))
      .catch(() => live && (setRecent([]), setFailed(true)));
    getListings({ verifiedOnly: 'true', sort: 'confirmed', limit: '1' })
      .then((result) => live && setVerified(result.items[0] ?? null))
      .catch(() => undefined);
    getPopularCommunities(4)
      .then((items) => live && setCommunities(items))
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // The place is read once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(searchUrl({ ...(q.trim() ? { q: q.trim() } : {}), category: 'empty_single_room', ...placeParams(place) }));
  };

  const pickCommunity = (community: PopularCommunity) => {
    const chosen = {
      countyId: community.county.id,
      districtId: community.district.id,
      communityId: community.id,
      label: `${community.county.name} · ${community.district.name} · ${community.name}`,
      short: `${community.name}, ${community.district.name}`,
    };
    storePlace(chosen);
    navigate(searchUrl({ category: 'empty_single_room', ...placeParams(chosen) }));
  };

  const verifiedBadge = badgeOf(verified?.verificationLevel);

  return (
    <Page>
      <TopBar />
      <main className="flex-1 flex flex-col gap-gutter-lg px-gutter-md pt-gutter-md">
        {/* Hero & search */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-display-lg-mobile text-light-on-surface text-balance">Find a room in the community you want.</h1>
            <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
              Search available rooms and contact the owner directly. Free for room seekers across all 15 counties.
            </p>
          </div>
          <form onSubmit={submit} className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <Link
              to="/location?next=/"
              className="flex items-center justify-between gap-gutter-sm min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-low border border-light-outline text-light-on-surface hover:border-light-primary transition-colors duration-state-change"
            >
              <span className="flex items-center gap-gutter-sm min-w-0">
                <Icon name="location_on" className="text-light-primary text-[20px] shrink-0" />
                <span className="font-body text-body-md text-light-on-surface truncate">{place.label}</span>
              </span>
              <span className="font-label text-label-md text-light-primary shrink-0">Change</span>
            </Link>
            <label className="flex flex-col gap-gutter-xs">
              <span className="sr-only">Search community or room</span>
              <div className="relative flex items-center">
                <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  maxLength={100}
                  placeholder="Red Light, ELWA, shared bath..."
                  className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
                />
              </div>
            </label>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-gutter-sm min-h-[44px] px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors duration-state-change ease-state-change"
            >
              <span className="font-label text-label-lg">Search available rooms</span>
            </button>
          </form>
        </section>

        {/* Categories: Empty Room first and most prominent */}
        <section className="flex flex-col gap-gutter-sm" aria-labelledby="categories-heading">
          <h2 id="categories-heading" className="font-headline text-headline-lg-mobile text-light-on-surface">
            What are you looking for?
          </h2>
          <Link
            to={searchUrl({ category: 'empty_single_room', ...placeParams(place) })}
            className="bg-light-primary text-light-on-primary rounded-md p-gutter-md flex items-center justify-between gap-gutter-md hover:bg-light-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors duration-state-change"
          >
            <div className="flex items-start gap-gutter-md">
              <span className="w-12 h-12 rounded bg-light-on-primary/15 flex items-center justify-center shrink-0">
                <Icon name="single_bed" className="text-[26px]" />
              </span>
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center gap-gutter-sm flex-wrap">
                  <h3 className="font-title text-title-lg text-light-on-primary">Empty Room</h3>
                  <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-sm bg-light-secondary text-light-on-secondary font-label text-label-md">Main product</span>
                </div>
                <p className="font-body text-body-sm text-light-on-primary-container">Single &amp; self-contained rooms · Confirmed every 14 days</p>
              </div>
            </div>
            <Icon name="arrow_forward" className="text-[22px] shrink-0" />
          </Link>
          <div className="grid grid-cols-2 gap-gutter-sm items-stretch">
            {TILES.map((tile) => (
              <Link
                key={tile.label}
                to={searchUrl({ category: tile.category, ...placeParams(place) })}
                className="h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-sm hover:border-light-primary transition-colors duration-state-change"
              >
                <Icon name={tile.icon} className="text-light-primary text-[22px]" />
                <div className="flex flex-col gap-gutter-xs">
                  <h3 className="font-title text-label-lg text-light-on-surface">{tile.label}</h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">{tile.note}</p>
                </div>
              </Link>
            ))}
            <Link
              to={searchUrl({ category: 'restaurant,cook_shop', ...placeParams(place) })}
              className="col-span-2 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm hover:border-light-primary transition-colors duration-state-change"
            >
              <div className="flex items-center gap-gutter-sm">
                <Icon name="restaurant" className="text-light-primary text-[22px]" />
                <div className="flex flex-col">
                  <h3 className="font-title text-title-md text-light-on-surface">Restaurants &amp; Cook Shops</h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant">Local food spots in your community</p>
                </div>
              </div>
              <Icon name="chevron_right" className="text-light-on-surface-variant text-[18px]" />
            </Link>
          </div>
        </section>

        {/* Featured communities: where rooms are listed right now */}
        {communities.length > 0 && (
          <section className="flex flex-col gap-gutter-sm" aria-labelledby="communities-heading">
            <div className="flex items-baseline justify-between gap-gutter-sm">
              <h2 id="communities-heading" className="font-headline text-headline-lg-mobile text-light-on-surface">
                Featured communities
              </h2>
              <Link to="/location?next=/search" className="font-label text-label-md text-light-primary">
                All 15 counties
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              {communities.map((community) => (
                <button
                  key={community.id}
                  type="button"
                  onClick={() => pickCommunity(community)}
                  className="text-left bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-sm flex flex-col gap-gutter-xs hover:border-light-primary transition-colors duration-state-change"
                >
                  <span className="font-title text-title-md text-light-on-surface">{community.name}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {community.district.name} · {community.rooms} {community.rooms === 1 ? 'place' : 'places'}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Recently confirmed rooms */}
        <section className="flex flex-col gap-gutter-sm" aria-labelledby="recent-rooms-heading">
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <h2 id="recent-rooms-heading" className="font-headline text-headline-lg-mobile text-light-on-surface">
              Recently confirmed rooms
            </h2>
            <span className="font-body text-body-sm text-light-on-surface-variant">14-day checked</span>
          </div>
          <div className="flex flex-col gap-gutter-md">
            {recent === null && <p className="font-body text-body-sm text-light-on-surface-variant">Loading rooms…</p>}
            {recent?.map((listing) => <ListingCard key={listing.id} listing={listing} />)}
            {recent && recent.length === 0 && (
              <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-light-on-surface">{failed ? 'Rooms could not load' : 'No rooms confirmed here yet'}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {failed ? 'Check your connection and open the page again.' : 'Try another community, or search all of Liberia.'}
                </span>
                <Link to="/location?next=/" className="font-label text-label-md text-light-primary mt-gutter-xs">
                  Change location
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* Verified listings highlight */}
        {verified && verifiedBadge && (
          <section className="flex flex-col gap-gutter-sm" aria-labelledby="verified-heading">
            <div className="flex items-baseline justify-between gap-gutter-sm">
              <h2 id="verified-heading" className="font-headline text-headline-lg-mobile text-light-on-surface">
                Verified listings
              </h2>
              <span className="font-body text-body-sm text-light-on-surface-variant">Video + admin call checked</span>
            </div>
            <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
              <div className="relative h-44 bg-light-surface-container-high overflow-hidden">
                <ListingPhoto url={verified.media[0]?.url} alt={verified.title} />
                <span className={`absolute top-gutter-sm left-gutter-sm inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${verifiedBadge.className}`}>
                  <Icon name={verifiedBadge.icon} className="text-[14px]" />
                  <span className="font-label text-label-md">{verifiedBadge.label}</span>
                </span>
              </div>
              <div className="p-gutter-md flex flex-col gap-gutter-xs">
                <span className="font-headline text-headline-md text-light-primary tabular-nums">
                  {priceLabel(verified.priceAmountMinor, verified.currency, verified.pricePeriod)}
                </span>
                <Link to={`/listing/${verified.id}`} className="font-title text-title-md text-light-on-surface hover:text-light-primary block">
                  {verified.title}
                </Link>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {[placeLine(verified, false), verified.hasFence ? 'Fenced gate' : '', verified.power ? POWER[verified.power] : ''].filter(Boolean).join(' · ')}
                </p>
                <p className="font-body text-body-sm text-light-secondary mt-gutter-xs">{confirmedLabel(verified.lastConfirmedAt)} · Phone &amp; video checked</p>
              </div>
            </article>
          </section>
        )}

        {/* How MonKpa works */}
        <section className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md" aria-labelledby="how-heading">
          <h2 id="how-heading" className="font-headline text-headline-lg-mobile text-light-on-surface">
            How MonKpa works
          </h2>
          <div className="flex flex-col gap-gutter-sm">
            {[
              ['Pick your community', 'Search by County, District, and Community without walking house to house.'],
              ['See it is real and still free', 'Rooms must be confirmed every 14 days. Look for Verified and Certified badges.'],
              ['Call or WhatsApp the owner', 'Sign in with your +231 phone number to contact owners directly for free.'],
            ].map(([title, text], index) => (
              <div key={title} className="flex items-start gap-gutter-sm">
                <span className="w-7 h-7 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0 font-label text-label-md">{index + 1}</span>
                <div className="flex flex-col">
                  <span className="font-title text-title-md text-light-on-surface">{title}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">{text}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Safety warning">
          <SafetyAlert title="Stay safe when renting" link>
            Never pay before you see the room and meet the owner. MonKpa never asks you to send money.
          </SafetyAlert>
        </section>

        <footer className="border-t border-light-outline-variant pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-sm">
          <span className="font-headline text-title-md text-light-primary">MonKpa</span>
          <p className="font-body text-body-sm text-light-on-surface-variant">Find your room. See it&apos;s real. Call the owner.</p>
          <nav aria-label="Footer links" className="flex flex-wrap gap-x-gutter-md gap-y-gutter-xs pt-gutter-xs">
            <Link to="/verification" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">Verification</Link>
            <Link to="/safety" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">Safety</Link>
            <Link to="/create-listing" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">Post a room</Link>
          </nav>
        </footer>
      </main>
      <BottomNav />
    </Page>
  );
}
