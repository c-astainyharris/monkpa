import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getCommunities, getCounties, getDistricts, getPopularCommunities, searchCommunities, type Community, type CommunityHit, type County, type District, type PopularCommunity } from '../api';
import { Icon } from '../ui/Icon';
import { BackHeader, Container, Page, SiteFooter } from '../ui/Shell';
import { usePilot } from '../ui/pilot';
import { ANY_PLACE, loadPlace, loadRecentPlaces, placeParams, storePlace, type SearchPlace } from '../ui/state';

const selectClass =
  'min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none disabled:opacity-60';

/** Where to go after choosing: only same-site paths. */
const safeTarget = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/search');

/**
 * County → District → Community from the gazetteer API, "Any" allowed at each level, with a
 * quick filter that understands local spellings ("Redlight", "ELWA").
 */
export function SelectLocation() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const target = safeTarget(params.get('next'));
  const start = loadPlace();

  const [counties, setCounties] = useState<County[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [countyId, setCountyId] = useState(start.countyId ?? '');
  const [districtId, setDistrictId] = useState(start.districtId ?? '');
  const [communityId, setCommunityId] = useState(start.communityId ?? '');
  const [filter, setFilter] = useState('');
  const pilot = usePilot();
  const [hits, setHits] = useState<CommunityHit[]>([]);
  const [popular, setPopular] = useState<PopularCommunity[]>([]);
  const [error, setError] = useState('');
  const recent = useMemo(() => loadRecentPlaces(), []);

  useEffect(() => {
    getCounties()
      .then(setCounties)
      .catch(() => setError('Counties could not load. Check your connection.'));
    getPopularCommunities(8)
      .then(setPopular)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setDistricts([]);
    if (!countyId) return;
    let live = true;
    getDistricts(countyId)
      .then((items) => live && setDistricts(items))
      .catch(() => live && setError('Districts could not load.'));
    return () => {
      live = false;
    };
  }, [countyId]);

  useEffect(() => {
    setCommunities([]);
    if (!districtId) return;
    let live = true;
    getCommunities(districtId)
      .then((items) => live && setCommunities(items))
      .catch(() => live && setError('Communities could not load.'));
    return () => {
      live = false;
    };
  }, [districtId]);

  // Quick filter: communities by name or local spelling, and counties by name.
  useEffect(() => {
    const text = filter.trim();
    if (text.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      searchCommunities(text, pilot?.id)
        .then((items) => live && setHits(items))
        .catch(() => live && setHits([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [filter, pilot]);

  // During the pilot only the pilot county is offered, and it is chosen from the start.
  const shownCounties = pilot ? counties.filter((item) => item.id === pilot.id) : counties;
  useEffect(() => {
    if (pilot && !countyId) setCountyId(pilot.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pilot]);

  const countyMatches = filter.trim().length >= 2 ? shownCounties.filter((county) => county.name.toLowerCase().includes(filter.trim().toLowerCase())) : [];

  const county = counties.find((item) => item.id === countyId);
  const district = districts.find((item) => item.id === districtId);
  const community = communities.find((item) => item.id === communityId);

  const chosen: SearchPlace = useMemo(() => {
    if (!county) return ANY_PLACE;
    if (community && district) {
      return {
        countyId: county.id,
        districtId: district.id,
        communityId: community.id,
        label: `${county.name} · ${district.name} · ${community.name}`,
        short: `${community.name}, ${district.name}`,
      };
    }
    if (district) {
      return {
        countyId: county.id,
        districtId: district.id,
        label: `${county.name} · ${district.name} (Any)`,
        short: `${district.name}, ${county.name}`,
      };
    }
    return {
      countyId: county.id,
      label: `${county.name} (Any)`,
      short: `${county.name} County`,
    };
  }, [county, district, community]);

  const confirm = (place: SearchPlace) => {
    storePlace(place);
    if (target.startsWith('/search')) {
      navigate(`/search?${new URLSearchParams(placeParams(place))}`);
    } else {
      navigate(target);
    }
  };

  const choose = (place: SearchPlace) => {
    setCountyId(place.countyId ?? '');
    setDistrictId(place.districtId ?? '');
    setCommunityId(place.communityId ?? '');
    setFilter('');
    confirm(place);
  };

  const fromHit = (hit: { id: string; name: string; district: { id: string; name: string }; county: { id: string; name: string } }): SearchPlace => ({
    countyId: hit.county.id,
    districtId: hit.district.id,
    communityId: hit.id,
    label: `${hit.county.name} · ${hit.district.name} · ${hit.name}`,
    short: `${hit.name}, ${hit.district.name}`,
  });

  const reset = () => {
    setCountyId(pilot?.id ?? '');
    setDistrictId('');
    setCommunityId('');
    setFilter('');
  };

  const loadingDistricts = Boolean(countyId) && districts.length === 0 && !error;
  const showLabel = chosen.countyId ? `Show listings in ${chosen.short}` : `Show listings anywhere in ${pilot?.name ?? 'Liberia'}`;
  const rowClass =
    'press w-full min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between gap-gutter-sm hover:border-light-primary hover:bg-light-primary/5 transition-colors text-left';

  return (
    <Page bottom={92}>
      <BackHeader
        title="Choose a location"
        fallback={target}
        actions={
          <button type="button" onClick={reset} className="press font-label text-label-md text-light-primary px-gutter-sm py-gutter-xs rounded hover:bg-light-primary/5">
            Reset
          </button>
        }
      />
      <main className="flex-1 flex flex-col">
        <Container className="pt-gutter-md md:pt-gutter-lg pb-gutter-md grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
          <div className="lg:col-span-7 flex flex-col gap-gutter-lg">
            {/* Quick search */}
            <section className="flex flex-col gap-gutter-xs">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-light-on-surface">Search for a community or county</span>
                <div className="relative flex items-center">
                  <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
                  <input
                    type="search"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder={pilot ? 'Type Red Light, ELWA, Brewerville, Bensonville...' : 'Type Red Light, ELWA, Gbarnga, Ganta...'}
                    className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-shadow"
                  />
                </div>
              </label>
              {(hits.length > 0 || countyMatches.length > 0) && (
                <ul className="flex flex-col gap-gutter-xs pt-gutter-xs animate-fade-in" aria-label="Matching places">
                  {countyMatches.map((match) => (
                    <li key={match.id}>
                      <button
                        type="button"
                        onClick={() =>
                          choose({
                            countyId: match.id,
                            label: `${match.name} (Any)`,
                            short: `${match.name} County`,
                          })
                        }
                        className={rowClass}
                      >
                        <span className="font-body text-body-md text-light-on-surface">{match.name} County</span>
                        <span className="font-label text-label-md text-light-primary">Select</span>
                      </button>
                    </li>
                  ))}
                  {hits.map((hit) => (
                    <li key={hit.id}>
                      <button type="button" onClick={() => choose(fromHit(hit))} className={rowClass}>
                        <span className="flex flex-col min-w-0">
                          <span className="font-body text-body-md text-light-on-surface">{hit.name}</span>
                          <span className="font-body text-body-sm text-light-on-surface-variant truncate">
                            {hit.district.name}, {hit.county.name}
                            {hit.matchedAlias ? ` · also “${hit.matchedAlias}”` : ''}
                          </span>
                        </span>
                        <span className="font-label text-label-md text-light-primary shrink-0">Select</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {filter.trim().length >= 2 && hits.length === 0 && countyMatches.length === 0 && (
                <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs">No place matches “{filter.trim()}”. Try another spelling, or choose from the lists below.</p>
              )}
            </section>

            {/* County, district, community */}
            <section
              className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md"
              aria-labelledby="guided-heading"
            >
              <h2 id="guided-heading" className="font-title text-title-md text-light-on-surface">
                Or choose step by step
              </h2>
              {pilot && <p className="font-body text-body-sm text-light-on-surface-variant -mt-gutter-sm">MonKpa is starting in {pilot.name} County. Other counties will open later.</p>}
              {error && (
                <p role="alert" className="font-body text-body-sm text-light-error">
                  {error}
                </p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-gutter-md">
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md text-light-on-surface-variant">County</span>
                  {counties.length === 0 && !error ? (
                    <span className="skeleton h-[44px] rounded" aria-label="Loading counties" />
                  ) : (
                    <select
                      value={countyId}
                      onChange={(e) => {
                        setCountyId(e.target.value);
                        setDistrictId('');
                        setCommunityId('');
                      }}
                      className={selectClass}
                    >
                      {!pilot && <option value="">Any county</option>}
                      {shownCounties.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md text-light-on-surface-variant">District</span>
                  {loadingDistricts ? (
                    <span className="skeleton h-[44px] rounded" aria-label="Loading districts" />
                  ) : (
                    <select
                      value={districtId}
                      disabled={!countyId}
                      onChange={(e) => {
                        setDistrictId(e.target.value);
                        setCommunityId('');
                      }}
                      className={selectClass}
                    >
                      <option value="">{countyId ? 'Any district' : 'Choose a county first'}</option>
                      {districts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md text-light-on-surface-variant">Community</span>
                  <select value={communityId} disabled={!districtId || communities.length === 0} onChange={(e) => setCommunityId(e.target.value)} className={selectClass}>
                    <option value="">{!districtId ? 'Choose a district first' : communities.length === 0 ? 'None listed yet' : 'Any community'}</option>
                    {communities.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {districtId && communities.length === 0 && (
                <p className="p-gutter-sm rounded bg-light-surface-container-low font-body text-body-sm text-light-on-surface-variant animate-fade-in">
                  No towns or communities are listed for {district?.name ?? 'this district'} yet. You can still search the whole district.
                </p>
              )}
            </section>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-gutter-lg lg:sticky lg:top-[84px]">
            {/* Desktop: the chosen place and the button stay on the right */}
            <section className="hidden lg:flex flex-col gap-gutter-sm bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg shadow-card">
              <span className="font-label text-label-md text-light-on-surface-variant">Selected</span>
              <span className="font-title text-title-md text-light-on-surface flex items-center gap-gutter-xs">
                <Icon name="location_on" className="text-light-primary text-[20px]" />
                {chosen.countyId ? chosen.label : `Anywhere in ${pilot?.name ?? 'Liberia'}`}
              </span>
              <button
                type="button"
                onClick={() => confirm(chosen)}
                className="press w-full min-h-[48px] px-gutter-lg rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container hover:shadow-card transition font-label text-label-lg"
              >
                {showLabel}
              </button>
            </section>

            {recent.length > 0 && (
              <section className="flex flex-col gap-gutter-sm" aria-labelledby="recent-heading">
                <h2 id="recent-heading" className="font-title text-title-md text-light-on-surface">
                  Recent locations
                </h2>
                <div className="flex flex-col gap-gutter-xs">
                  {recent.map((place) => (
                    <button key={place.label} type="button" onClick={() => choose(place)} className={rowClass}>
                      <span className="flex items-center gap-gutter-sm min-w-0">
                        <Icon name="history" className="text-light-on-surface-variant text-[18px]" />
                        <span className="font-body text-body-md text-light-on-surface truncate">{place.label}</span>
                      </span>
                      <span className="font-label text-label-md text-light-primary shrink-0">Select</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {popular.length > 0 && (
              <section className="flex flex-col gap-gutter-sm" aria-labelledby="popular-heading">
                <h2 id="popular-heading" className="font-title text-title-md text-light-on-surface">
                  Popular communities
                </h2>
                <div className="flex flex-wrap gap-gutter-sm">
                  {popular.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => choose(fromHit(item))}
                      className="press min-h-[40px] px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-md text-light-on-surface hover:border-light-primary hover:text-light-primary transition-colors"
                    >
                      {item.name}
                      {item.county.name !== 'Montserrado' ? ` (${item.county.name})` : ''}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </Container>
        <SiteFooter />
        {/* Room for the bottom bar on tablets */}
        <div className="hidden md:block lg:hidden h-[88px]" aria-hidden="true" />
      </main>
      {/* Confirmation bar on phones and tablets */}
      <div className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] md:max-w-none z-30 bg-light-surface-container-lowest/95 backdrop-blur border-t border-light-outline-variant p-gutter-md">
        <button
          type="button"
          onClick={() => confirm(chosen)}
          className="press w-full md:max-w-xl md:mx-auto md:flex inline-flex items-center justify-center gap-gutter-sm min-h-[48px] px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors"
        >
          <span className="font-label text-label-lg truncate">{showLabel}</span>
        </button>
      </div>
    </Page>
  );
}
