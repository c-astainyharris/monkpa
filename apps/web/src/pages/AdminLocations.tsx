import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ApiError,
  createCommunity,
  createDistrict,
  deleteCommunity,
  getAdminCategories,
  getAdminCommunities,
  getAdminCounties,
  getAdminDistricts,
  mergeCommunity,
  searchCommunities,
  updateCategory,
  updateCommunity,
  updateCounty,
  updateDistrict,
  type AdminCategory,
  type AdminCommunity,
  type AdminCounty,
  type AdminDistrict,
  type CommunityHit,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { useToast } from '../ui/state';

/**
 * Admin console: "Locations and categories: add communities and aliases, enable categories."
 * Reading is open to the super admin and admins; changes are the super admin's (the API checks).
 */

const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md';
const field = 'min-h-[36px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface';
const smallButton = 'min-h-[32px] px-gutter-sm rounded font-label text-label-md disabled:opacity-50';
const problem = (error: unknown, fallback: string) => (error instanceof ApiError ? (error.fields[0]?.message && error.fields[0].message !== error.message ? `${error.message} ${error.fields[0].message}` : error.message) : fallback);
const splitAliases = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const chip = (text: ReactNode, className = 'bg-light-surface-container-high text-light-on-surface-variant') => <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm whitespace-nowrap ${className}`}>{text}</span>;
const GROUP: Record<string, string> = { room: 'Empty room', rooms: 'Empty room', housing: 'Housing', hospitality: 'Hospitality', food: 'Food', land: 'Land', education: 'Education', leisure: 'Leisure', other: 'Other' };

function useSuperAdmin() {
  const { user } = useAuth();
  return Boolean(user?.roles.includes('super_admin'));
}

// ---------- Categories ----------

export function CategoriesSection() {
  const toast = useToast();
  const canEdit = useSuperAdmin();
  const [items, setItems] = useState<AdminCategory[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ label: '', sortOrder: 0, confirmDays: 0, hideDays: 0, expireDays: 0 });
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    getAdminCategories()
      .then((result) => setItems(result.items))
      .catch((e) => setError(problem(e, 'The categories could not load.')));
  }, []);
  useEffect(load, [load]);

  const save = async (key: string, body: Parameters<typeof updateCategory>[1], done: string) => {
    setBusy(key);
    setError('');
    try {
      const result = await updateCategory(key, body);
      toast(result.notice ? `${done}. ${result.notice}` : done);
      setEditing(null);
      load();
    } catch (e) {
      setError(problem(e, 'The change was not saved.'));
    } finally {
      setBusy('');
    }
  };
  const toggle = (row: AdminCategory) => {
    if (row.enabled && row.listings.live && !window.confirm(`Switch off ${row.label}? Its ${row.listings.live} live listing${row.listings.live === 1 ? '' : 's'} stay up until they expire, but nobody can post a new one.`)) return;
    void save(row.key, { enabled: !row.enabled }, `${row.label} switched ${row.enabled ? 'off' : 'on'}`);
  };

  return (
    <section className={`${card} flex flex-col`} aria-label="Categories">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-col">
        <h2 className="font-title text-title-lg text-light-on-surface">Categories</h2>
        <span className="font-body text-body-sm text-light-on-surface-variant">
          Switched-off categories cannot be chosen for new listings. A category needs its form fields before it can be switched on. Days: confirmation due, hidden from search, expired.
        </span>
      </div>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              {['Category', 'Group', 'Listings (live / all)', 'Days: confirm · hide · expire', 'Order', 'Status', ''].map((heading, index) => (
                <th key={index} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {items === null && (
              <tr>
                <td colSpan={7} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</td>
              </tr>
            )}
            {items?.map((row) => {
              const isEditing = editing === row.key;
              const number = (key: 'confirmDays' | 'hideDays' | 'expireDays' | 'sortOrder', label: string) => (
                <input type="number" min={key === 'sortOrder' ? 0 : 1} aria-label={`${label} for ${row.label}`} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: Number(e.target.value) })} className={`${field} w-16 tabular-nums`} />
              );
              return (
                <tr key={row.key} data-category={row.key} className="align-middle">
                  <td className="p-gutter-sm">
                    {isEditing ? (
                      <input aria-label="Category name" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} className={`${field} w-48`} />
                    ) : (
                      <div className="flex flex-col">
                        <span className="font-title text-title-md text-light-on-surface">{row.label}</span>
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          {row.fields} form field{row.fields === 1 ? '' : 's'}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="p-gutter-sm font-body text-body-sm text-light-on-surface">{GROUP[row.group] ?? row.group}</td>
                  <td className="p-gutter-sm font-body text-body-sm tabular-nums text-light-on-surface">
                    {row.listings.live} / {row.listings.total}
                  </td>
                  <td className="p-gutter-sm font-body text-body-sm tabular-nums text-light-on-surface whitespace-nowrap">
                    {isEditing ? (
                      <span className="flex items-center gap-gutter-xs">
                        {number('confirmDays', 'Confirm days')} {number('hideDays', 'Hide days')} {number('expireDays', 'Expire days')}
                      </span>
                    ) : (
                      `${row.confirmDays} · ${row.hideDays} · ${row.expireDays}`
                    )}
                  </td>
                  <td className="p-gutter-sm font-body text-body-sm tabular-nums">{isEditing ? number('sortOrder', 'Order') : row.sortOrder}</td>
                  <td className="p-gutter-sm">
                    {row.enabled ? chip('On', 'bg-success-container text-on-success-container') : chip(row.ready ? 'Off' : 'Off · no form yet')}
                  </td>
                  <td className="p-gutter-sm">
                    {canEdit && (
                      <span className="flex flex-wrap gap-gutter-xs justify-end">
                        {isEditing ? (
                          <>
                            <button type="button" disabled={busy === row.key} onClick={() => void save(row.key, draft, `${draft.label} saved`)} className={`${smallButton} bg-light-primary text-light-on-primary`}>
                              Save
                            </button>
                            <button type="button" onClick={() => setEditing(null)} className={`${smallButton} border border-light-outline text-light-on-surface`}>
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(row.key);
                                setDraft({ label: row.label, sortOrder: row.sortOrder, confirmDays: row.confirmDays, hideDays: row.hideDays, expireDays: row.expireDays });
                              }}
                              className={`${smallButton} border border-light-outline text-light-on-surface`}
                            >
                              Edit
                            </button>
                            {!row.alwaysOn && (
                              <button
                                type="button"
                                data-toggle={row.key}
                                disabled={busy === row.key || (!row.enabled && !row.ready)}
                                title={!row.enabled && !row.ready ? 'Its form fields need to be added in the code first' : undefined}
                                onClick={() => toggle(row)}
                                className={`${smallButton} ${row.enabled ? 'border border-light-error text-light-error' : 'bg-light-primary text-light-on-primary'}`}
                              >
                                {row.enabled ? 'Switch off' : 'Switch on'}
                              </button>
                            )}
                          </>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------- Locations ----------

export function LocationsSection() {
  const toast = useToast();
  const canEdit = useSuperAdmin();
  const [counties, setCounties] = useState<AdminCounty[]>([]);
  const [countyId, setCountyId] = useState('');
  const [districts, setDistricts] = useState<AdminDistrict[] | null>(null);
  const [districtId, setDistrictId] = useState('');
  const [communities, setCommunities] = useState<AdminCommunity[] | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');

  const loadCounties = useCallback(() => {
    getAdminCounties()
      .then((result) => {
        setCounties(result.items);
        setCountyId((current) => current || result.items.find((county) => county.name === 'Montserrado')?.id || result.items[0]?.id || '');
      })
      .catch((e) => setError(problem(e, 'The counties could not load.')));
  }, []);
  const loadDistricts = useCallback(() => {
    if (!countyId) return;
    setDistricts(null);
    getAdminDistricts(countyId)
      .then((result) => {
        setDistricts(result.items);
        setDistrictId((current) => (result.items.some((district) => district.id === current) ? current : result.items[0]?.id ?? ''));
      })
      .catch((e) => setError(problem(e, 'The districts could not load.')));
  }, [countyId]);
  const loadCommunities = useCallback(() => {
    if (!districtId) return setCommunities([]);
    setCommunities(null);
    getAdminCommunities(districtId)
      .then((result) => setCommunities(result.items))
      .catch((e) => setError(problem(e, 'The communities could not load.')));
  }, [districtId]);
  useEffect(loadCounties, [loadCounties]);
  useEffect(loadDistricts, [loadDistricts]);
  useEffect(loadCommunities, [loadCommunities]);

  const run = async (task: () => Promise<unknown>, done: string, after: () => void) => {
    setError('');
    try {
      await task();
      toast(done);
      after();
      return true;
    } catch (e) {
      setError(problem(e, 'The change was not saved.'));
      return false;
    }
  };
  const refreshAll = () => {
    loadCounties();
    loadDistricts();
    loadCommunities();
  };
  const county = counties.find((row) => row.id === countyId);
  const district = districts?.find((row) => row.id === districtId);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (communities ?? []).filter((row) => !q || row.name.toLowerCase().includes(q) || row.aliases.some((alias) => alias.toLowerCase().includes(q)));
  }, [communities, filter]);

  return (
    <section className={`${card} flex flex-col`} aria-label="Locations">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-end justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Locations</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">Other spellings help search: “Redlight” finds Red Light. Merge duplicates instead of deleting them.</span>
        </div>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface">County</span>
          <select value={countyId} onChange={(e) => setCountyId(e.target.value)} className={field} name="county">
            {counties.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} ({row.liveListings} live)
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      {county && (
        <div className="px-gutter-md pt-gutter-sm">
          <AliasLine label={`${county.name} County`} aliases={county.aliases} canEdit={canEdit} onSave={(aliases) => run(() => updateCounty(county.id, { aliases }), 'County spellings saved', loadCounties)} />
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-gutter-md p-gutter-md">
        <div className="flex flex-col gap-gutter-xs" aria-label="Districts">
          <h3 className="font-title text-title-md text-light-on-surface">Districts</h3>
          {districts === null && <span className="font-body text-body-sm text-light-on-surface-variant">Loading…</span>}
          <ul className="flex flex-col gap-gutter-xs">
            {districts?.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  data-district={row.name}
                  onClick={() => setDistrictId(row.id)}
                  className={`w-full text-left p-gutter-sm rounded border ${row.id === districtId ? 'border-light-primary bg-light-surface-container-low' : 'border-light-outline-variant'} flex flex-col`}
                >
                  <span className="font-label text-label-md text-light-on-surface">{row.name}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {row.communities} communities · {row.liveListings} live
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {canEdit && countyId && <AddForm label="Add a district" onAdd={(name, aliases) => run(() => createDistrict({ countyId, name, aliases }), `${name} added`, refreshAll)} />}
        </div>

        <div className="flex flex-col gap-gutter-sm min-w-0" aria-label="Communities">
          {district && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <h3 className="font-title text-title-md text-light-on-surface">Communities in {district.name}</h3>
                <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name or spelling" aria-label="Filter communities" className={`${field} w-60`} />
              </div>
              <AliasLine
                label={`${district.name} District`}
                name={district.name}
                aliases={district.aliases}
                canEdit={canEdit}
                onSave={(aliases, name) => run(() => updateDistrict(district.id, { aliases, ...(name && name !== district.name ? { name } : {}) }), 'District saved', loadDistricts)}
              />
              {canEdit && <AddForm label="Add a community" onAdd={(name, aliases) => run(() => createCommunity({ districtId: district.id, name, aliases }), `${name} added`, refreshAll)} />}
            </>
          )}
          {communities === null && <span className="font-body text-body-sm text-light-on-surface-variant">Loading…</span>}
          {communities && communities.length === 0 && <span className="font-body text-body-sm text-light-on-surface-variant">No communities in this district yet.</span>}
          <ul className="flex flex-col divide-y divide-light-outline-variant border border-light-outline-variant rounded max-h-[640px] overflow-y-auto">
            {shown.map((row) => (
              <CommunityRow key={row.id} row={row} countyId={countyId} canEdit={canEdit} run={run} onChanged={refreshAll} />
            ))}
          </ul>
          {communities && filter && shown.length === 0 && <span className="font-body text-body-sm text-light-on-surface-variant">No community matches “{filter}”.</span>}
        </div>
      </div>
    </section>
  );
}

type Run = (task: () => Promise<unknown>, done: string, after: () => void) => Promise<boolean>;

function CommunityRow({ row, countyId, canEdit, run, onChanged }: { row: AdminCommunity; countyId: string; canEdit: boolean; run: Run; onChanged: () => void }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'merge'>('view');
  const [name, setName] = useState(row.name);
  const [aliases, setAliases] = useState(row.aliases.join(', '));
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CommunityHit[]>([]);
  useEffect(() => {
    if (mode !== 'merge' || q.trim().length < 2) return setHits([]);
    const timer = window.setTimeout(() => {
      searchCommunities(q.trim(), countyId)
        .then((items) => setHits(items.filter((item) => item.id !== row.id)))
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, mode, countyId, row.id]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await run(() => updateCommunity(row.id, { ...(name.trim() !== row.name ? { name: name.trim() } : {}), aliases: splitAliases(aliases) }), `${name.trim()} saved`, onChanged);
    if (ok) setMode('view');
  };
  const merge = async (hit: CommunityHit) => {
    if (!window.confirm(`Merge ${row.name} into ${hit.name}? Its ${row.listings} listing${row.listings === 1 ? '' : 's'} move there and “${row.name}” becomes one of ${hit.name}'s spellings.`)) return;
    await run(() => mergeCommunity(row.id, hit.id), `${row.name} merged into ${hit.name}`, onChanged);
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${row.name}? Nobody uses it.`)) return;
    await run(() => deleteCommunity(row.id), `${row.name} deleted`, onChanged);
  };
  const unused = row.listings === 0 && row.agents === 0;

  return (
    <li data-community-row={row.name} className="p-gutter-sm flex flex-col gap-gutter-xs">
      {mode === 'edit' ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-gutter-xs">
          <label className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-on-surface-variant">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Community name" className={`${field} w-48`} />
          </label>
          <label className="flex flex-col gap-0.5 flex-1 min-w-[200px]">
            <span className="font-label text-label-sm text-light-on-surface-variant">Other spellings, separated by commas</span>
            <input value={aliases} onChange={(e) => setAliases(e.target.value)} aria-label="Other spellings" className={field} />
          </label>
          <button type="submit" className={`${smallButton} bg-light-primary text-light-on-primary`}>
            Save
          </button>
          <button type="button" onClick={() => setMode('view')} className={`${smallButton} border border-light-outline text-light-on-surface`}>
            Cancel
          </button>
          {/* Only a community nobody uses can be deleted; others are merged. */}
          {unused && (
            <button type="button" onClick={() => void remove()} aria-label={`Delete ${row.name}`} className={`${smallButton} border border-light-error text-light-error ml-auto`}>
              Delete
            </button>
          )}
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-col min-w-0">
            <span className="flex flex-wrap items-center gap-gutter-xs font-body text-body-md text-light-on-surface">
              {row.name}
              {row.waitingReview && chip('Added by a lister', 'bg-warning-container text-on-warning-container')}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {row.aliases.length ? `Also: ${row.aliases.join(', ')} · ` : ''}
              {row.liveListings} live / {row.listings} listings{row.agents ? ` · ${row.agents} agent${row.agents === 1 ? '' : 's'}` : ''}
            </span>
          </div>
          {canEdit && (
            <span className="flex flex-wrap gap-gutter-xs">
              <button type="button" onClick={() => setMode('edit')} className={`${smallButton} border border-light-outline text-light-on-surface`}>
                Edit
              </button>
              <button type="button" onClick={() => setMode(mode === 'merge' ? 'view' : 'merge')} className={`${smallButton} border border-light-outline text-light-on-surface`}>
                Merge…
              </button>
            </span>
          )}
        </div>
      )}
      {mode === 'merge' && (
        <div className="relative flex flex-col gap-gutter-xs pl-gutter-sm border-l-2 border-light-primary">
          <span className="font-body text-body-sm text-light-on-surface-variant">Merge {row.name} into another community in this county:</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type the community to keep" aria-label="Merge into" className={`${field} w-72`} />
          {hits.length > 0 && (
            <ul role="listbox" className="w-80 max-h-56 overflow-y-auto bg-light-surface-container-lowest border border-light-outline-variant rounded shadow-card">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button type="button" role="option" aria-selected="false" onClick={() => void merge(hit)} className="w-full text-left px-gutter-sm py-gutter-xs hover:bg-light-surface-container-low font-body text-body-sm text-light-on-surface">
                    {hit.name} <span className="text-light-on-surface-variant">· {hit.district.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function AliasLine({ label, name, aliases, canEdit, onSave }: { label: string; name?: string; aliases: string[]; canEdit: boolean; onSave: (aliases: string[], name?: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(aliases.join(', '));
  const [newName, setNewName] = useState(name ?? '');
  useEffect(() => {
    setValue(aliases.join(', '));
    setNewName(name ?? '');
  }, [aliases, name]);
  if (!editing) {
    return (
      <p className="flex flex-wrap items-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
        <Icon name="search" className="text-[16px]" />
        {label}: {aliases.length ? `also found as ${aliases.join(', ')}` : 'no other spellings'}
        {canEdit && (
          <button type="button" onClick={() => setEditing(true)} className="font-label text-label-md text-light-primary">
            Edit
          </button>
        )}
      </p>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-gutter-xs"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await onSave(splitAliases(value), name !== undefined ? newName.trim() : undefined)) setEditing(false);
      }}
    >
      {name !== undefined && (
        <label className="flex flex-col gap-0.5">
          <span className="font-label text-label-sm text-light-on-surface-variant">Name</span>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={`${label} name`} className={`${field} w-48`} />
        </label>
      )}
      <label className="flex flex-col gap-0.5 flex-1 min-w-[220px]">
        <span className="font-label text-label-sm text-light-on-surface-variant">{label}: other spellings, separated by commas</span>
        <input value={value} onChange={(e) => setValue(e.target.value)} aria-label={`${label} spellings`} className={field} />
      </label>
      <button type="submit" className={`${smallButton} bg-light-primary text-light-on-primary`}>
        Save
      </button>
      <button type="button" onClick={() => setEditing(false)} className={`${smallButton} border border-light-outline text-light-on-surface`}>
        Cancel
      </button>
    </form>
  );
}

function AddForm({ label, onAdd }: { label: string; onAdd: (name: string, aliases: string[]) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [aliases, setAliases] = useState('');
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="self-start inline-flex items-center gap-gutter-xs font-label text-label-md text-light-primary min-h-[32px]">
        <Icon name="add" className="text-[16px]" /> {label}
      </button>
    );
  }
  return (
    <form
      aria-label={label}
      className="flex flex-wrap items-end gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await onAdd(name.trim(), splitAliases(aliases))) {
          setName('');
          setAliases('');
          setOpen(false);
        }
      }}
    >
      <label className="flex flex-col gap-0.5">
        <span className="font-label text-label-sm text-light-on-surface-variant">Name</span>
        <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} aria-label={`${label}: name`} className={`${field} w-48`} />
      </label>
      <label className="flex flex-col gap-0.5 flex-1 min-w-[180px]">
        <span className="font-label text-label-sm text-light-on-surface-variant">Other spellings (optional)</span>
        <input value={aliases} onChange={(e) => setAliases(e.target.value)} aria-label={`${label}: spellings`} className={field} />
      </label>
      <button type="submit" className={`${smallButton} bg-light-primary text-light-on-primary`}>
        Add
      </button>
      <button type="button" onClick={() => setOpen(false)} className={`${smallButton} border border-light-outline text-light-on-surface`}>
        Cancel
      </button>
    </form>
  );
}
