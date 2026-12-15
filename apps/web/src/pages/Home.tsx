import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getListings, getPopularCommunities, type Listing, type PopularCommunity } from '../api';
import { Icon, type IconName } from '../ui/Icon';
import { ListingCard, ListingCardSkeleton, ListingPhoto } from '../ui/ListingCard';
import { BottomNav, Container, Page, SafetyAlert, SiteFooter, TopBar } from '../ui/Shell';
import { CompanyLinks, SocialLinks } from '../ui/FooterLinks';
import { badgeOf, confirmedLabel, placeLine, priceLabel } from '../ui/format';
import { useCategories } from '../ui/listingTypes';
import { usePilot } from '../ui/pilot';
import { loadPlace, placeParams, storePlace } from '../ui/state';
import { BrandLockup } from '../ui/BrandLogo';

// Other categories after "Empty room", which always comes first (spec: rooms first).
const TILES: Array<{
  label: string;
  note: string;
  icon: IconName;
  category: string;
}> = [
  {
    label: 'Apartment',
    note: '1–3 bedroom units',
    icon: 'apartment',
    category: 'apartment',
  },
  {
    label: 'Whole house',
    note: 'For rent or for sale',
    icon: 'house',
    category: 'whole_house',
  },
  {
    label: 'Shops and offices',
    note: 'Space for your business',
    icon: 'storefront',
    category: 'shop,office',
  },
  {
    label: 'Hotels and guest houses',
    note: 'Short stays',
    icon: 'hotel',
    category: 'hotel,guest_house',
  },
  {
    label: 'Restaurants and cook shops',
    note: 'Food near you',
    icon: 'restaurant',
    category: 'restaurant,cook_shop',
  },
];

const STEPS: Array<[IconName, string, string]> = [
  ['location_on', 'Pick your community', 'Choose the county, district and community. No need to walk from house to house.'],
  ['check_circle', 'Check it is still free', 'Owners confirm rooms every 14 days. Badges show what MonKpa has checked.'],
  ['call', 'Call or WhatsApp the owner', 'Sign in with your phone number to see the number. It is free.'],
];

const searchUrl = (params: Record<string, string>) => `/search?${new URLSearchParams(params)}`;

export function Home() {
  const navigate = useNavigate();
  const pilot = usePilot();
  const saved = loadPlace();
  // During the pilot, "anywhere" means anywhere in the pilot county.
  const place = !saved.countyId && pilot ? { ...saved, label: `Anywhere in ${pilot.name}`, short: pilot.name } : saved;
  const categories = useCategories();
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<Listing[] | null>(null);
  const [verified, setVerified] = useState<Listing | null>(null);
  const [communities, setCommunities] = useState<PopularCommunity[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    getListings({
      category: 'empty_single_room',
      sort: 'confirmed',
      limit: '6',
      ...placeParams(place),
    })
      .then((result) => live && setRecent(result.items))
      .catch(() => live && (setRecent([]), setFailed(true)));
    getListings({ verifiedOnly: 'true', sort: 'confirmed', limit: '1' })
      .then((result) => live && setVerified(result.items[0] ?? null))
      .catch(() => undefined);
    getPopularCommunities(8)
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
    navigate(
      searchUrl({
        ...(q.trim() ? { q: q.trim() } : {}),
        category: 'empty_single_room',
        ...placeParams(place),
      }),
    );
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
  const roomsUrl = searchUrl({
    category: 'empty_single_room',
    ...placeParams(place),
  });

  const emptyRoomCard = (
    <Link
      to={roomsUrl}
      className="press group block bg-light-primary text-light-on-primary rounded-md md:rounded-lg p-gutter-md md:p-gutter-lg hover:bg-light-primary-container transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-gutter-md">
        <div className="flex items-start gap-gutter-md">
          <span className="w-12 h-12 rounded bg-light-on-primary/15 flex items-center justify-center shrink-0">
            <Icon name="single_bed" className="text-[26px]" />
          </span>
          <div className="flex flex-col gap-gutter-xs">
            <h3 className="font-title text-title-lg md:font-headline md:text-headline-md text-light-on-primary">Empty rooms</h3>
            <p className="font-body text-body-sm md:text-body-md text-light-on-primary-container">Single and self-contained rooms, confirmed by the owner every 14 days</p>
          </div>
        </div>
        <Icon name="arrow_forward" className="text-[22px] shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
      </div>
    </Link>
  );

  return (
    <Page>
      <TopBar />
      <main className="flex-1 flex flex-col gap-gutter-lg md:gap-0">
        {/* Hero and search */}
        <section className="md:bg-light-surface-container-low md:border-b md:border-light-outline-variant md:py-section">
          <Container className="pt-gutter-md md:pt-0 grid grid-cols-1 lg:grid-cols-12 gap-gutter-md md:gap-gutter-xl items-center">
            <div className="lg:col-span-7 flex flex-col gap-gutter-md page-enter">
              <div className="flex flex-col gap-gutter-xs md:gap-gutter-sm">
                <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">Find a room in the community you want.</h1>
                <p className="font-body text-body-md md:text-body-lg text-light-on-surface-variant text-pretty max-w-prose">
                  See which rooms are free and call the owner directly. Searching is free in all 15 counties.
                </p>
              </div>
              <form
                onSubmit={submit}
                className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-sm flex flex-col md:grid md:grid-cols-12 gap-gutter-sm md:items-center md:shadow-card"
              >
                <Link
                  to="/location?next=/"
                  className="md:col-span-5 flex items-center justify-between gap-gutter-sm min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-low border border-light-outline md:border-light-outline-variant text-light-on-surface hover:border-light-primary transition-colors duration-150"
                >
                  <span className="flex items-center gap-gutter-sm min-w-0">
                    <Icon name="location_on" className="text-light-primary text-[20px] shrink-0" />
                    <span className="font-body text-body-md text-light-on-surface truncate">{place.label}</span>
                  </span>
                  <span className="font-label text-label-md text-light-primary shrink-0">Change</span>
                </Link>
                <label className="md:col-span-4 flex flex-col">
                  <span className="sr-only">Search community or room</span>
                  <div className="relative flex items-center">
                    <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
                    <input
                      type="search"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      maxLength={100}
                      placeholder="Red Light, ELWA, Sinkor..."
                      className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline md:border-light-outline-variant text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-shadow"
                    />
                  </div>
                </label>
                <button
                  type="submit"
                  className="press md:col-span-3 w-full inline-flex items-center justify-center gap-gutter-sm min-h-[44px] px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container"
                >
                  <span className="font-label text-label-lg">Search rooms</span>
                </button>
              </form>
            </div>
            <div className="hidden lg:block lg:col-span-5 animate-fade-up" style={{ animationDelay: '80ms' }}>
              {emptyRoomCard}
            </div>
          </Container>
        </section>

        {/* Categories */}
        <section aria-labelledby="categories-heading" className="md:pt-gutter-xl">
          <Container className="flex flex-col gap-gutter-sm md:gap-gutter-md">
            <h2 id="categories-heading" className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">
              What are you looking for?
            </h2>
            <div className="lg:hidden">{emptyRoomCard}</div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-gutter-sm md:gap-gutter-md items-stretch">
              {TILES.map((tile, index) => (
                <Link
                  key={tile.label}
                  to={searchUrl({
                    category: tile.category,
                    ...placeParams(place),
                  })}
                  style={{ animationDelay: `${index * 40}ms` }}
                  className={`animate-fade-up card-hover press h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col justify-between gap-gutter-sm ${
                    index === TILES.length - 1 ? 'col-span-2 md:col-span-1' : ''
                  }`}
                >
                  <Icon name={tile.icon} className="text-light-primary text-[22px] md:text-[26px]" />
                  <div className="flex flex-col gap-gutter-xs">
                    <h3 className="font-title text-label-lg md:text-title-md text-light-on-surface">{tile.label}</h3>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{tile.note}</p>
                  </div>
                </Link>
              ))}
            </div>
          </Container>
        </section>

        {/* Communities with listings now */}
        {communities.length > 0 && (
          <section aria-labelledby="communities-heading" className="md:pt-gutter-xl">
            <Container className="flex flex-col gap-gutter-sm md:gap-gutter-md">
              <div className="flex items-baseline justify-between gap-gutter-sm">
                <h2 id="communities-heading" className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">
                  Popular communities
                </h2>
                <Link to="/location?next=/search" className="font-label text-label-md text-light-primary hover:underline">
                  All 15 counties
                </Link>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm md:gap-gutter-md">
                {communities.slice(0, 8).map((community, index) => (
                  <button
                    key={community.id}
                    type="button"
                    onClick={() => pickCommunity(community)}
                    style={{ animationDelay: `${index * 40}ms` }}
                    className={`animate-fade-up card-hover press text-left bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-sm md:p-gutter-md flex flex-col gap-gutter-xs ${index >= 4 ? 'hidden md:flex' : ''}`}
                  >
                    <span className="font-title text-title-md text-light-on-surface">{community.name}</span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {community.district.name} · {community.rooms} {community.rooms === 1 ? 'listing' : 'listings'}
                    </span>
                  </button>
                ))}
              </div>
            </Container>
          </section>
        )}

        {/* Recently confirmed rooms */}
        <section aria-labelledby="recent-rooms-heading" className="md:pt-gutter-xl">
          <Container className="flex flex-col gap-gutter-sm md:gap-gutter-md">
            <div className="flex flex-wrap items-baseline justify-between gap-gutter-sm">
              <div className="flex flex-col">
                <h2 id="recent-rooms-heading" className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">
                  Recently confirmed rooms
                </h2>
                <span className="hidden md:block font-body text-body-md text-light-on-surface-variant">Owners confirmed these in the last 14 days</span>
              </div>
              <Link to={roomsUrl} className="font-label text-label-md text-light-primary hover:underline">
                See all rooms
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md md:gap-gutter-lg">
              {recent === null && [0, 1, 2].map((key) => <ListingCardSkeleton key={key} />)}
              {recent?.slice(0, 6).map((listing, index) => (
                <div key={listing.id} className={index >= 3 ? 'hidden lg:block' : ''}>
                  <ListingCard listing={listing} categories={categories} index={index} />
                </div>
              ))}
            </div>
            {recent && recent.length === 0 && (
              <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
                <span className="font-title text-title-md text-light-on-surface">{failed ? 'Rooms could not load' : `No rooms confirmed in ${place.short} yet`}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {failed ? 'Check your connection and open the page again.' : 'Try a nearby community, or search all of Liberia.'}
                </span>
                <Link to="/location?next=/" className="font-label text-label-md text-light-primary mt-gutter-xs hover:underline w-fit">
                  Change location
                </Link>
              </div>
            )}
          </Container>
        </section>

        {/* Verified listing and how it works */}
        <section className="md:pt-gutter-xl">
          <Container className="grid grid-cols-1 md:grid-cols-2 gap-gutter-lg items-stretch">
            {verified && verifiedBadge && (
              <div className="flex flex-col gap-gutter-sm">
                <div className="flex items-baseline justify-between gap-gutter-sm">
                  <h2 className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">Verified listings</h2>
                  <Link to={searchUrl({ verifiedOnly: 'true', category: 'all' })} className="font-label text-label-md text-light-primary hover:underline">
                    See all
                  </Link>
                </div>
                <Link to={`/listing/${verified.id}`} className="group card-hover flex-1 bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
                  <div className="relative h-44 md:h-56 bg-light-surface-container-high overflow-hidden">
                    <ListingPhoto url={verified.media[0]?.thumbUrl ?? verified.media[0]?.url} alt={verified.title} zoom />
                    <span className={`absolute top-gutter-sm left-gutter-sm inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${verifiedBadge.className}`}>
                      <Icon name={verifiedBadge.icon} className="text-[14px]" />
                      <span className="font-label text-label-md">{verifiedBadge.label}</span>
                    </span>
                  </div>
                  <div className="p-gutter-md flex flex-col gap-gutter-xs">
                    <span className="font-headline text-headline-md text-light-primary tabular-nums">{priceLabel(verified.priceAmountMinor, verified.currency, verified.pricePeriod)}</span>
                    <span className="font-title text-title-md text-light-on-surface group-hover:text-light-primary">{verified.title}</span>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{placeLine(verified)}</p>
                    <p className="font-body text-body-sm text-light-secondary mt-gutter-xs">{confirmedLabel(verified.lastConfirmedAt)} · checked by MonKpa</p>
                  </div>
                </Link>
              </div>
            )}
            <div className={`bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md ${verified ? '' : 'md:col-span-2'}`}>
              <h2 className="font-headline text-headline-lg-mobile md:text-headline-md text-light-on-surface">How MonKpa works</h2>
              <ol className={`grid gap-gutter-md ${verified ? '' : 'md:grid-cols-3'}`}>
                {STEPS.map(([icon, title, text], index) => (
                  <li key={title} className="flex items-start gap-gutter-sm">
                    <span className="w-9 h-9 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center shrink-0" aria-hidden="true">
                      <Icon name={icon} className="text-[18px]" />
                    </span>
                    <div className="flex flex-col">
                      <span className="font-title text-title-md text-light-on-surface">
                        <span className="sr-only">Step {index + 1}: </span>
                        {title}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant">{text}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </Container>
        </section>

        <section aria-label="Safety" className="md:pt-gutter-xl">
          <Container>
            <SafetyAlert title="Stay safe when renting" link>
              Never pay before you see the room and meet the owner. MonKpa never asks you to send money.
            </SafetyAlert>
          </Container>
        </section>

        <footer className="md:hidden border-t border-light-outline-variant mx-gutter-md pt-gutter-md pb-gutter-lg flex flex-col gap-gutter-sm">
          <BrandLockup size="sm" />
          <p className="font-body text-body-sm text-light-on-surface-variant">Connecting People to Places. Find your room, see that it is real, call the owner.</p>
          <nav aria-label="Footer links" className="flex flex-wrap gap-x-gutter-md gap-y-gutter-xs pt-gutter-xs">
            <Link to="/verification" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">
              Badges
            </Link>
            <Link to="/safety" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">
              Safety
            </Link>
            <Link to="/create-listing" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">
              Post a listing
            </Link>
            <Link to="/feedback?from=/" className="font-label text-label-md text-light-on-surface-variant hover:text-light-primary">
              Feedback
            </Link>
          </nav>
          <CompanyLinks heading={false} className="flex flex-wrap gap-x-gutter-md gap-y-gutter-xs" linkClass="font-label text-label-md text-light-on-surface-variant hover:text-light-primary" />
          <SocialLinks className="pt-gutter-xs" />
        </footer>
        <SiteFooter />
      </main>
      <BottomNav />
    </Page>
  );
}
