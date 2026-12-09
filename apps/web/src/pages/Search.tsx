import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getListings, type Listing, type ListingQuery } from '../api';
import { Icon } from '../ui/Icon';
import { ListingCard } from '../ui/ListingCard';
import { BottomNav, Page, TopBar } from '../ui/Shell';
import { loadPlace, placeParams } from '../ui/state';

const PAGE_SIZE = 20;

// Filter keys kept in the address, so a search can be shared or reopened.
const FILTER_KEYS = ['category', 'currency', 'priceMin', 'priceMax', 'bathroomType', 'waterSource', 'power', 'hasFence', 'furnished', 'verifiedOnly'] as const;

const CATEGORY_OPTIONS: Array<[string, string]> = [
  ['all', 'All categories'],
  ['empty_single_room', 'Empty Room'],
  ['apartment', 'Apartment'],
  ['whole_house', 'Whole House'],
  ['shop,office', 'Shops & Offices'],
  ['hotel,guest_house', 'Hotels & Guest Houses'],
  ['restaurant,cook_shop', 'Restaurants & Cook Shops'],
];

const selectClass =
  'min-h-[40px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface font-body text-body-sm focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none';

/** Search results with filters, sort, list/compact view and an on-demand pin map. */
export function SearchPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const place = loadPlace();
  // A place in the address wins over the remembered one (shared links).
  const placeIds = useMemo(() => {
    const fromUrl = { countyId: params.get('countyId') ?? '', districtId: params.get('districtId') ?? '', communityId: params.get('communityId') ?? '' };
    return fromUrl.countyId || fromUrl.communityId || fromUrl.districtId ? fromUrl : placeParams(place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const placeLabel = params.get('countyId') && params.get('countyId') !== place.countyId ? 'Chosen location' : place.label;

  const category = params.get('category') ?? 'empty_single_room';
  const sort = params.get('sort') ?? 'relevant';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [showFilters, setShowFilters] = useState(false);
  const [compact, setCompact] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [items, setItems] = useState<Listing[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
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

  const query = useMemo<ListingQuery>(() => {
    const value = (key: string) => params.get(key) ?? '';
    const priceSet = value('priceMin') || value('priceMax');
    return {
      q: value('q'),
      category: category === 'all' ? '' : category,
      sort,
      // A price filter needs a currency; with "USD & LRD" the price is read as dollars.
      currency: value('currency') || (priceSet ? 'USD' : ''),
      priceMin: value('priceMin'),
      priceMax: value('priceMax'),
      bathroomType: value('bathroomType'),
      waterSource: value('waterSource'),
      power: value('power'),
      hasFence: value('hasFence'),
      furnished: value('furnished'),
      verifiedOnly: value('verifiedOnly'),
      ...placeIds,
      limit: String(PAGE_SIZE),
    };
  }, [params, category, sort, placeIds]);

  useEffect(() => {
    let live = true;
    setItems(null);
    setError('');
    setPage(1);
    getListings({ ...query, page: '1' })
      .then((result) => {
        if (!live) return;
        setItems(result.items);
        setTotal(result.total);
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

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = page + 1;
      const result = await getListings({ ...query, page: String(next) });
      setItems((current) => [...(current ?? []), ...result.items]);
      setPage(next);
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
  const noun = category === 'empty_single_room' ? ['room', 'rooms'] : ['place', 'places'];
  const filtersOn = FILTER_KEYS.filter((key) => key !== 'category' && params.get(key)).length;

  return (
    <Page>
      <TopBar />
      <main className="flex-1 flex flex-col gap-gutter-md px-gutter-md pt-gutter-md pb-gutter-md">
        {/* Search & location bar */}
        <section className="flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <label className="relative flex-1 flex items-center">
              <span className="sr-only">Search rooms</span>
              <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
              <input
                type="search"
                value={q}
                maxLength={100}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Red Light, ELWA, Sinkor..."
                className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
              />
            </label>
            <button
              type="button"
              aria-expanded={showFilters}
              aria-controls="filterPanel"
              onClick={() => setShowFilters((value) => !value)}
              className="inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface hover:border-light-primary"
            >
              <Icon name="tune" className="text-[18px]" />
              <span className="font-label text-label-md">Filters{filtersOn ? ` (${filtersOn})` : ''}</span>
            </button>
          </div>
          <Link
            to="/location?next=/search"
            className="flex items-center justify-between min-h-[40px] px-gutter-md py-gutter-xs rounded bg-light-surface-container-low border border-light-outline-variant"
          >
            <span className="flex items-center gap-gutter-xs min-w-0">
              <Icon name="location_on" className="text-light-primary text-[18px] shrink-0" />
              <span className="font-body text-body-sm text-light-on-surface truncate">{placeLabel}</span>
            </span>
            <span className="font-label text-label-md text-light-primary shrink-0">Change</span>
          </Link>
        </section>

        {/* Collapsible filter panel */}
        {showFilters && (
          <section id="filterPanel" className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md" aria-label="Property filters">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-md text-light-on-surface">Filter rooms</h2>
              <button type="button" onClick={resetAll} className="font-label text-label-md text-light-primary">
                Clear all
              </button>
            </div>
            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Category</span>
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
                  <option value="">USD &amp; LRD</option>
                  <option value="USD">USD ($)</option>
                  <option value="LRD">LRD (L$)</option>
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Min price ({symbol})</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="0"
                  value={params.get('priceMin') ?? ''}
                  onChange={(e) => setParam('priceMin', e.target.value)}
                  className={selectClass}
                />
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Max price ({symbol})</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder={currency === 'LRD' ? '20000' : '200'}
                  value={params.get('priceMax') ?? ''}
                  onChange={(e) => setParam('priceMax', e.target.value)}
                  className={selectClass}
                />
              </label>
              {!currency && (params.get('priceMin') || params.get('priceMax')) && (
                <p className="col-span-2 font-body text-body-sm text-light-on-surface-variant">Price filter shows rooms priced in US dollars. Choose LRD for Liberian-dollar prices.</p>
              )}
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Bathroom</span>
                <select value={params.get('bathroomType') ?? ''} onChange={(e) => setParam('bathroomType', e.target.value)} className={selectClass}>
                  <option value="">Any</option>
                  <option value="private">Private</option>
                  <option value="shared">Shared</option>
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Water</span>
                <select value={params.get('waterSource') ?? ''} onChange={(e) => setParam('waterSource', e.target.value)} className={selectClass}>
                  <option value="">Any</option>
                  <option value="pipe">Pipe water</option>
                  <option value="well">Well water</option>
                  <option value="pump">Hand pump</option>
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Electricity</span>
                <select value={params.get('power') ?? ''} onChange={(e) => setParam('power', e.target.value)} className={selectClass}>
                  <option value="">Any</option>
                  <option value="lec">LEC</option>
                  <option value="solar">Solar</option>
                  <option value="generator">Generator</option>
                  <option value="none">None</option>
                </select>
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface-variant">Fence / gate</span>
                <select value={params.get('hasFence') ?? ''} onChange={(e) => setParam('hasFence', e.target.value)} className={selectClass}>
                  <option value="">Any</option>
                  <option value="true">Fenced / gated</option>
                  <option value="false">Open yard</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant">
              <label className="inline-flex items-center gap-gutter-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={params.get('furnished') === 'true'}
                  onChange={(e) => setParam('furnished', e.target.checked ? 'true' : '')}
                  className="rounded border-light-outline text-light-primary focus:ring-light-primary"
                />
                <span className="font-body text-body-sm text-light-on-surface">Furnished only</span>
              </label>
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
          </section>
        )}

        {/* Results toolbar */}
        <section className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <span className="font-label text-label-md text-light-on-surface-variant" aria-live="polite">
            {items === null ? 'Searching…' : `${total} ${total === 1 ? noun[0] : noun[1]} available`}
          </span>
          <div className="flex items-center gap-gutter-xs">
            <select
              aria-label="Sort listings"
              value={sort}
              onChange={(e) => setParam('sort', e.target.value === 'relevant' ? '' : e.target.value)}
              className="min-h-[36px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-md focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none"
            >
              <option value="relevant">Most Relevant</option>
              <option value="newest">Newest</option>
              <option value="price_asc">Price: Low to High</option>
            </select>
            <button
              type="button"
              onClick={() => setCompact((value) => !value)}
              aria-label={compact ? 'Switch to large cards' : 'Switch to compact list view'}
              className="w-9 h-9 rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-on-surface"
            >
              <Icon name={compact ? 'grid_view' : 'view_list'} className="text-[18px]" />
            </button>
            <button
              type="button"
              aria-expanded={showMap}
              onClick={() => setShowMap((value) => !value)}
              className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-primary font-label text-label-md"
            >
              <Icon name="map" className="text-[16px]" />
              <span>Map</span>
            </button>
          </div>
        </section>

        {showMap && <PinMap items={items ?? []} placeLabel={placeLabel} onClose={() => setShowMap(false)} onOpen={(id) => navigate(`/listing/${id}`)} />}

        {error && (
          <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
            {error}
          </p>
        )}

        {items && items.length > 0 && (
          <section className="flex flex-col gap-gutter-md" aria-label="Room listings">
            {items.map((listing) => (
              <ListingCard key={listing.id} listing={listing} compact={compact} linkLabel="View room" />
            ))}
            {items.length < total && (
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="min-h-[44px] rounded border border-light-outline text-light-on-surface font-label text-label-lg disabled:opacity-60"
              >
                {loadingMore ? 'Loading…' : `Show more (${total - items.length} left)`}
              </button>
            )}
          </section>
        )}

        {items && items.length === 0 && !error && (
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
            <Icon name="search_off" className="text-light-on-surface-variant text-[36px]" />
            <h2 className="font-title text-title-md text-light-on-surface">No {noun[1]} match those filters</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">Try clearing a filter or expanding your community search.</p>
            <button type="button" onClick={resetAll} className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
              Reset filters
            </button>
          </section>
        )}
      </main>
      <BottomNav />
    </Page>
  );
}

/**
 * On-demand map: opened only on tap, to save data. Pins are placed by their (approximate)
 * coordinates inside the box of the results; no map tiles are downloaded.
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
    <section className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
      <div className="flex items-center justify-between gap-gutter-sm">
        <span className="font-title text-title-md text-light-on-surface truncate">Map ({placeLabel})</span>
        <button type="button" onClick={onClose} className="font-label text-label-md text-light-primary shrink-0">
          Hide map
        </button>
      </div>
      <div className="relative h-44 rounded bg-light-surface-variant border border-light-outline-variant overflow-hidden">
        {pins.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-gutter-xs p-gutter-md text-center">
            <Icon name="pin_drop" className="text-light-primary text-[28px]" />
            <span className="font-body text-body-sm text-light-on-surface">No pins to show for these results.</span>
          </div>
        ) : (
          pins.map((pin) => (
            <button
              key={pin.id}
              type="button"
              onClick={() => onOpen(pin.id)}
              title={pin.title}
              aria-label={`Open ${pin.title}`}
              style={{ left: `${x(pin.lng)}%`, top: `${y(pin.lat)}%` }}
              className="absolute -translate-x-1/2 -translate-y-full text-light-primary hover:text-light-secondary"
            >
              <Icon name="location_on" filled className="text-[28px]" />
            </button>
          ))
        )}
      </div>
      <span className="font-body text-body-sm text-light-on-surface-variant">
        {pins.length} {pins.length === 1 ? 'pin' : 'pins'} on this page. Room pins are within about 200 m, not the exact door. The map loads only on tap to save mobile data.
      </span>
    </section>
  );
}
