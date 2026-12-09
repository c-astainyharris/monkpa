import { useEffect, useId, useRef, useState } from 'react';
import { LocateFixed, MapPin, Search } from 'lucide-react';
import {
  getCommunities,
  getCounties,
  getDistricts,
  searchCommunities,
  type Community,
  type CommunityHit,
  type County,
  type District,
} from './api';

export type PlaceValue = { countyId: string; districtId: string; communityId: string };
export const emptyPlace: PlaceValue = { countyId: '', districtId: '', communityId: '' };

type Props = {
  value: PlaceValue;
  onChange: (next: PlaceValue) => void;
  /** Search: every level may be "Any". Create: county and district are required. */
  mode: 'search' | 'create';
};

/**
 * County › District › Community, as in the spec's search inputs ("any" allowed at each level)
 * and the listing's required location. A quick-find box above the lists accepts local
 * spellings ("Redlight", "ELWA") and fills all three levels at once.
 */
export function LocationPicker({ value, onChange, mode }: Props) {
  const ids = useId();
  const [counties, setCounties] = useState<County[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [error, setError] = useState('');
  const any = mode === 'search';

  useEffect(() => {
    getCounties().then(setCounties).catch(() => setError('Could not load counties.'));
  }, []);

  useEffect(() => {
    setDistricts([]);
    if (!value.countyId) return;
    getDistricts(value.countyId).then(setDistricts).catch(() => setError('Could not load districts.'));
  }, [value.countyId]);

  useEffect(() => {
    setCommunities([]);
    if (!value.districtId) return;
    getCommunities(value.districtId).then(setCommunities).catch(() => setError('Could not load communities.'));
  }, [value.districtId]);

  const district = districts.find((d) => d.id === value.districtId);
  const communityNeeded = mode === 'create' && !!district && district.communityCount > 0;

  return (
    <fieldset className="place-picker">
      <legend>Location</legend>
      <CommunityFinder
        countyId={any ? undefined : value.countyId || undefined}
        onPick={(hit) => onChange({ countyId: hit.county.id, districtId: hit.district.id, communityId: hit.id })}
      />
      <div className="place-levels">
        <label htmlFor={`${ids}-county`}>
          County
          <select
            id={`${ids}-county`}
            value={value.countyId}
            required={!any}
            onChange={(e) => onChange({ countyId: e.target.value, districtId: '', communityId: '' })}
          >
            <option value="">{any ? 'Any county' : 'Choose a county'}</option>
            {counties.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label htmlFor={`${ids}-district`}>
          District
          <select
            id={`${ids}-district`}
            value={value.districtId}
            required={!any}
            disabled={!value.countyId}
            onChange={(e) => onChange({ ...value, districtId: e.target.value, communityId: '' })}
          >
            <option value="">{any ? 'Any district' : 'Choose a district'}</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </label>
        <label htmlFor={`${ids}-community`}>
          Community
          <select
            id={`${ids}-community`}
            value={value.communityId}
            required={communityNeeded}
            disabled={!value.districtId || communities.length === 0}
            onChange={(e) => onChange({ ...value, communityId: e.target.value })}
          >
            <option value="">
              {any ? 'Any community' : communities.length ? 'Choose a community' : value.districtId ? 'None listed yet' : 'Choose a district first'}
            </option>
            {communities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="muted">{error}</p>}
    </fieldset>
  );
}

/** Type-ahead over every community name and local spelling. */
function CommunityFinder({ countyId, onPick }: { countyId?: string; onPick: (hit: CommunityHit) => void }) {
  const listId = useId();
  const [text, setText] = useState('');
  const [hits, setHits] = useState<CommunityHit[]>([]);
  const [open, setOpen] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const ticket = ++latest.current;
    const timer = window.setTimeout(() => {
      searchCommunities(q, countyId)
        .then((items) => {
          if (ticket === latest.current) setHits(items);
        })
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [text, countyId]);

  return (
    <div className="community-finder">
      <label htmlFor={`${listId}-input`}>Find a community</label>
      <div className="finder-box">
        <Search size={18} aria-hidden="true" />
        <input
          id={`${listId}-input`}
          role="combobox"
          aria-expanded={open && hits.length > 0}
          aria-controls={`${listId}-list`}
          aria-autocomplete="list"
          autoComplete="off"
          value={text}
          placeholder="e.g. Red Light, ELWA, Duport Road"
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        />
      </div>
      {open && hits.length > 0 && (
        <ul id={`${listId}-list`} role="listbox" className="finder-list">
          {hits.map((hit) => (
            <li key={hit.id} role="option" aria-selected="false">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(hit);
                  setText(hit.name);
                  setOpen(false);
                }}
              >
                <span>
                  <b>{hit.name}</b>
                  {hit.matchedAlias && <span className="finder-alias"> · typed as “{hit.matchedAlias}”</span>}
                </span>
                <small>{hit.district.name}, {hit.county.name}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export type Pin = { lat: string; lng: string };

/**
 * Map pin for a listing. The API rejects a pin outside the chosen county
 * (location.pin_outside_county). Until the MapLibre map is added (it opens only on tap,
 * never in low-data mode), the lister can use the phone's location or type coordinates.
 */
export function PinPicker({ value, onChange }: { value: Pin; onChange: (next: Pin) => void }) {
  const ids = useId();
  const [status, setStatus] = useState('');
  const locate = () => {
    if (!('geolocation' in navigator)) {
      setStatus('This phone cannot share its location. Type the coordinates instead.');
      return;
    }
    setStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({ lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) });
        setStatus(`Pin set within about ${Math.round(pos.coords.accuracy)} m. Stand at the place when you do this.`);
      },
      () => setStatus('Location was not shared. Allow location access, or type the coordinates.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  return (
    <fieldset className="pin-picker">
      <legend>Map pin</legend>
      <p className="muted">
        <MapPin size={14} aria-hidden="true" /> The pin must be inside the county you chose. Seekers see room and house pins only to within about 200 m.
      </p>
      <button type="button" className="btn btn-outline" onClick={locate}>
        <LocateFixed size={18} aria-hidden="true" /> Use my current location
      </button>
      <div className="two">
        <label htmlFor={`${ids}-lat`}>
          Latitude
          <input id={`${ids}-lat`} required inputMode="decimal" value={value.lat} placeholder="6.2853" onChange={(e) => onChange({ ...value, lat: e.target.value })} />
        </label>
        <label htmlFor={`${ids}-lng`}>
          Longitude
          <input id={`${ids}-lng`} required inputMode="decimal" value={value.lng} placeholder="-10.7058" onChange={(e) => onChange({ ...value, lng: e.target.value })} />
        </label>
      </div>
      {status && <p className="muted" role="status">{status}</p>}
    </fieldset>
  );
}
