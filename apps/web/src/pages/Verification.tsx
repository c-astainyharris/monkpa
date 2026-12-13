import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ApiError, getVerificationScreen, requestVerification, uploadProof, type VerificationRequest, type VerificationScreen } from '../api';
import { useAuth } from '../auth';
import { Icon, type IconName } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BackHeader, BottomNav, Page, SiteFooter, StatusCard } from '../ui/Shell';
import { priceLabel, shortDate, windowLabel } from '../ui/format';
import { useToast } from '../ui/state';

const STATUS: Record<string, { icon: IconName; title: string; tone: string }> = {
  requested: { icon: 'event', title: 'Request sent: MonKpa will call you', tone: 'bg-light-primary/5 border-light-primary/30' },
  in_progress: { icon: 'fact_check', title: 'MonKpa is checking your proof', tone: 'bg-light-primary/5 border-light-primary/30' },
  needs_info: { icon: 'upload_file', title: 'MonKpa needs more proof', tone: 'bg-warning-container border-warning' },
  approved: { icon: 'verified', title: 'Verified', tone: 'bg-success-container border-success' },
  rejected: { icon: 'info', title: 'Not verified this time', tone: 'bg-light-surface-container-low border-light-outline-variant' },
  revoked: { icon: 'block', title: 'Badge removed', tone: 'bg-light-error-container border-light-error' },
  expired: { icon: 'schedule', title: 'Badge ended', tone: 'bg-light-surface-container-low border-light-outline-variant' },
};

const EVENT_TEXT: Record<string, string> = {
  requested: 'You asked for the Verified badge',
  in_progress: 'MonKpa started your check',
  needs_info: 'MonKpa asked for more proof',
  proof_added: 'You sent a proof file',
  back_to_review: 'Your request went back to MonKpa',
  approved: 'Badge approved',
  rejected: 'Request closed',
  revoked: 'Badge removed',
  expired: 'Badge ended',
  proof_deleted: 'Your proof files were deleted (kept 90 days)',
};

const sizeLabel = (bytes: number) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * REQ-VER-001 request screen (verification_request_mobile mockup): what the badge needs, the
 * walkthrough video, ownership proof, a call window, then the request's progress.
 */
export function VerificationRequestPage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const toast = useToast();
  const [screen, setScreen] = useState<VerificationScreen | null>(null);
  const [problem, setProblem] = useState('');
  const [proofKind, setProofKind] = useState('');
  const [slot, setSlot] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    getVerificationScreen(id)
      .then((next) => {
        setScreen(next);
        setSlot((current) => (next.slots.some((item) => item.startsAt === current) ? current : ''));
      })
      .catch((e) => setProblem(e instanceof ApiError && e.status === 404 ? 'This listing was not found in your account.' : 'This page could not load. Check your connection and try again.'));
  }, [id]);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/my-listings/${id}/verify`} replace />;

  const request = screen?.request ?? null;
  const open = Boolean(request && ['requested', 'in_progress', 'needs_info'].includes(request.status));
  const maxFiles = screen?.rules.maxFiles ?? 5;

  const pickFiles = (list: FileList | null, room: number) => {
    if (!list) return;
    const picked = Array.from(list);
    const tooBig = picked.find((file) => file.size > (screen?.rules.maxBytes ?? 10 * 1024 * 1024));
    if (tooBig) {
      setError(`“${tooBig.name}” is larger than 10 MB. Take a clearer, smaller photo or save the PDF smaller.`);
      return;
    }
    setError('');
    setFiles((current) => [...current, ...picked].slice(0, room));
  };

  /** Upload chosen files one by one; stop at the first problem and keep the rest. */
  const sendFiles = async (verificationId: string) => {
    let latest: VerificationRequest | null = null;
    for (const [index, file] of files.entries()) {
      try {
        latest = await uploadProof(verificationId, file);
      } catch (e) {
        setFiles(files.slice(index));
        throw e;
      }
    }
    setFiles([]);
    return latest;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!screen) return;
    if (!proofKind) return setError('Choose the proof you will send.');
    if (files.length === 0) return setError('Add a photo or PDF of your proof. MonKpa cannot verify without it.');
    if (!slot) return setError('Pick a time for the MonKpa call.');
    setBusy(true);
    setError('');
    let created: VerificationRequest | null = null;
    try {
      created = await requestVerification(screen.listing.id, proofKind, slot);
      await sendFiles(created.id);
      toast('Request sent. MonKpa will call you in the time you picked.');
      load();
    } catch (e) {
      setError(
        created
          ? `Your request was sent, but a file did not upload: ${e instanceof ApiError ? e.message : 'try again'}. Send it below.`
          : e instanceof ApiError
            ? e.message
            : 'Your request could not be sent. Check your connection and try again.',
      );
      if (created) load();
    } finally {
      setBusy(false);
    }
  };

  const sendMore = async () => {
    if (!request || files.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await sendFiles(request.id);
      toast('Proof sent to MonKpa.');
      load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'The file could not be sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const fileList = (room: number) => (
    <div className="flex flex-col gap-gutter-xs">
      <FilePicker disabled={busy || files.length >= room} onPick={(list) => pickFiles(list, room)} />
      {files.map((file, index) => (
        <div key={`${file.name}-${index}`} className="flex items-center gap-gutter-sm p-gutter-xs rounded bg-light-surface-container-low">
          <Icon name={file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'description' : 'attach_file'} className="text-[18px] text-light-primary" />
          <span className="flex-1 truncate font-body text-body-sm text-light-on-surface">{file.name}</span>
          <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">{sizeLabel(file.size)}</span>
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, i) => i !== index))} className="w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-high">
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>
      ))}
      <span className="font-body text-body-sm text-light-on-surface-variant">Photos or PDF, 10 MB each, up to {room}. Only MonKpa’s verification officer sees them; they are deleted 90 days after the decision.</span>
    </div>
  );

  return (
    <Page>
      <BackHeader title="Request verification" fallback="/my-listings" />
      <main className="page-enter flex-1 w-full md:max-w-2xl md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md flex flex-col gap-gutter-md">
        {problem && <StatusCard icon="error" title={problem} action={<Link to="/my-listings" className="font-label text-label-md text-light-primary">Back to My listings</Link>} />}
        {!problem && !screen && [0, 1, 2].map((key) => <span key={key} className="skeleton h-28 rounded-md" aria-hidden="true" />)}
        {screen && (
          <>
            <section className="animate-fade-up bg-light-primary/5 border border-light-primary/30 rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              <h2 className="font-title text-title-md text-light-on-surface flex items-center gap-gutter-xs">
                <Icon name="verified" className="text-[20px] text-light-primary" />
                What the Verified badge needs
              </h2>
              <ol className="list-decimal pl-gutter-md font-body text-body-sm text-light-on-surface flex flex-col gap-0.5">
                <li>A short walkthrough video of the room and the entrance (60 seconds or less).</li>
                <li>Proof that you own or manage the place.</li>
                <li>A call with MonKpa at a time you pick.</li>
              </ol>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Verification is free. Paying never buys a badge. The badge lasts 60 days, then you renew it.{' '}
                <Link to="/verification" className="text-light-primary underline">
                  How badges work
                </Link>
              </p>
            </section>

            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-sm flex gap-gutter-sm items-center">
              <div className="w-16 h-16 rounded overflow-hidden shrink-0 bg-light-surface-container-high">
                <ListingPhoto url={screen.listing.coverUrl ?? undefined} alt={screen.listing.title} compact />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-title text-title-md text-light-on-surface truncate">{screen.listing.title}</span>
                <span className="font-body text-body-sm text-light-on-surface-variant truncate">{screen.listing.place}</span>
                <span className="font-label text-label-md text-light-primary tabular-nums">{priceLabel(screen.listing.priceAmountMinor, screen.listing.currency, screen.listing.pricePeriod)}</span>
              </div>
            </section>

            {screen.badge && (!request || request.status === 'approved' || !open) && (
              <section className="animate-fade-up border rounded-md p-gutter-md flex flex-col gap-gutter-xs bg-success-container border-success" aria-live="polite">
                <span className="font-title text-title-md text-on-success-container flex items-center gap-gutter-xs">
                  <Icon name={screen.badge.level === 'certified' ? 'workspace_premium' : 'verified'} className="text-[20px]" filled />
                  {screen.badge.level === 'certified' ? 'MonKpa Certified (site visit)' : 'Verified by MonKpa (call)'}, {shortDate(screen.badge.decidedAt)}
                </span>
                <span className="font-body text-body-sm text-on-success-container">
                  The badge shows on your listing until {shortDate(screen.badge.expiresAt)}. You can renew it in the last 14 days.
                </span>
              </section>
            )}

            {request && (!screen.badge || request.status !== 'approved') && <RequestCard request={request} />}

            {open && request && request.files.length < maxFiles && (
              <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
                <h2 className="font-title text-title-md text-light-on-surface">{request.status === 'needs_info' ? 'Send the proof MonKpa asked for' : 'Add more proof (optional)'}</h2>
                {fileList(maxFiles - request.files.length)}
                {error && <ErrorText text={error} />}
                <button type="button" disabled={busy || files.length === 0} onClick={() => void sendMore()} className="press self-end min-h-[44px] px-gutter-lg rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
                  {busy ? 'Sending…' : 'Send proof'}
                </button>
              </section>
            )}

            {!open && !screen.eligibility.eligible && !screen.badge && (
              <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
                <h2 className="font-title text-title-md text-light-on-surface">Before you can ask</h2>
                <ul className="flex flex-col gap-gutter-xs">
                  {screen.eligibility.missing.map((item) => (
                    <li key={item.code} className="flex gap-gutter-xs font-body text-body-sm text-light-on-surface">
                      <Icon name="info" className="text-[18px] text-warning shrink-0" />
                      {item.message}
                    </li>
                  ))}
                </ul>
                {screen.eligibility.missing.some((item) => item.code === 'photos.count' || item.code === 'video.required') && (
                  <Link to={`/my-listings/${screen.listing.id}/edit`} className="press self-start min-h-[40px] px-gutter-md rounded bg-light-primary text-light-on-primary inline-flex items-center font-label text-label-md">
                    Add photos or video
                  </Link>
                )}
              </section>
            )}

            {screen.eligibility.eligible && (
              <form onSubmit={submit} noValidate className="animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md">
                <h2 className="font-title text-title-lg text-light-on-surface">{screen.badge ? 'Renew your badge' : 'Ask for the Verified badge'}</h2>

                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-md text-light-on-surface-variant">1. Walkthrough video</span>
                  <span className="flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface">
                    <Icon name="videocam" className="text-[18px] text-light-secondary" />
                    {screen.listing.videos > 0 ? 'Your listing has its walkthrough video.' : 'No video needed right now.'} {screen.listing.photos} photos.
                  </span>
                </div>

                <fieldset className="flex flex-col gap-gutter-xs">
                  <legend className="font-label text-label-md text-light-on-surface-variant mb-gutter-xs">2. Proof you own or manage the place</legend>
                  {screen.proofKinds.map((kind) => (
                    <label
                      key={kind.code}
                      className={`press min-h-[44px] px-gutter-sm rounded border flex items-center gap-gutter-sm cursor-pointer transition-colors ${proofKind === kind.code ? 'border-light-primary bg-light-primary/5' : 'border-light-outline-variant hover:border-light-primary'}`}
                    >
                      <input type="radio" name="proofKind" value={kind.code} checked={proofKind === kind.code} onChange={() => setProofKind(kind.code)} className="accent-light-primary" />
                      <span className="font-body text-body-md text-light-on-surface">{kind.label}</span>
                    </label>
                  ))}
                  {fileList(maxFiles)}
                </fieldset>

                <fieldset className="flex flex-col gap-gutter-xs">
                  <legend className="font-label text-label-md text-light-on-surface-variant mb-gutter-xs">3. When can MonKpa call you? (Liberia time)</legend>
                  {screen.slots.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">All call times are booked for the next days. Try again tomorrow.</p>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs">
                    {screen.slots.map((item) => (
                      <label
                        key={item.startsAt}
                        className={`press min-h-[44px] px-gutter-sm rounded border flex items-center gap-gutter-sm cursor-pointer transition-colors ${slot === item.startsAt ? 'border-light-primary bg-light-primary/5' : 'border-light-outline-variant hover:border-light-primary'}`}
                      >
                        <input type="radio" name="slot" value={item.startsAt} checked={slot === item.startsAt} onChange={() => setSlot(item.startsAt)} className="accent-light-primary" />
                        <span className="font-body text-body-sm text-light-on-surface">{windowLabel(item.startsAt, item.endsAt)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {error && !open && <ErrorText text={error} />}
                <button type="submit" disabled={busy} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition disabled:opacity-60">
                  {busy ? 'Sending…' : 'Send verification request'}
                </button>
              </form>
            )}
          </>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

function ErrorText({ text }: { text: string }) {
  return (
    <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm animate-fade-up">
      {text}
    </p>
  );
}

function FilePicker({ onPick, disabled }: { onPick: (files: FileList | null) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,.heic,application/pdf,.pdf"
        className="sr-only"
        aria-label="Choose proof files"
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        className="press min-h-[56px] rounded border-2 border-dashed border-light-outline-variant hover:border-light-primary flex items-center justify-center gap-gutter-xs font-label text-label-md text-light-primary disabled:opacity-50"
      >
        <Icon name="upload_file" className="text-[20px]" />
        Add a photo or PDF of your proof
      </button>
    </>
  );
}

/** The request's state, what to do next, and its history. */
function RequestCard({ request }: { request: VerificationRequest }) {
  const look = STATUS[request.status] ?? STATUS.requested;
  return (
    <section className={`animate-fade-up border rounded-md p-gutter-md flex flex-col gap-gutter-sm ${look.tone}`} aria-live="polite">
      <div className="flex items-start gap-gutter-sm">
        <Icon name={look.icon} className="text-[24px] shrink-0 text-light-on-surface" />
        <div className="flex flex-col gap-0.5">
          <span className="font-title text-title-md text-light-on-surface">{look.title}</span>
          {request.status === 'requested' && request.callSlotAt && (
            <span className="font-body text-body-sm text-light-on-surface">
              Call window: <strong>{windowLabel(request.callSlotAt)}</strong>. Keep your phone near you; the call comes from MonKpa staff.
            </span>
          )}
          {request.status === 'in_progress' && <span className="font-body text-body-sm text-light-on-surface">We will text you when the decision is made.</span>}
          {request.reason && (request.reason.label || request.reason.note) && (
            <span className="font-body text-body-sm text-light-on-surface">
              {request.status === 'needs_info' ? 'MonKpa says: ' : ''}
              {request.reason.label && request.status !== 'needs_info' ? `${request.reason.label}. ` : ''}
              {request.reason.note}
            </span>
          )}
          {request.status === 'rejected' && <span className="font-body text-body-sm text-light-on-surface-variant">Your listing stays live without the badge. You can ask again.</span>}
          {request.status === 'revoked' && <span className="font-body text-body-sm text-light-on-surface-variant">To appeal, reply to MonKpa’s message within 14 days.</span>}
        </div>
      </div>
      {request.proofLabel && (
        <div className="flex flex-col gap-0.5">
          <span className="font-label text-label-sm text-light-on-surface-variant">Proof: {request.proofLabel}</span>
          {request.files.map((file) => (
            <span key={file.id} className="flex items-center gap-gutter-xs font-body text-body-sm text-light-on-surface">
              <Icon name={file.format === 'pdf' ? 'description' : 'attach_file'} className="text-[16px]" />
              {file.deleted ? 'Deleted after 90 days' : `${file.name ?? `File (${file.format.toUpperCase()})`} · ${sizeLabel(file.bytes)}`}
            </span>
          ))}
        </div>
      )}
      <details>
        <summary className="font-label text-label-md text-light-primary cursor-pointer">History</summary>
        <ul className="pt-gutter-xs flex flex-col gap-0.5">
          {request.events.map((event, index) => (
            <li key={`${event.type}-${index}`} className="font-body text-body-sm text-light-on-surface-variant">
              {shortDate(event.at)} · {EVENT_TEXT[event.type] ?? event.type}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
