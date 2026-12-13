import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getListings, type ExchangeRateInfo, type Listing, type ListingQuery } from '../api';
import { shortDate } from '../ui/format';
import { Icon } from '../ui/Icon';
import { ListingCard, ListingCardSkeleton } from '../ui/ListingCard';
import { PromotionStrip } from './Promotions';
import { AskBox } from '../ui/AskBox';
import { BottomNav, Container, Page, SiteFooter, TopBar } from '../ui/Shell';
import { filtersFor, typeCopy, useCategories, type FilterKey } from '../ui/listingTypes';
import { loadPlace, placeParams } from '../ui/state';
import { usePilot } from '../ui/pilot';

const PAGE_SIZE = 20;

// Filter keys kept in the address, so a search can be shared or reopened.
const FILTER_KEYS = ['category', 'currency', 'priceMin', 'priceMax', 'bathroomType', 'waterSource', 'power', 'hasFence', 'furnished', 'verifiedOnly', 'dealType', 'bedrooms'] as const;

const CATEGORY_OPTIONS: Array<[string, string, string]> = [
  ['all', 'Everything', 'places'],
  ['empty_single_room', 'Empty rooms', 'rooms'],
  ['apartment', 'Apartments', 'apartments'],
  ['whole_house', 'Whole houses', 'houses'],
  ['shop,office', 'Shops and offices', 'places'],
  ['hotel,guest_house', 'Hotels and guest houses', 'places to stay'],
  ['restaurant,cook_shop', 'Restaurants and cook shops', 'places to eat'],
];

const FILTER_OPTIONS: Record<Exclude<FilterKey, 'furnished'>, { label: string; options: Array<[string, string]> }> = {
  bathroomType: {
    label: 'Bathroom',
    options: [
      ['private', 'Private'],
      ['shared', 'Shared'],
    ],
  },
  waterSource: {
    label: 'Water',
    options: [
      ['pipe', 'Pipe water'],
      ['well', 'Well water'],
      ['pump', 'Hand pump'],
    ],
  },
  power: {
    label: 'Electricity',
    options: [
      ['lec', 'LEC'],
      ['solar', 'Solar'],
      ['generator', 'Generator'],
      ['none', 'None'],
    ],
  },
  hasFence: {
    label: 'Fence or gate',
    options: [
      ['true', 'Fenced or gated'],
      ['false', 'Open yard'],
    ],
  },
  dealType: {
    label: 'Rent or buy',
    options: [
      ['rent', 'For rent'],
      ['lease', 'For lease'],
      ['sale', 'For sale'],
    ],
  },
  bedrooms: {
    label: 'Bedrooms',
    options: [
      ['1', '1 or more'],
      ['2', '2 or more'],
      ['3', '3 or more'],
      ['4', '4 or more'],
    ],
  },
};

const selectClass =
  'min-h-[40px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface font-body text-body-sm focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-shadow';

/** Search results: filters that fit the chosen type, sort, list or grid, and a map on tap. */
export function SearchPage() {
  const navigate = useNavigate();
  const categories = useCategories();
  const [params, setParams] = useSearchParams();
  const place = loadPlace();
  // A place in the address wins over the remembered one (shared links).
  const placeIds = useMemo(() => {
    const fromUrl = {
      countyId: params.get('countyId') ?? '',
      districtId: params.get('districtId') ?? '',
      communityId: params.get('communityId') ?? '',
    };
    return fromUrl.countyId || fromUrl.communityId || fromUrl.districtId ? fromUrl : placeParams(place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const pilot = usePilot();
  // During the pilot, "anywhere" means anywhere in the pilot county.
  const anywhere = !params.get('countyId') && !place.countyId;
  const placeLabel = params.get('countyId') && params.get('countyId') !== place.countyId ? 'Chosen location' : anywhere && pilot ? `Anywhere in ${pilot.name}` : place.label;
  const placeShort = params.get('countyId') && params.get('countyId') !== place.countyId ? 'this area' : anywhere && pilot ? pilot.name : place.short;

  const category = params.get('category') ?? 'empty_single_room';
  const sort = params.get('sort') ?? 'relevant';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [showFilters, setShowFilters] = useState(false);
  const [compact, setCompact] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [items, setItems] = useState<Listing[] | null>(null);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [rate, setRate] = useState<ExchangeRateInfo | null>(null);
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  // Typing waits 400 ms before searching, so each key press is not a request on mobile data.
  const typing = useRef<number>();
  useEffect(() => {
    window.clearTimeout(typing.current);
    typing.current = window.setTimeout(() => {
      if ((params.get('q') ?? '') !== q.trim()) setParam('q', q.trim());
    }, 400);
    return () => window.clearTimeout(typing.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const allowed = filtersFor(category);
  const query = useMemo<ListingQuery>(() => {
    const value = (key: string) => params.get(key) ?? '';
    // Only filters that apply to the chosen type are sent.
    const typed = (key: FilterKey) => ((allowed as string[]).includes(key) ? value(key) : '');
    const priceSet = value('priceMin') || value('priceMax');
    return {
      q: value('q'),
      category: category === 'all' ? '' : category,
      sort,
      // A price filter needs a currency; with "USD and LRD" the price is read as dollars.
      currency: value('currency') || (priceSet ? 'USD' : ''),
      priceMin: value('priceMin'),
      priceMax: value('priceMax'),
      bathroomType: typed('bathroomType'),
      waterSource: typed('waterSource'),
      power: typed('power'),
      hasFence: typed('hasFence'),
      furnished: typed('furnished'),
      dealType: typed('dealType'),
      bedrooms: typed('bedrooms'),
      kitchen: value('kitchen'),
      verifiedOnly: value('verifiedOnly'),
      ...placeIds,
      limit: String(PAGE_SIZE),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, category, sort, placeIds]);

  useEffect(() => {
    let live = true;
    setItems(null);
    setError('');
    setNextCursor(null);
    getListings(query)
      .then((result) => {
        if (!live) return;
        setItems(result.items);
        setTotal(result.total);
        setNextCursor(result.nextCursor);
        setRate(result.rate);
      })
      .catch((e) => {
        if (!live) return;
        setItems([]);
        setTotal(0);
        setError(e instanceof Error ? e.message : 'Search failed.');
      });
    return () => {
      live = false;
    };
  }, [query]);

  // Cursor paging (REQ-SRCH-001): the next page continues exactly after the last result shown.
  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const result = await getListings({ ...query, cursor: nextCursor });
      setItems((current) => {
        const seen = new Set((current ?? []).map((item) => item.id));
        return [...(current ?? []), ...result.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(result.nextCursor);
    } catch {
      setError('More results could not load. Try again.');
    } finally {
      setLoadingMore(false);
    }
  };

  function setParam(key: string, value: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  const resetAll = () => {
    setQ('');
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const key of [...FILTER_KEYS, 'q']) next.delete(key);
        next.set('category', 'all');
        return next;
      },
      { replace: true },
    );
  };

  const currency = params.get('currency') ?? '';
  const symbol = currency === 'LRD' ? 'L$' : '$';
  const option = CATEGORY_OPTIONS.find(([value]) => value === category) ?? CATEGORY_OPTIONS[0];
  const noun = option[2];
  const filtersOn = FILTER_KEYS.filter(
    (key) => key !== 'category' && params.get(key) && (['currency', 'priceMin', 'priceMax', 'verifiedOnly'].includes(key) || (allowed as string[]).includes(key)),
  ).length;
  const pricePeriod = category === 'hotel,guest_house' ? ' a night' : category === 'restaurant,cook_shop' ? ' a meal' : '';

  const filters = (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex items-center justify-between">
        <h2 className="font-title text-title-md text-light-on-surface">Filters</h2>
        <button type="button" onClick={resetAll} className="press font-label text-label-md text-light-primary hover:underline">
          Clear all
        </button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-1 gap-gutter-sm">
        <label className="col-span-2 lg:col-span-1 flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">Type</span>
          <select value={category} onChange={(e) => setParam('category', e.target.value)} className={selectClass}>
            {CATEGORY_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">Currency</span>
          <select value={currency} onChange={(e) => setParam('currency', e.target.value)} className={selectClass}>
            <option value="">USD and LRD</option>
            <option value="USD">USD ($)</option>
            <option value="LRD">LRD (L$)</option>
          </select>
        </label>
        <div className="flex flex-col gap-gutter-xs col-span-1 lg:col-span-1">
          <span className="font-label text-label-md text-light-on-surface-variant">
            Price ({symbol}
            {pricePeriod})
          </span>
          <div className="grid grid-cols-2 gap-gutter-xs">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Min"
              aria-label="Minimum price"
              value={params.get('priceMin') ?? ''}
              onChange={(e) => setParam('priceMin', e.target.value)}
              className={selectClass}
            />
            <input
              type="number"
              inputMode="numeric"
              min={0}
              placeholder="Max"
              aria-label="Maximum price"
              value={params.get('priceMax') ?? ''}
              onChange={(e) => setParam('priceMax', e.target.value)}
              className={selectClass}
            />
          </div>
        </div>
        {!currency && (params.get('priceMin') || params.get('priceMax')) && (
          <p className="col-span-2 lg:col-span-1 font-body text-body-sm text-light-on-surface-variant">The price filter uses US dollars. Choose LRD for prices in Liberian dollars.</p>
        )}
        {allowed
          .filter((key): key is Exclude<FilterKey, 'furnished'> => key !== 'furnished')
          .map((key) => (
            <label key={key} className="flex flex-col gap-gutter-xs animate-fade-in">
              <span className="font-label text-label-md text-light-on-surface-variant">{FILTER_OPTIONS[key].label}</span>
              <select value={params.get(key) ?? ''} onChange={(e) => setParam(key, e.target.value)} className={selectClass}>
                <option value="">Any</option>
                {FILTER_OPTIONS[key].options.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </div>
      <div className="flex flex-wrap items-center justify-between lg:flex-col lg:items-start gap-gutter-sm pt-gutter-sm border-t border-light-outline-variant">
        {allowed.includes('furnished') && (
          <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
            <input
              type="checkbox"
              checked={params.get('furnished') === 'true'}
              onChange={(e) => setParam('furnished', e.target.checked ? 'true' : '')}
              className="rounded border-light-outline text-light-primary focus:ring-light-primary"
            />
            <span className="font-body text-body-sm text-light-on-surface">Furnished only</span>
          </label>
        )}
        <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
          <input
            type="checkbox"
            checked={params.get('verifiedOnly') === 'true'}
            onChange={(e) => setParam('verifiedOnly', e.target.checked ? 'true' : '')}
            className="rounded border-light-outline text-light-primary focus:ring-light-primary"
          />
          <span className="font-body text-body-sm text-light-on-surface">Verified only</span>
        </label>
      </div>
    </div>
  );

  return (
    <Page>
      <TopBar />
      <main className="flex-1 flex flex-col">
        <Container className="pt-gutter-md md:pt-gutter-lg pb-gutter-md grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-lg items-start">
          {/* Desktop: filters stay on the left */}
          <aside className="hidden lg:block lg:col-span-3 lg:sticky lg:top-[84px] bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md" aria-label="Filters">
            {filters}
          </aside>

          <div className="lg:col-span-9 flex flex-col gap-gutter-md min-w-0">
            {/* Search and location */}
            <section className="flex flex-col md:flex-row gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm flex-1">
                <label className="relative flex-1 flex items-center">
                  <span className="sr-only">Search</span>
                  <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
                  <input
                    type="search"
                    value={q}
                    maxLength={100}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search Red Light, ELWA, Sinkor..."
                    className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-shadow"
                  />
                </label>
                <button
                  type="button"
                  aria-expanded={showFilters}
                  aria-controls="filterPanel"
                  onClick={() => setShowFilters((value) => !value)}
                  className={`press lg:hidden inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md rounded border ${
                    showFilters
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest border-light-outline text-light-on-surface hover:border-light-primary'
                  }`}
                >
                  <Icon name="tune" className="text-[18px]" />
                  <span className="font-label text-label-md">Filters{filtersOn ? ` (${filtersOn})` : ''}</span>
                </button>
              </div>
              <Link
                to="/location?next=/search"
                className="press flex items-center justify-between gap-gutter-sm min-h-[40px] md:min-h-[44px] md:w-72 px-gutter-md py-gutter-xs rounded bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary"
              >
                <span className="flex items-center gap-gutter-xs min-w-0">
                  <Icon name="location_on" className="text-light-primary text-[18px] shrink-0" />
                  <span className="font-body text-body-sm text-light-on-surface truncate">{placeLabel}</span>
                </span>
                <span className="font-label text-label-md text-light-primary shrink-0">Change</span>
              </Link>
            </section>

            {/* Type chips: quick switch between kinds of listing */}
            <div className="flex gap-gutter-xs overflow-x-auto no-scrollbar -mx-gutter-md px-gutter-md md:mx-0 md:px-0" role="tablist" aria-label="Type">
              {CATEGORY_OPTIONS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={category === value}
                  onClick={() => setParam('category', value)}
                  className={`press shrink-0 min-h-[36px] px-gutter-md rounded-full border font-label text-label-md transition-colors duration-150 ${
                    category === value
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest text-light-on-surface-variant border-light-outline-variant hover:border-light-primary hover:text-light-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Mobile and tablet: filters open on tap */}
            {showFilters && (
              <section id="filterPanel" className="lg:hidden animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md" aria-label="Filters">
                {filters}
              </section>
            )}

            {/* Results toolbar */}
            <section className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex flex-col">
                <h1 className="hidden md:block font-headline text-headline-lg text-light-on-surface">
                  {option[1]} in {placeShort}
                </h1>
                <span className="font-label text-label-md md:font-body md:text-body-md text-light-on-surface-variant" aria-live="polite">
                  {items === null ? 'Searching…' : `${total} ${total === 1 ? noun.replace(/s$/, '') : noun} found`}
                  {items !== null && rate && query.currency && (query.priceMin || query.priceMax) && (
                    <span className="block font-body text-body-sm">
                      ≈ prices use US$1 = L${rate.rate.toLocaleString('en-US')} ({shortDate(rate.effectiveAt)})
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-gutter-xs">
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => setParam('sort', e.target.value === 'relevant' ? '' : e.target.value)}
                  className="min-h-[36px] md:min-h-[40px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md focus:outline-none focus:ring-2 focus:ring-light-primary/20"
                >
                  <option value="relevant">Most relevant</option>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price: low to high</option>
                </select>
                <button
                  type="button"
                  onClick={() => setCompact((value) => !value)}
                  aria-label={compact ? 'Show as cards' : 'Show as a list'}
                  title={compact ? 'Show as cards' : 'Show as a list'}
                  className="press w-9 h-9 md:w-10 md:h-10 rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-on-surface hover:border-light-primary"
                >
                  <Icon name={compact ? 'grid_view' : 'view_list'} className="text-[18px]" />
                </button>
                <button
                  type="button"
                  aria-expanded={showMap}
                  onClick={() => setShowMap((value) => !value)}
                  className={`press inline-flex items-center gap-gutter-xs min-h-[36px] md:min-h-[40px] px-gutter-sm md:px-gutter-md rounded border font-label text-label-md ${
                    showMap
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-lowest border-light-outline-variant text-light-primary hover:border-light-primary'
                  }`}
                >
                  <Icon name="map" className="text-[16px]" />
                  <span>Map</span>
                </button>
              </div>
            </section>

            <AskBox setParams={setParams} />

            {showMap && <PinMap items={items ?? []} placeLabel={placeLabel} onClose={() => setShowMap(false)} onOpen={(id) => navigate(`/listing/${id}`)} />}

            {error && (
              <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
                {error}
              </p>
            )}

            {/* Promotions (feature.promotions): labelled, above and apart from the ranked results. */}
            {placeIds.communityId && <PromotionStrip communityId={placeIds.communityId} />}

            {items === null && (
              <div className={`grid gap-gutter-md md:gap-gutter-lg ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'}`}>
                {[0, 1, 2, 3].map((key) => (
                  <ListingCardSkeleton key={key} compact={compact} />
                ))}
              </div>
            )}

            {items && items.length > 0 && (
              <section className="flex flex-col gap-gutter-md md:gap-gutter-lg" aria-label="Results">
                <div className={`grid gap-gutter-md md:gap-gutter-lg ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'}`}>
                  {items.map((listing, index) => (
                    <ListingCard key={listing.id} listing={listing} categories={categories} compact={compact} linkLabel="View" index={index % PAGE_SIZE} />
                  ))}
                </div>
                {nextCursor && (
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="press self-center min-h-[44px] px-gutter-xl rounded border border-light-outline text-light-on-surface font-label text-label-lg hover:border-light-primary hover:text-light-primary disabled:opacity-60"
                  >
                    {loadingMore ? 'Loading…' : `Show more (${Math.max(0, total - items.length)} left)`}
                  </button>
                )}
              </section>
            )}

            {items && items.length === 0 && !error && (
              <section className="animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg md:p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
                <span className="w-14 h-14 rounded-full bg-light-surface-container-low flex items-center justify-center">
                  <Icon name="search_off" className="text-light-on-surface-variant text-[30px]" />
                </span>
                <h2 className="font-title text-title-md text-light-on-surface">{filtersOn || params.get('q') ? `No ${noun} match your search` : `No ${noun} listed in ${placeShort} yet`}</h2>
                <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant max-w-md">
                  {filtersOn || params.get('q')
                    ? 'Try clearing a filter or searching a wider area.'
                    : `Owners have not posted ${category === 'all' ? 'anything' : typeCopy(category.split(',')[0]).noun + 's'} here yet. Try a nearby community or the whole county.`}
                </p>
                <div className="flex flex-wrap justify-center gap-gutter-sm">
                  {(filtersOn || params.get('q')) && (
                    <button
                      type="button"
                      onClick={resetAll}
                      className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container"
                    >
                      Clear filters
                    </button>
                  )}
                  <Link
                    to="/location?next=/search"
                    className="press min-h-[40px] px-gutter-md rounded border border-light-outline text-light-on-surface inline-flex items-center font-label text-label-lg hover:border-light-primary"
                  >
                    Change location
                  </Link>
                </div>
              </section>
            )}
          </div>
        </Container>
        <SiteFooter />
      </main>
      <BottomNav />
    </Page>
  );
}

/**
 * Map on tap, to save data. Pins are placed by their (approximate) coordinates inside the box
 * of the results; no map tiles are downloaded.
 */
function PinMap({ items, placeLabel, onClose, onOpen }: { items: Listing[]; placeLabel: string; onClose: () => void; onOpen: (id: string) => void }) {
  const pins = items.filter((item) => typeof item.lat === 'number' && typeof item.lng === 'number') as Array<Listing & { lat: number; lng: number }>;
  const lats = pins.map((pin) => pin.lat);
  const lngs = pins.map((pin) => pin.lng);
  const pad = 0.004;
  const [minLat, maxLat] = [Math.min(...lats) - pad, Math.max(...lats) + pad];
  const [minLng, maxLng] = [Math.min(...lngs) - pad, Math.max(...lngs) + pad];
  const x = (lng: number) => 6 + ((lng - minLng) / (maxLng - minLng || 1)) * 88;
  // Pins hang above their point, so leave room at the top.
  const y = (lat: number) => 94 - ((lat - minLat) / (maxLat - minLat || 1)) * 74;

  return (
    <section className="animate-fade-up bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-gutter-sm">
        <span className="font-title text-title-md text-light-on-surface truncate">Map · {placeLabel}</span>
        <button type="button" onClick={onClose} className="press font-label text-label-md text-light-primary shrink-0 hover:underline">
          Hide map
        </button>
      </div>
      <div className="relative h-44 md:h-72 rounded bg-light-surface-variant border border-light-outline-variant overflow-hidden">
        {pins.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-gutter-xs p-gutter-md text-center">
            <Icon name="pin_drop" className="text-light-primary text-[28px]" />
            <span className="font-body text-body-sm text-light-on-surface">No pins to show for these results.</span>
          </div>
        ) : (
          pins.map((pin, index) => (
            <button
              key={pin.id}
              type="button"
              onClick={() => onOpen(pin.id)}
              title={pin.title}
              aria-label={`Open ${pin.title}`}
              style={{
                left: `${x(pin.lng)}%`,
                top: `${y(pin.lat)}%`,
                animationDelay: `${index * 50}ms`,
              }}
              className="absolute -translate-x-1/2 -translate-y-full text-light-primary hover:text-light-secondary hover:scale-110 transition-transform animate-fade-in"
            >
              <Icon name="location_on" filled className="text-[28px] drop-shadow" />
            </button>
          ))
        )}
      </div>
      <span className="font-body text-body-sm text-light-on-surface-variant">
        {pins.length} {pins.length === 1 ? 'pin' : 'pins'} on this page. Room pins are within about 200 m, not at the exact door.
      </span>
    </section>
  );
}
