import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ApiError,
  assignCommunity,
  getAgentListings,
  getAgentOverview,
  getAgents,
  recordVisit,
  resendOwnerLink,
  searchCommunities,
  unassignCommunity,
  type AgentListing,
  type AgentOverview,
  type AgentRow,
  type CommunityHit,
  type Confirmation,
} from '../api';
import { Icon } from '../ui/Icon';
import { shortDate, whenLabel } from '../ui/format';
import { useToast } from '../ui/state';

/**
 * Field agents. Spec: "Field agent: list a room for an owner with consent; record site visits";
 * admin console: "Field agents: assign communities, see listings created on owners' behalf".
 */

const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md';
const field = 'min-h-[40px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface';
const problem = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const CONFIRMATION: Record<Confirmation, [string, string]> = {
  waiting: ['Waiting for the owner', 'bg-warning-container text-on-warning-container'],
  expired: ['Link expired', 'bg-light-error-container text-light-on-error-container'],
  confirmed: ['Owner confirmed', 'bg-success-container text-on-success-container'],
  declined: ['Owner said no', 'bg-light-surface-container-high text-light-on-surface-variant'],
};
export const confirmationChip = (state: Confirmation) => (
  <span data-confirmation={state} className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm whitespace-nowrap ${CONFIRMATION[state][1]}`}>
    {CONFIRMATION[state][0]}
  </span>
);
const Section = ({ title, label, hint, children, action }: { title: string; label: string; hint?: string; children: ReactNode; action?: ReactNode }) => (
  <section className={`${card} flex flex-col`} aria-label={label}>
    <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
      <div className="flex flex-col">
        <h2 className="font-title text-title-lg text-light-on-surface">{title}</h2>
        {hint && <span className="font-body text-body-sm text-light-on-surface-variant">{hint}</span>}
      </div>
      {action}
    </div>
    <div className="p-gutter-md flex flex-col gap-gutter-sm">{children}</div>
  </section>
);

// ---------- The agent's own page ----------

export function FieldWorkSection() {
  const toast = useToast();
  const [data, setData] = useState<AgentOverview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    getAgentOverview()
      .then(setData)
      .catch((e) => setError(problem(e, 'Your field work could not load.')));
  }, []);
  useEffect(load, [load]);

  const resend = async (id: string) => {
    try {
      await resendOwnerLink(id);
      toast('Link sent to the owner again');
      load();
    } catch (e) {
      toast(problem(e, 'The link was not sent.'));
    }
  };

  if (!data) return <p className="font-body text-body-sm text-light-on-surface-variant">{error || 'Loading…'}</p>;
  return (
    <div className="flex flex-col gap-gutter-lg">
      <Section
        title="Your communities"
        label="Your communities"
        hint={data.unrestricted ? 'As an admin you can list and visit anywhere.' : 'You list rooms and record visits only here. The super admin assigns them.'}
        action={
          <Link to="/create-listing" className="inline-flex items-center gap-gutter-xs min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
            <Icon name="add" className="text-[18px]" /> List a room for an owner
          </Link>
        }
      >
        {data.communities.length ? (
          <div className="flex flex-wrap gap-gutter-xs" data-my-communities>
            {data.communities.map((row) => (
              <span key={row.id} className="px-gutter-sm py-1 rounded-full bg-light-surface-container-low font-label text-label-md text-light-on-surface">
                {row.name} <span className="text-light-on-surface-variant">· {row.district}</span>
              </span>
            ))}
          </div>
        ) : (
          !data.unrestricted && <p className="font-body text-body-sm text-light-on-surface-variant">No communities yet. Ask the super admin to assign yours.</p>
        )}
        <ol className="list-decimal pl-gutter-lg font-body text-body-sm text-light-on-surface-variant">
          <li>At the compound, ask the owner if MonKpa may list the room and show their number to people who sign in.</li>
          <li>Fill in the listing and take at least 3 photos (inside, outside, bathroom or toilet).</li>
          <li>At the last step choose “For an owner”, enter their number and name, and confirm their agreement.</li>
          <li>The owner gets an SMS link to confirm. The listing goes live only after they confirm and MonKpa approves it.</li>
        </ol>
      </Section>

      <Section title="Listed for owners" label="Listed for owners" hint="Each owner must confirm by the SMS link. You can send it again once an hour.">
        {data.forOwners.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">None yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-light-outline-variant">
            {data.forOwners.map((row) => (
              <li key={row.id} data-for-owner={row.id} className="py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-md text-light-on-surface truncate">{row.title}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {row.owner.name ?? 'Owner'} · <span className="font-mono">{row.owner.phone}</span> · {row.place} · {row.status}
                  </span>
                </div>
                <span className="flex items-center gap-gutter-xs">
                  {confirmationChip(row.confirmation)}
                  {(row.confirmation === 'waiting' || row.confirmation === 'expired') && (
                    <button type="button" disabled={!row.canResend} onClick={() => void resend(row.id)} title={row.canResend ? undefined : 'Once an hour, 5 times in all'} className="min-h-[32px] px-gutter-sm rounded border border-light-outline font-label text-label-sm text-light-on-surface disabled:opacity-50">
                      Send link again
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <VisitForm data={data} onSaved={load} />
    </div>
  );
}

function VisitForm({ data, onSaved }: { data: AgentOverview; onSaved: () => void }) {
  const [listingId, setListingId] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [photosMatch, setPhotosMatch] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ distanceM: number; withinCertified: boolean } | null>(null);

  const locate = () => {
    if (!navigator.geolocation) return setError('This phone cannot share its position. Type it in instead.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLat(position.coords.latitude.toFixed(6));
        setLng(position.coords.longitude.toFixed(6));
        setAccuracy(Math.round(position.coords.accuracy));
        setLocating(false);
      },
      () => {
        setError('The position could not be read. Turn on location and try again, or type it in.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const saved = await recordVisit({ listingId, lat: Number(lat), lng: Number(lng), ...(accuracy !== null ? { accuracyM: accuracy } : {}), photosMatch, ...(note.trim() ? { note: note.trim() } : {}) });
      setResult(saved);
      setNote('');
      onSaved();
    } catch (e) {
      setError(problem(e, 'The visit was not saved.'));
    } finally {
      setBusy(false);
    }
  };
  const ready = listingId && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && lat !== '' && lng !== '';
  return (
    <Section title="Record a site visit" label="Record a site visit" hint="Stand at the room's door. The super admin uses your visit for the MonKpa Certified badge (within 50 m of the pin).">
      <form onSubmit={submit} className="flex flex-col gap-gutter-sm">
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">Listing</span>
          <select required value={listingId} onChange={(e) => setListingId(e.target.value)} className={field} name="visitListing">
            <option value="">{data.toVisit.length ? 'Choose a listing in your communities' : 'No listings to visit in your communities'}</option>
            {data.toVisit.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title} — {row.community} ({row.status})
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-gutter-xs">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">Latitude</span>
            <input aria-label="Visit latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} className={`${field} w-36 font-mono`} />
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">Longitude</span>
            <input aria-label="Visit longitude" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} className={`${field} w-36 font-mono`} />
          </label>
          <button type="button" onClick={locate} disabled={locating} className="min-h-[40px] px-gutter-sm rounded border border-light-outline-variant font-label text-label-md text-light-primary inline-flex items-center gap-gutter-xs">
            <Icon name="my_location" className="text-[16px]" /> {locating ? 'Finding you…' : 'Use my position'}
          </button>
          {accuracy !== null && <span className="font-body text-body-sm text-light-on-surface-variant">±{accuracy} m</span>}
        </div>
        <label className="flex items-center gap-gutter-xs font-body text-body-md text-light-on-surface">
          <input type="checkbox" checked={photosMatch} onChange={(e) => setPhotosMatch(e.target.checked)} name="photosMatch" />
          The room matches the listing photos
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">Note (optional)</span>
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-gutter-xs`} name="visitNote" />
        </label>
        {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
        {result && (
          <p role="status" data-visit-result className={`p-gutter-sm rounded font-body text-body-sm ${result.withinCertified ? 'bg-success-container text-on-success-container' : 'bg-warning-container text-on-warning-container'}`}>
            Visit saved: {result.distanceM} m from the listing pin. {result.withinCertified ? 'Close enough for MonKpa Certified.' : 'Too far for MonKpa Certified (50 m). Check you are at the right place.'}
          </p>
        )}
        <button type="submit" disabled={busy || !ready} className="self-start min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-50">
          {busy ? 'Saving…' : 'Save visit'}
        </button>
      </form>
      {data.visits.length > 0 && (
        <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-light-outline-variant">
          <h3 className="font-title text-title-md text-light-on-surface">Your recent visits</h3>
          {data.visits.map((visit) => (
            <span key={visit.id} className="font-body text-body-sm text-light-on-surface">
              {visit.title} · {visit.distanceM} m {visit.distanceM <= 50 ? '✓' : ''} · {visit.photosMatch ? 'photos match' : 'photos did not match'} · <span className="text-light-on-surface-variant">{whenLabel(visit.visitedAt)}</span>
            </span>
          ))}
        </div>
      )}
    </Section>
  );
}

// ---------- Admin: field agents ----------

export function AgentsSection() {
  const toast = useToast();
  const [items, setItems] = useState<AgentRow[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(() => {
    getAgents()
      .then((result) => setItems(result.items))
      .catch((e) => setError(problem(e, 'The agents could not load.')));
  }, []);
  useEffect(load, [load]);
  const remove = async (agent: AgentRow, communityId: string) => {
    try {
      await unassignCommunity(agent.id, communityId);
      load();
    } catch (e) {
      toast(problem(e, 'Not removed.'));
    }
  };
  return (
    <Section title="Field agents" label="Field agents" hint="Give someone the field agent role from Users & Appeals, then assign their communities here.">
      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      {items === null && <p className="font-body text-body-sm text-light-on-surface-variant">Loading…</p>}
      {items?.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No field agents yet.</p>}
      {items?.map((agent) => (
        <article key={agent.id} data-agent={agent.id} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <span className="font-title text-title-md text-light-on-surface">{agent.name ?? '—'}</span>
              <span className="font-mono text-mono-md text-light-on-surface-variant">{agent.phone}</span>
            </div>
            <div className="flex flex-wrap gap-gutter-md font-body text-body-sm text-light-on-surface" data-agent-stats>
              <span>
                <strong className="tabular-nums">{agent.stats.forOwners}</strong> listed for owners
              </span>
              <span>
                <strong className="tabular-nums">{agent.stats.confirmed}</strong> confirmed
              </span>
              <span>
                <strong className="tabular-nums">{agent.stats.waiting}</strong> waiting
              </span>
              <span>
                <strong className="tabular-nums">{agent.stats.live}</strong> live
              </span>
              <span>
                <strong className="tabular-nums">{agent.stats.visits}</strong> visits
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-xs">
            {agent.communities.map((community) => (
              <span key={community.id} data-community={community.name} className="inline-flex items-center gap-gutter-xs pl-gutter-sm pr-1 py-0.5 rounded-full bg-light-surface-container-low font-label text-label-md text-light-on-surface">
                {community.name}
                <button type="button" aria-label={`Remove ${community.name}`} onClick={() => void remove(agent, community.id)} className="w-6 h-6 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-high">
                  <Icon name="close" className="text-[14px]" />
                </button>
              </span>
            ))}
            <CommunityAdder agentId={agent.id} onAdded={load} />
          </div>
          <button type="button" onClick={() => setOpenId(openId === agent.id ? null : agent.id)} className="self-start font-label text-label-md text-light-primary">
            {openId === agent.id ? 'Hide listings' : 'Listings made for owners'}
          </button>
          {openId === agent.id && <AgentListings agentId={agent.id} />}
        </article>
      ))}
    </Section>
  );
}

function CommunityAdder({ agentId, onAdded }: { agentId: string; onAdded: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CommunityHit[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    const timer = window.setTimeout(() => {
      searchCommunities(q.trim())
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q]);
  const add = async (hit: CommunityHit) => {
    try {
      await assignCommunity(agentId, hit.id);
      setQ('');
      setHits([]);
      onAdded();
    } catch (e) {
      toast(problem(e, 'Not added.'));
    }
  };
  return (
    <div className="relative">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a community…" aria-label="Add a community" className={`${field} w-56 min-h-[32px]`} />
      {hits.length > 0 && (
        <ul role="listbox" className="absolute z-20 mt-1 w-72 max-h-64 overflow-y-auto bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-card">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button type="button" role="option" aria-selected="false" onClick={() => void add(hit)} className="w-full text-left px-gutter-sm py-gutter-xs hover:bg-light-surface-container-low font-body text-body-sm text-light-on-surface">
                {hit.name} <span className="text-light-on-surface-variant">· {hit.district.name}, {hit.county.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AgentListings({ agentId }: { agentId: string }) {
  const [items, setItems] = useState<AgentListing[] | null>(null);
  useEffect(() => {
    getAgentListings(agentId)
      .then((result) => setItems(result.items))
      .catch(() => setItems([]));
  }, [agentId]);
  if (!items) return <p className="font-body text-body-sm text-light-on-surface-variant">Loading…</p>;
  if (!items.length) return <p className="font-body text-body-sm text-light-on-surface-variant">None yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-light-outline-variant border border-light-outline-variant rounded" data-agent-listings>
      {items.map((row) => (
        <li key={row.id} className="p-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-col min-w-0">
            <a href={`/listing/${row.id}`} target="_blank" rel="noopener noreferrer" className="font-body text-body-md text-light-on-surface truncate hover:underline">
              {row.title}
            </a>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Owner {row.owner.name ?? '—'} · <span className="font-mono">{row.owner.phone}</span> · {row.method}, {shortDate(row.consentAt)} · {row.status}
            </span>
          </div>
          {confirmationChip(row.confirmation)}
        </li>
      ))}
    </ul>
  );
}
