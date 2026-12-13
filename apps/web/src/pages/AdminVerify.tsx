import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  approveVerification,
  askForProof,
  getAdminVerification,
  getVerificationQueue,
  openProof,
  rejectVerification,
  revokeVerification,
  startVerification,
  type AdminVerification,
  type AdminVerificationSummary,
  type VerificationChecklist,
} from '../api';
import { Icon } from '../ui/Icon';
import { priceLabel, shortDate, whenLabel, windowLabel } from '../ui/format';
import { useToast } from '../ui/state';

type Queue = 'open' | 'approved' | 'closed';
const TABS: Array<[Queue, string]> = [
  ['open', 'Waiting'],
  ['approved', 'Badges live'],
  ['closed', 'Closed'],
];

const STATUS_TEXT: Record<string, [string, string]> = {
  requested: ['Call pending', 'bg-warning-container text-on-warning-container'],
  in_progress: ['Checking', 'bg-light-primary/10 text-light-primary'],
  needs_info: ['Waiting for lister', 'bg-light-surface-container-high text-light-on-surface-variant'],
  approved: ['Approved', 'bg-success-container text-on-success-container'],
  rejected: ['Rejected', 'bg-light-surface-container-high text-light-on-surface-variant'],
  expired: ['Expired', 'bg-light-surface-container-high text-light-on-surface-variant'],
  revoked: ['Revoked', 'bg-light-error-container text-light-on-error-container'],
};

const EVENT_TEXT: Record<string, string> = {
  requested: 'Requested',
  in_progress: 'Call started',
  needs_info: 'Asked for more proof',
  proof_added: 'Proof file added',
  back_to_review: 'Back to review',
  approved: 'Approved',
  rejected: 'Rejected',
  revoked: 'Revoked',
  expired: 'Expired',
  proof_deleted: 'Proof deleted (retention)',
};

function Chip({ status }: { status: string }) {
  const [label, tone] = STATUS_TEXT[status] ?? [status, 'bg-light-surface-container-high'];
  return <span className={`px-gutter-xs py-0.5 rounded-sm font-label text-label-sm whitespace-nowrap ${tone}`}>{label}</span>;
}

/** Distance in metres between two points (haversine), to show the officer before approving. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** REQ-VER-001 verification queue (admin_review_verification_desktop mockup), super admin only. */
export function VerificationSection() {
  const toast = useToast();
  const [queue, setQueue] = useState<Queue>('open');
  const [items, setItems] = useState<AdminVerificationSummary[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setItems(null);
    setError('');
    getVerificationQueue(queue)
      .then((result) => setItems(result.items))
      .catch((e) => {
        setItems([]);
        setError(e instanceof ApiError ? e.message : 'The verification queue could not load.');
      });
  }, [queue]);
  useEffect(refresh, [refresh]);

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg text-light-on-surface">Verification &amp; Certification Queue</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">Earliest call first. Proof opens through a 5-minute link, and every view is logged.</span>
        </div>
        <div className="flex flex-wrap gap-gutter-xs" role="tablist">
          {TABS.map(([name, label]) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={queue === name}
              onClick={() => setQueue(name)}
              className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${queue === name ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="m-gutter-md p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low border-b border-light-outline-variant">
            <tr>
              {['Listing', 'Lister', 'Evidence', queue === 'approved' ? 'Badge ends' : 'Call window', 'Status', ''].map((heading) => (
                <th key={heading} className="p-gutter-sm font-label text-label-md text-light-on-surface-variant">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {items === null && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Loading…</td>
              </tr>
            )}
            {items?.length === 0 && (
              <tr>
                <td colSpan={6} className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">Nothing here.</td>
              </tr>
            )}
            {items?.map((item) => (
              <tr key={item.id} className="align-top">
                <td className="p-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-[220px]">
                    <span className="w-12 h-12 rounded overflow-hidden bg-light-surface-container-high shrink-0">{item.listing.coverUrl && <img src={item.listing.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-title-md text-light-on-surface truncate">{item.listing.title}</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant truncate">{item.listing.place}</span>
                    </div>
                  </div>
                </td>
                <td className="p-gutter-sm">
                  <div className="flex flex-col">
                    <span className="font-body text-body-md text-light-on-surface">{item.lister.name ?? '—'}</span>
                    <span className="font-mono text-mono-md text-light-on-surface-variant">{item.lister.phone}</span>
                  </div>
                </td>
                <td className="p-gutter-sm font-body text-body-sm text-light-on-surface">
                  {item.listing.hasVideo ? 'Video' : 'No video'} · {item.listing.photos} photos
                  <br />
                  {item.proofLabel ?? '—'} ({item.files} file{item.files === 1 ? '' : 's'})
                </td>
                <td className="p-gutter-sm font-body text-body-sm text-light-on-surface whitespace-nowrap">
                  {queue === 'approved' ? shortDate(item.expiresAt) : queue === 'closed' ? shortDate(item.decidedAt ?? item.createdAt) : item.callSlotAt ? windowLabel(item.callSlotAt) : '—'}
                </td>
                <td className="p-gutter-sm">
                  <div className="flex flex-col gap-gutter-xs items-start">
                    <Chip status={item.status} />
                    {item.status === 'approved' && <span className="font-label text-label-sm text-light-on-surface-variant">{item.level === 'certified' ? 'Certified' : 'Verified'}</span>}
                  </div>
                </td>
                <td className="p-gutter-sm">
                  <button type="button" onClick={() => setOpenId(item.id)} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {openId && (
        <VerificationPanel
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={(message, close) => {
            toast(message);
            if (close) setOpenId(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

type Mode = null | 'needs_info' | 'reject' | 'revoke' | 'verified' | 'certified';

function VerificationPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: (message: string, close: boolean) => void }) {
  const [item, setItem] = useState<AdminVerification | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [checklist, setChecklist] = useState<VerificationChecklist>({ photosMatch: false, videoMatch: false, callCompleted: false, proofAccepted: false });
  const [visit, setVisit] = useState({ lat: '', lng: '' });
  const [viewer, setViewer] = useState<{ url: string; format: string; expiresAt: string } | null>(null);
  const [photo, setPhoto] = useState(0);

  const load = useCallback(() => {
    getAdminVerification(id).then(setItem).catch(() => setError('This request could not load.'));
  }, [id]);
  useEffect(load, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (run: () => Promise<unknown>, message: string, close = false) => {
    setBusy(true);
    setError('');
    try {
      await run();
      setMode(null);
      setNote('');
      setReasonCode('');
      onChanged(message, close);
      if (!close) load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'This could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const view = async (fileId: string) => {
    if (!item) return;
    setError('');
    try {
      const link = await openProof(item.id, fileId);
      if (link.format === 'pdf') {
        window.open(link.url, '_blank', 'noopener,noreferrer');
        setViewer(null);
      } else setViewer(link);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The file could not open.');
    }
  };

  const usePosition = () => {
    if (!navigator.geolocation) return setError('This device cannot share its position. Type it in.');
    navigator.geolocation.getCurrentPosition(
      (position) => setVisit({ lat: position.coords.latitude.toFixed(6), lng: position.coords.longitude.toFixed(6) }),
      () => setError('Your position could not be read. Allow location, or type it in.'),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const photos = item?.listing.media.filter((row) => row.kind === 'photo') ?? [];
  const video = item?.listing.media.find((row) => row.kind === 'video');
  const pin = item && item.listing.lat !== null && item.listing.lng !== null ? { lat: item.listing.lat, lng: item.listing.lng } : null;
  const visitPoint = visit.lat && visit.lng && Number.isFinite(Number(visit.lat)) && Number.isFinite(Number(visit.lng)) ? { lat: Number(visit.lat), lng: Number(visit.lng) } : null;
  const distance = pin && visitPoint ? metres(pin, visitPoint) : null;
  const allChecked = Object.values(checklist).every(Boolean);
  const status = item?.status;

  const confirm = () => {
    if (!item || !mode) return;
    if (mode === 'needs_info') {
      if (note.trim().length < 3) return setError('Tell the lister what to send.');
      return act(() => askForProof(item.id, note.trim()), 'Asked the lister for more proof.', false);
    }
    if (mode === 'reject') {
      if (!reasonCode) return setError('Choose a reason.');
      return act(() => rejectVerification(item.id, reasonCode, note.trim() || undefined), 'Request rejected. The lister was told why.', true);
    }
    if (mode === 'revoke') {
      if (!reasonCode || note.trim().length < 3) return setError('Choose a reason and write a note for the lister.');
      return act(() => revokeVerification(item.id, reasonCode, note.trim()), 'Badge removed. The lister was told why.', true);
    }
    if (mode === 'certified' && !visitPoint) return setError('Add the GPS position from the site visit.');
    return act(
      () => approveVerification(item.id, { level: mode, checklist, ...(mode === 'certified' && visitPoint ? { visit: visitPoint } : {}), ...(note.trim() ? { note: note.trim() } : {}) }),
      mode === 'certified' ? 'Approved: MonKpa Certified for 90 days.' : 'Approved: Verified for 60 days.',
      true,
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-light-scrim/50 flex justify-end" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Verification review" onClick={(e) => e.stopPropagation()} className="w-full max-w-[620px] h-full overflow-y-auto bg-light-surface-container-lowest border-l border-light-outline-variant flex flex-col">
        <div className="sticky top-0 z-10 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <h2 className="font-headline text-headline-md text-light-on-surface truncate">Verification review</h2>
            {status && <Chip status={status} />}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant">
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>
        {!item && <p className="p-gutter-md font-body text-body-sm text-light-on-surface-variant">{error || 'Loading…'}</p>}
        {item && (
          <div className="p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                {item.listing.category} · listing {item.listing.status} · asked {whenLabel(item.createdAt)}
              </span>
              <h3 className="font-title text-title-lg text-light-on-surface">{item.listing.title}</h3>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.listing.place} · {priceLabel(item.listing.priceAmountMinor, item.listing.currency, item.listing.pricePeriod)}
              </span>
              {item.callSlotAt && ['requested', 'in_progress', 'needs_info'].includes(item.status) && (
                <span className="font-body text-body-sm text-light-on-surface flex items-center gap-gutter-xs">
                  <Icon name="event" className="text-[16px] text-light-primary" /> Call window {windowLabel(item.callSlotAt)}
                </span>
              )}
              {item.status === 'approved' && (
                <span className="font-body text-body-sm text-on-success-container">
                  {item.level === 'certified' ? 'MonKpa Certified' : 'Verified'} on {shortDate(item.decidedAt)} · ends {shortDate(item.expiresAt)}
                </span>
              )}
              {item.reason.note && <span className="font-body text-body-sm text-light-on-surface-variant">Last note: {item.reason.label ? `${item.reason.label}. ` : ''}{item.reason.note}</span>}
            </div>

            {photos.length > 0 && (
              <div className="flex flex-col gap-gutter-xs">
                <div className="h-56 rounded overflow-hidden bg-light-surface-container-high">
                  <img src={photos[photo]?.url ?? ''} alt={`Listing photo ${photo + 1}`} className="w-full h-full object-contain" />
                </div>
                <div className="grid grid-cols-5 gap-gutter-xs">
                  {photos.map((row, index) => (
                    <button key={row.id} type="button" onClick={() => setPhoto(index)} className={`h-12 rounded overflow-hidden ${index === photo ? 'border-2 border-light-primary' : 'border border-light-outline-variant'}`}>
                      <img src={row.thumbUrl ?? row.url ?? ''} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {video?.url ? (
              <video src={video.url} controls preload="metadata" className="w-full max-h-64 rounded bg-black" aria-label="Walkthrough video" />
            ) : (
              <p className="font-body text-body-sm text-light-error">No walkthrough video on the listing.</p>
            )}

            <div className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
              <span className="font-title text-title-md text-light-on-surface">Lister</span>
              <span className="font-body text-body-md text-light-on-surface">{item.lister.name ?? '—'}</span>
              <span className="font-mono text-mono-md">
                <a href={`tel:${item.lister.phone}`} className="text-light-primary inline-flex items-center gap-gutter-xs">
                  <Icon name="call" className="text-[16px]" />
                  {item.lister.phone}
                </a>
                {item.lister.whatsapp && item.lister.whatsapp !== item.lister.phone ? ` · WhatsApp ${item.lister.whatsapp}` : ''}
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {item.lister.phoneConfirmed ? 'Phone confirmed' : 'Phone not confirmed'} · member since {shortDate(item.lister.memberSince)} · {item.lister.otherListings} other listing{item.lister.otherListings === 1 ? '' : 's'}
              </span>
            </div>

            <div className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
              <span className="font-title text-title-md text-light-on-surface flex items-center gap-gutter-xs">
                <Icon name="lock" className="text-[18px]" /> Ownership proof: {item.proofLabel ?? '—'}
              </span>
              {item.proof.length === 0 && <span className="font-body text-body-sm text-light-error">No proof uploaded yet.</span>}
              {item.proof.map((file, index) => (
                <div key={file.id} className="flex items-center gap-gutter-sm">
                  <Icon name={file.format === 'pdf' ? 'description' : 'attach_file'} className="text-[18px] text-light-on-surface-variant" />
                  <span className="flex-1 font-body text-body-sm text-light-on-surface truncate">
                    {file.name ?? `File ${index + 1}`} · {file.format.toUpperCase()} · {shortDate(file.addedAt)}
                  </span>
                  {file.deleted ? (
                    <span className="font-body text-body-sm text-light-on-surface-variant">Deleted</span>
                  ) : (
                    <button type="button" onClick={() => void view(file.id)} className="min-h-[32px] px-gutter-sm rounded border border-light-outline-variant font-label text-label-sm text-light-primary inline-flex items-center gap-gutter-xs">
                      {file.format === 'pdf' && <Icon name="open_in_new" className="text-[14px]" />}
                      View
                    </button>
                  )}
                </div>
              ))}
              {viewer && (
                <div className="flex flex-col gap-gutter-xs">
                  <img src={viewer.url} alt="Ownership proof" className="w-full max-h-[420px] object-contain rounded border border-light-outline-variant bg-light-surface-container-low" />
                  <span className="font-body text-body-sm text-light-on-surface-variant">Link ends {new Date(viewer.expiresAt).toLocaleTimeString()}. This view was logged.</span>
                </div>
              )}
            </div>

            {status === 'in_progress' && (
              <fieldset className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
                <legend className="px-gutter-xs font-title text-title-md text-light-on-surface">Call checklist</legend>
                {(
                  [
                    ['photosMatch', 'Photos show this place (asked on the call)'],
                    ['videoMatch', 'Video shows the room and the entrance'],
                    ['callCompleted', 'Call completed with the lister'],
                    ['proofAccepted', 'Ownership proof accepted (name and address match)'],
                  ] as Array<[keyof VerificationChecklist, string]>
                ).map(([key, label]) => (
                  <label key={key} className="min-h-[36px] flex items-center gap-gutter-sm cursor-pointer font-body text-body-md text-light-on-surface">
                    <input type="checkbox" checked={checklist[key]} onChange={(e) => setChecklist({ ...checklist, [key]: e.target.checked })} className="w-5 h-5 accent-light-primary" />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}

            <details className="p-gutter-sm rounded border border-light-outline-variant">
              <summary className="font-title text-title-md text-light-on-surface cursor-pointer">Timeline</summary>
              <ul className="pt-gutter-xs flex flex-col gap-gutter-xs">
                {item.events.map((event, index) => (
                  <li key={`${event.type}-${index}`} className="font-body text-body-sm text-light-on-surface-variant">
                    {shortDate(event.at)} {new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {EVENT_TEXT[event.type] ?? event.type} · {event.by}
                    {event.note ? `: ${event.note}` : ''}
                  </li>
                ))}
              </ul>
              {item.history.length > 0 && (
                <p className="pt-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                  Earlier requests: {item.history.map((row) => `${row.status} (${shortDate(row.decidedAt)})`).join(', ')}
                </p>
              )}
            </details>

            <div className="sticky bottom-0 bg-light-surface-container-lowest border-t border-light-outline-variant pt-gutter-sm pb-gutter-xs flex flex-col gap-gutter-sm">
              {mode && (
                <div className="flex flex-col gap-gutter-sm">
                  {(mode === 'reject' || mode === 'revoke') && (
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface-variant">Reason (recorded in the audit log)</span>
                      <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} className="min-h-[44px] px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md">
                        <option value="">Choose a reason…</option>
                        {(mode === 'reject' ? item.reasons.reject : item.reasons.revoke).map((code) => (
                          <option key={code.code} value={code.code}>
                            {code.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {mode === 'certified' && (
                    <div className="flex flex-col gap-gutter-xs p-gutter-sm rounded bg-light-surface-container-low">
                      <span className="font-label text-label-md text-light-on-surface-variant">Site visit GPS (must be within {item.visitMaxMetres} m of the pin)</span>
                      <div className="flex flex-wrap items-center gap-gutter-xs">
                        <input aria-label="Visit latitude" inputMode="decimal" placeholder="Latitude" value={visit.lat} onChange={(e) => setVisit({ ...visit, lat: e.target.value })} className="w-32 min-h-[40px] px-gutter-sm rounded border border-light-outline font-mono text-mono-md" />
                        <input aria-label="Visit longitude" inputMode="decimal" placeholder="Longitude" value={visit.lng} onChange={(e) => setVisit({ ...visit, lng: e.target.value })} className="w-32 min-h-[40px] px-gutter-sm rounded border border-light-outline font-mono text-mono-md" />
                        <button type="button" onClick={usePosition} className="min-h-[40px] px-gutter-sm rounded border border-light-outline-variant font-label text-label-md text-light-primary inline-flex items-center gap-gutter-xs">
                          <Icon name="my_location" className="text-[16px]" /> Use my position
                        </button>
                      </div>
                      {(item.siteVisits ?? []).length > 0 && (
                        <ul className="flex flex-col gap-gutter-xs" data-site-visits>
                          {item.siteVisits!.map((siteVisit) => (
                            <li key={siteVisit.id} className="flex flex-wrap items-center justify-between gap-gutter-xs font-body text-body-sm text-light-on-surface">
                              <span>
                                {siteVisit.by}, {shortDate(siteVisit.visitedAt)}: {siteVisit.distanceM} m from the pin{siteVisit.accuracyM !== null ? ` (±${siteVisit.accuracyM} m)` : ''}, {siteVisit.photosMatch ? 'photos match' : 'photos did not match'}
                                {siteVisit.note ? ` — “${siteVisit.note}”` : ''}
                              </span>
                              {siteVisit.lat !== null && siteVisit.lng !== null && (
                                <button type="button" onClick={() => setVisit({ lat: String(siteVisit.lat), lng: String(siteVisit.lng) })} className="font-label text-label-md text-light-primary">
                                  Use this visit
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {distance !== null && (
                        <span className={`font-body text-body-sm ${distance <= item.visitMaxMetres ? 'text-on-success-container' : 'text-light-error'}`}>
                          {Math.round(distance)} m from the listing pin {distance <= item.visitMaxMetres ? '✓' : '(too far)'}
                        </span>
                      )}
                    </div>
                  )}
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      {mode === 'needs_info' ? 'What should the lister send? (shown to them)' : mode === 'revoke' ? 'Note for the lister (required)' : 'Note (optional)'}
                    </span>
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className="px-gutter-sm py-gutter-xs rounded bg-light-surface-container-lowest border border-light-outline font-body text-body-md" />
                  </label>
                </div>
              )}
              {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
              <div className="flex flex-wrap items-center justify-end gap-gutter-sm">
                {mode ? (
                  <>
                    <button type="button" onClick={() => { setMode(null); setError(''); }} className="min-h-[40px] px-gutter-md rounded border border-light-outline-variant font-label text-label-md">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void confirm()}
                      className={`min-h-[40px] px-gutter-md rounded font-label text-label-md disabled:opacity-60 ${mode === 'reject' || mode === 'revoke' ? 'bg-light-error text-light-on-error' : 'bg-light-primary text-light-on-primary'}`}
                    >
                      {busy ? 'Saving…' : { needs_info: 'Send request for proof', reject: 'Confirm reject', revoke: 'Remove badge now', verified: 'Confirm Verified', certified: 'Confirm Certified' }[mode]}
                    </button>
                  </>
                ) : (
                  <>
                    {(status === 'requested' || status === 'needs_info' || status === 'in_progress') && (
                      <button type="button" onClick={() => setMode('reject')} className="min-h-[40px] px-gutter-md rounded border border-light-error text-light-error font-label text-label-md">
                        Reject
                      </button>
                    )}
                    {(status === 'requested' || status === 'in_progress') && (
                      <button type="button" onClick={() => setMode('needs_info')} className="min-h-[40px] px-gutter-md rounded border border-light-outline-variant font-label text-label-md text-light-on-surface">
                        Ask for more proof
                      </button>
                    )}
                    {(status === 'requested' || status === 'needs_info') && (
                      <button type="button" disabled={busy} onClick={() => void act(() => startVerification(item.id), 'Call started. Work through the checklist.')} className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center gap-gutter-xs disabled:opacity-60">
                        <Icon name="call" className="text-[16px]" /> Start call
                      </button>
                    )}
                    {status === 'in_progress' && (
                      <>
                        <button type="button" disabled={!allChecked} title={allChecked ? '' : 'Tick every checklist item first'} onClick={() => setMode('certified')} className="min-h-[40px] px-gutter-md rounded border border-light-primary text-light-primary font-label text-label-md disabled:opacity-50">
                          Approve Certified
                        </button>
                        <button type="button" disabled={!allChecked} title={allChecked ? '' : 'Tick every checklist item first'} onClick={() => setMode('verified')} className="min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50">
                          Approve Verified
                        </button>
                      </>
                    )}
                    {status === 'approved' && (
                      <button type="button" onClick={() => setMode('revoke')} className="min-h-[40px] px-gutter-md rounded bg-light-error text-light-on-error font-label text-label-md inline-flex items-center gap-gutter-xs">
                        <Icon name="gavel" className="text-[16px]" /> Remove badge (fraud)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
