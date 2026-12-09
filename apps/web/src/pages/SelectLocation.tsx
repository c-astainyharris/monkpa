import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  getCommunities,
  getCounties,
  getDistricts,
  getPopularCommunities,
  searchCommunities,
  type Community,
  type CommunityHit,
  type County,
  type District,
  type PopularCommunity,
} from '../api';
import { Icon } from '../ui/Icon';
import { Page } from '../ui/Shell';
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
      searchCommunities(text)
        .then((items) => live && setHits(items))
        .catch(() => live && setHits([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [filter]);

  const countyMatches = filter.trim().length >= 2 ? counties.filter((county) => county.name.toLowerCase().includes(filter.trim().toLowerCase())) : [];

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
      return { countyId: county.id, districtId: district.id, label: `${county.name} · ${district.name} (Any)`, short: `${district.name}, ${county.name}` };
    }
    return { countyId: county.id, label: `${county.name} (Any)`, short: `${county.name} County` };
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
    setCountyId('');
    setDistrictId('');
    setCommunityId('');
    setFilter('');
  };

  return (
    <Page bottom={92}>
      <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low"
            aria-label="Back"
          >
            <Icon name="arrow_back" className="text-[22px]" />
          </button>
          <h1 className="font-headline text-headline-md text-light-on-surface">Select location</h1>
        </div>
        <button type="button" onClick={reset} className="font-label text-label-md text-light-primary px-gutter-sm py-gutter-xs">
          Reset
        </button>
      </header>
      <main className="flex-1 flex flex-col gap-gutter-lg px-gutter-md pt-gutter-md pb-gutter-md">
        {/* Quick search filter */}
        <section className="flex flex-col gap-gutter-xs">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">Filter communities or counties</span>
            <div className="relative flex items-center">
              <Icon name="search" className="absolute left-gutter-md text-light-on-surface-variant text-[20px]" />
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Type Red Light, ELWA, Duport Road, Bong..."
                className="w-full min-h-[44px] pl-[44px] pr-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none"
              />
            </div>
          </label>
          {(hits.length > 0 || countyMatches.length > 0) && (
            <ul className="flex flex-col gap-gutter-xs pt-gutter-xs" aria-label="Matching places">
              {countyMatches.map((match) => (
                <li key={match.id}>
                  <button
                    type="button"
                    onClick={() => choose({ countyId: match.id, label: `${match.name} (Any)`, short: `${match.name} County` })}
                    className="w-full min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between hover:border-light-primary text-left"
                  >
                    <span className="font-body text-body-md text-light-on-surface">{match.name} County</span>
                    <span className="font-label text-label-md text-light-primary">Select</span>
                  </button>
                </li>
              ))}
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => choose(fromHit(hit))}
                    className="w-full min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between gap-gutter-sm hover:border-light-primary text-left"
                  >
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
            <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs">No place matches “{filter.trim()}”. Pick from the lists below.</p>
          )}
        </section>

        {/* Guided 3-level selector */}
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md" aria-labelledby="guided-heading">
          <h2 id="guided-heading" className="font-title text-title-md text-light-on-surface">
            County → District → Community
          </h2>
          {error && (
            <p role="alert" className="font-body text-body-sm text-light-error">
              {error}
            </p>
          )}
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">1. County (all 15 counties)</span>
            <select
              value={countyId}
              onChange={(e) => {
                setCountyId(e.target.value);
                setDistrictId('');
                setCommunityId('');
              }}
              className={selectClass}
            >
              <option value="">Any county in Liberia</option>
              {counties.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} County
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">2. District</span>
            <select
              value={districtId}
              disabled={!countyId}
              onChange={(e) => {
                setDistrictId(e.target.value);
                setCommunityId('');
              }}
              className={selectClass}
            >
              <option value="">Any district</option>
              {districts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">3. Community</span>
            <select value={communityId} disabled={!districtId || communities.length === 0} onChange={(e) => setCommunityId(e.target.value)} className={selectClass}>
              <option value="">{districtId && communities.length === 0 ? 'No communities listed yet' : 'Any community'}</option>
              {communities.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        {recent.length > 0 && (
          <section className="flex flex-col gap-gutter-sm" aria-labelledby="recent-heading">
            <h2 id="recent-heading" className="font-title text-title-md text-light-on-surface">
              Recent locations
            </h2>
            <div className="flex flex-col gap-gutter-xs">
              {recent.map((place) => (
                <button
                  key={place.label}
                  type="button"
                  onClick={() => choose(place)}
                  className="w-full min-h-[44px] px-gutter-md py-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-between hover:border-light-primary text-left"
                >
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
                  className="min-h-[40px] px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-md text-light-on-surface hover:border-light-primary"
                >
                  {item.name}
                  {item.county.name !== 'Montserrado' ? ` (${item.county.name})` : ''}
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
      {/* Sticky confirmation bar */}
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant p-gutter-md">
        <button
          type="button"
          onClick={() => confirm(chosen)}
          className="w-full inline-flex items-center justify-center gap-gutter-sm min-h-[48px] px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change"
        >
          <span className="font-label text-label-lg truncate">{chosen.countyId ? `Show rooms in ${chosen.short}` : 'Show rooms anywhere in Liberia'}</span>
        </button>
      </div>
    </Page>
  );
}
