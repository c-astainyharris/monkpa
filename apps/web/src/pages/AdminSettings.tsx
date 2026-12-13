import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, changeSetting, getAuditLog, getSettings, type AuditEntry, type AuditFilters, type SettingItem } from '../api';
import { Icon } from '../ui/Icon';
import { shortDate } from '../ui/format';
import { useToast } from '../ui/state';

const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col';
const field = 'min-h-[40px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md focus:border-light-primary focus:outline-none';
const GROUP_ORDER = ['Features', 'Launch', 'Footer and social links', 'Pay-to-post', 'Listings and review', 'Badges', 'Contact and limits', 'Sign-in', 'Security'];

/** REQ-ADM-001: System Settings and the audit log (super admin). */
export function SettingsAuditSection() {
  const [tab, setTab] = useState<'settings' | 'audit'>('settings');
  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex gap-gutter-xs" role="tablist">
        {(
          [
            ['settings', 'Settings & switches'],
            ['audit', 'Audit log'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`min-h-[40px] px-gutter-md rounded font-label text-label-md ${tab === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'settings' ? <SettingsList /> : <AuditLog />}
    </div>
  );
}

function SettingsList() {
  const [items, setItems] = useState<SettingItem[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    getSettings()
      .then((result) => setItems(result.items))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Settings could not load.'));
  }, []);
  useEffect(load, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, SettingItem[]>();
    for (const item of items ?? []) map.set(item.group, [...(map.get(item.group) ?? []), item]);
    return GROUP_ORDER.filter((name) => map.has(name)).map((name) => [name, map.get(name)!] as const);
  }, [items]);

  return (
    <div className="flex flex-col gap-gutter-md">
      <p className="font-body text-body-sm text-light-on-surface-variant">
        Changes take effect at once. Each one needs a reason and a fresh code from your authenticator app, and is written to the audit log with the old and new value.
      </p>
      {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      {items === null && !error && <span className="skeleton h-40 rounded-md" aria-hidden="true" />}
      {groups.map(([group, rows]) => (
        <section key={group} className={card} aria-label={group}>
          <h2 className="px-gutter-md py-gutter-sm border-b border-light-outline-variant bg-light-surface-container-low font-title text-title-md text-light-on-surface">{group}</h2>
          <ul className="divide-y divide-light-outline-variant">
            {rows.map((item) => (
              <SettingRow key={item.key} item={item} onSaved={load} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const show = (item: SettingItem, value: SettingItem['value']) =>
  item.type === 'boolean' ? (value ? 'On' : 'Off') : value === '' ? 'Empty' : String(value);

function SettingRow({ item, onSaved }: { item: SettingItem; onSaved: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<SettingItem['value'] | null>(null);
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = draft !== null;

  const cancel = () => {
    setDraft(null);
    setReason('');
    setCode('');
    setError('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (draft === null) return;
    const value = item.type === 'number' ? Number(draft) : draft;
    if (item.type === 'number' && !Number.isInteger(value)) return setError('Enter a whole number.');
    if (reason.trim().length < 5) return setError('Say why in a few words.');
    if (code.length !== 6) return setError('Enter the current 6-digit code from your authenticator app.');
    setBusy(true);
    setError('');
    try {
      await changeSetting(item.key, { value, reason: reason.trim(), version: item.version, code });
      toast(`${item.label}: ${show(item, value)}.`);
      cancel();
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The change could not be saved.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const changed = item.value !== item.defaultValue;
  return (
    <li className="px-gutter-md py-gutter-sm flex flex-col gap-gutter-xs" data-setting={item.key}>
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col min-w-0 flex-1">
          <span className="font-body text-body-md text-light-on-surface">{item.label}</span>
          <span className="font-mono text-[12px] text-light-on-surface-variant">{item.key}</span>
          {item.help && <span className="font-body text-body-sm text-light-on-surface-variant">{item.help}</span>}
          {item.updatedBy && (
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Changed by {item.updatedBy}, {shortDate(item.updatedAt)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-gutter-sm">
          <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm break-all ${item.type === 'boolean' ? (item.value ? 'bg-success-container text-on-success-container' : 'bg-light-surface-container-high text-light-on-surface-variant') : 'bg-light-surface-container-low text-light-on-surface'}`}>
            {show(item, item.value)}
          </span>
          {changed && <span className="font-body text-body-sm text-light-on-surface-variant">default {show(item, item.defaultValue)}</span>}
          {item.locked ? (
            <span className="inline-flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant" title={item.locked}>
              <Icon name="lock" className="text-[16px]" /> Locked
            </span>
          ) : (
            !editing && (
              <button
                type="button"
                onClick={() => setDraft(item.type === 'boolean' ? !item.value : item.value)}
                className="press min-h-[36px] px-gutter-sm rounded border border-light-outline-variant font-label text-label-md text-light-primary hover:border-light-primary"
              >
                {item.type === 'boolean' ? (item.value ? 'Turn off' : 'Turn on') : 'Change'}
              </button>
            )
          )}
        </div>
      </div>
      {item.locked && <span className="font-body text-body-sm text-light-on-surface-variant">{item.locked}</span>}
      {editing && (
        <form onSubmit={save} className="animate-fade-up flex flex-col gap-gutter-sm p-gutter-sm rounded bg-light-surface-container-low" noValidate>
          {item.type === 'boolean' ? (
            <span className="font-body text-body-md text-light-on-surface">
              Turn <strong>{draft ? 'on' : 'off'}</strong>: {item.label}
            </span>
          ) : (
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                New value{item.min !== null ? ` (${item.min}–${item.max})` : item.type === 'date' ? ' (YYYY-MM-DD, or empty)' : item.format ? ' (leave empty to hide it)' : ''}
              </span>
              <input
                aria-label={`New value for ${item.label}`}
                type={item.type === 'number' ? 'number' : item.type === 'date' ? 'date' : item.format === 'url' ? 'url' : item.format === 'email' ? 'email' : item.format === 'phone' ? 'tel' : 'text'}
                placeholder={item.format === 'url' ? 'https://' : item.format === 'email' ? 'hello@example.com' : item.format === 'phone' ? '+231 77 000 0000' : undefined}
                value={String(draft)}
                min={item.min ?? undefined}
                max={item.max ?? undefined}
                onChange={(e) => setDraft(e.target.value)}
                className={`${field} ${item.format ? 'w-full max-w-xl' : 'w-48'}`}
              />
            </label>
          )}
          <div className="flex flex-wrap gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs flex-1 min-w-[220px]">
              <span className="font-label text-label-md text-light-on-surface-variant">Reason (kept in the audit log)</span>
              <input aria-label="Reason for the change" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={field} />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">Code from your app</span>
              <input aria-label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${field} w-32 font-mono tracking-[0.2em] text-center`} />
            </label>
          </div>
          {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
          <div className="flex justify-end gap-gutter-sm">
            <button type="button" onClick={cancel} className="min-h-[40px] px-gutter-md rounded border border-light-outline-variant font-label text-label-md">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60">
              {busy ? 'Saving…' : 'Save change'}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

const ACTION_TEXT: Record<string, string> = {
  'setting.update': 'Setting changed',
  'exchange_rate.set': 'Exchange rate set',
  'staff.sign_in': 'Staff sign-in',
  'staff.sign_in_recovery_code': 'Staff sign-in (recovery code)',
  'mfa.enabled': 'Two-step sign-in turned on',
  'mfa.moved': 'Two-step sign-in moved to a new phone',
  'mfa.reset_by_operator': 'Two-step sign-in reset on the server',
  'listing.approve': 'Listing approved',
  'listing.reject': 'Listing rejected',
  'verification.approve': 'Badge approved',
  'verification.reject': 'Badge request rejected',
  'verification.revoke': 'Badge removed',
  'verification.proof_viewed': 'Ownership proof viewed',
};

const brief = (value: unknown) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && value !== null && 'value' in value) return String((value as { value: unknown }).value);
  if (typeof value === 'object' && value !== null && 'status' in value) return String((value as { status: unknown }).status);
  return '';
};

function AuditLog() {
  const [filters, setFilters] = useState<AuditFilters>({});
  const [applied, setApplied] = useState<AuditFilters>({});
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRows(null);
    setError('');
    getAuditLog(applied)
      .then((result) => {
        setRows(result.data);
        setCursor(result.nextCursor);
      })
      .catch((e) => {
        setRows([]);
        setError(e instanceof ApiError ? e.message : 'The audit log could not load.');
      });
  }, [applied]);

  const more = async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const result = await getAuditLog(applied, cursor);
      setRows((current) => [...(current ?? []), ...result.data]);
      setCursor(result.nextCursor);
    } catch {
      setError('More entries could not load.');
    } finally {
      setBusy(false);
    }
  };

  const set = (key: keyof AuditFilters) => (e: { target: { value: string } }) => setFilters({ ...filters, [key]: e.target.value });

  return (
    <section className={card} aria-label="Audit log">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setApplied({ ...filters });
        }}
        className="p-gutter-md border-b border-light-outline-variant grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-gutter-sm items-end"
      >
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">Person (phone or name)</span>
          <input aria-label="Person" value={filters.actor ?? ''} onChange={set('actor')} className={field} />
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">Action</span>
          <select aria-label="Action" value={filters.action ?? ''} onChange={set('action')} className={field}>
            <option value="">Any</option>
            <option value="setting.">Settings</option>
            <option value="listing.">Listings</option>
            <option value="verification.">Badges</option>
            <option value="staff.">Staff sign-ins</option>
            <option value="mfa.">Two-step sign-in</option>
            <option value="exchange_rate.">Exchange rate</option>
          </select>
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">Listing, user or setting id</span>
          <input aria-label="Entity id" value={filters.entityId ?? ''} onChange={set('entityId')} className={field} />
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">From</span>
          <input aria-label="From date" type="date" value={filters.from ?? ''} onChange={set('from')} className={field} />
        </label>
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">To</span>
          <input aria-label="To date" type="date" value={filters.to ?? ''} onChange={set('to')} className={field} />
        </label>
        <button type="submit" className="press min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md">
          Filter
        </button>
      </form>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              {['When', 'Who', 'What', 'On', 'Change', 'Reason'].map((heading) => (
                <th key={heading} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {rows === null && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</td>
              </tr>
            )}
            {rows?.length === 0 && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">No entries match.</td>
              </tr>
            )}
            {rows?.map((row) => (
              <Fragment key={row.id}>
                <tr className="align-top cursor-pointer hover:bg-light-surface-container-low" onClick={() => setOpen(open === row.id ? null : row.id)} data-audit={row.action}>
                  <td className="p-gutter-sm font-body text-body-sm whitespace-nowrap">
                    {shortDate(row.at)} {new Date(row.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="p-gutter-sm font-body text-body-sm">{row.actor ? row.actor.name ?? row.actor.phone : 'System'}</td>
                  <td className="p-gutter-sm font-body text-body-sm">{ACTION_TEXT[row.action] ?? row.action}</td>
                  <td className="p-gutter-sm font-mono text-[12px] break-all">{row.entityType}{row.entityId ? ` ${row.entityId}` : ''}</td>
                  <td className="p-gutter-sm font-body text-body-sm whitespace-nowrap">{brief(row.before) || brief(row.after) ? `${brief(row.before) || '—'} → ${brief(row.after) || '—'}` : ''}</td>
                  <td className="p-gutter-sm font-body text-body-sm">{row.note ?? row.reason ?? ''}</td>
                </tr>
                {open === row.id && (
                  <tr>
                    <td colSpan={6} className="p-gutter-sm bg-light-surface-container-low">
                      <pre className="font-mono text-[12px] whitespace-pre-wrap break-all text-light-on-surface">
                        {JSON.stringify({ before: row.before, after: row.after, reason: row.reason, note: row.note, ip: row.ip, actor: row.actor, requestId: row.requestId }, null, 2)}
                      </pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="p-gutter-sm flex items-center justify-between gap-gutter-sm border-t border-light-outline-variant">
        <span className="font-body text-body-sm text-light-on-surface-variant">Entries cannot be changed or deleted. Click a row for details.</span>
        {cursor && (
          <button type="button" disabled={busy} onClick={() => void more()} className="press min-h-[36px] px-gutter-md rounded border border-light-outline-variant font-label text-label-md text-light-primary disabled:opacity-60">
            {busy ? 'Loading…' : 'Older entries'}
          </button>
        )}
      </div>
    </section>
  );
}
