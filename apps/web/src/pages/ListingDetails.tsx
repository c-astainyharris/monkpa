import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, getListing, recordTap, reportListing, revealContact, type Contact, type Listing, type ReportReason } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BackHeader, Page, SafetyAlert, StatusCard } from '../ui/Shell';
import { badgeOf, confirmedLabel, money, periodWords, placeLine, roomSpecs, shortDate } from '../ui/format';
import { useLowData, useSaved, useToast } from '../ui/state';
import { usePhoneSignIn } from '../ui/usePhoneSignIn';
import { SignInSteps } from '../SignIn';

// The six reasons from REQ-RPT-001, worded as in the mockup where it has them.
const REASONS: Array<[ReportReason, string]> = [
  ['scam', 'Scam / Fake Landlord'],
  ['already_rented', 'Already Rented'],
  ['wrong_info', 'Wrong Information'],
  ['duplicate', 'Duplicate Listing'],
  ['inappropriate', 'Inappropriate content'],
  ['other', 'Something else'],
];

const CHECK_TEXT: Record<string, string> = {
  photos: 'Property photos reviewed',
  photos_video: 'Property photos & walkthrough video reviewed',
  admin_call: 'Admin verification call completed',
  ownership: 'Ownership or management evidence checked',
  field_visit: 'In-person site visit completed by MonKpa team',
};

/** "+231 77 514 8820" from "+231775148820". */
const prettyPhone = (e164: string) => {
  const local = e164.replace(/^\+231/, '');
  return e164.startsWith('+231') ? `+231 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}`.trim() : e164;
};

type Action = 'call' | 'whatsapp';

/** Room details (listing_details mockup) with live contact reveal, favourites and reports. */
export function ListingDetails() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const saved = useSaved();
  const { on: lowData } = useLowData();

  const [item, setItem] = useState<Listing | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [photo, setPhoto] = useState(0);
  const [contact, setContact] = useState<Contact | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [hiddenNotice, setHiddenNotice] = useState(false);

  useEffect(() => {
    let live = true;
    setStatus('loading');
    setContact(null);
    getListing(id)
      .then((result) => {
        if (!live) return;
        setItem(result.item);
        setStatus(result.item ? 'ready' : 'missing');
      })
      .catch((error) => live && setStatus(error instanceof ApiError && error.status === 404 ? 'missing' : 'error'));
    return () => {
      live = false;
    };
  }, [id]);

  // After signing in from the sheet, carry on with what the user tapped.
  const flow = usePhoneSignIn(() => {
    setSignInOpen(false);
    if (pending) void contactOwner(pending, true);
    else setReportOpen(true);
  });

  if (status !== 'ready' || !item) {
    return (
      <Page bottom={0}>
        <BackHeader title="Room details" titleAs="span" titleClass="font-title text-title-md" fallback="/search" backLabel="Back to Search Results" />
        <main className="flex-1 px-gutter-md pt-gutter-md">
          {status === 'loading' && <p className="font-body text-body-md text-light-on-surface-variant">Loading room…</p>}
          {status === 'missing' && (
            <StatusCard icon="search_off" title="This room is not available" action={<Link to="/search" className="font-label text-label-md text-light-primary">Search other rooms</Link>}>
              It may be rented, hidden for review, or no longer listed.
            </StatusCard>
          )}
          {status === 'error' && (
            <StatusCard icon="error" title="The room could not load">
              Check your connection and try again.
            </StatusCard>
          )}
        </main>
      </Page>
    );
  }

  const photos = item.media.filter((media) => media.url);
  const badge = badgeOf(item.verificationLevel);
  const specs = roomSpecs(item);
  const isSaved = saved.isSaved(item.id);
  const fresh = item.status === 'active';

  async function contactOwner(action: Action, justSignedIn = false) {
    if (!item) return;
    if (!user && !justSignedIn) {
      setPending(action);
      setSignInOpen(true);
      return;
    }
    let details = contact;
    if (!details) {
      setRevealing(true);
      try {
        details = await revealContact(item.id);
        setContact(details);
      } catch (error) {
        toast(error instanceof ApiError ? error.message : 'The number could not load. Try again.');
        return;
      } finally {
        setRevealing(false);
      }
    }
    void recordTap(item.id, action === 'call' ? 'call_tap' : 'whatsapp_tap');
    openLink(action === 'call' ? details.callUrl : details.whatsappUrl, action === 'whatsapp');
  }

  const share = async () => {
    const url = `${window.location.origin}/listing/${item.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast('Listing link copied for sharing');
    } catch {
      // Sharing cancelled.
    }
  };

  const contactButton = (action: Action, children: ReactNode, className: string) =>
    contact ? (
      <a
        href={action === 'call' ? contact.callUrl : contact.whatsappUrl}
        onClick={() => void recordTap(item.id, action === 'call' ? 'call_tap' : 'whatsapp_tap')}
        className={className}
        {...(action === 'whatsapp' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {children}
      </a>
    ) : (
      <button type="button" disabled={revealing} onClick={() => void contactOwner(action)} className={`${className} disabled:opacity-70`}>
        {children}
      </button>
    );

  return (
    <Page bottom={96}>
      <BackHeader
        title="Room details"
        titleAs="span"
        titleClass="font-title text-title-md"
        fallback="/search"
        backLabel="Back to Search Results"
        actions={
          <div className="flex items-center gap-gutter-xs">
            <button type="button" onClick={share} className="w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low" aria-label="Share listing">
              <Icon name="share" className="text-[20px]" />
            </button>
            <button
              type="button"
              onClick={() => void saved.toggle(item.id)}
              aria-pressed={isSaved}
              className={`w-10 h-10 rounded-full flex items-center justify-center hover:bg-light-surface-container-low ${isSaved ? 'text-light-error' : 'text-light-on-surface'}`}
              aria-label={isSaved ? 'Remove from favourites' : 'Save to favourites'}
            >
              <Icon name="favorite" filled={isSaved} className="text-[20px]" />
            </button>
          </div>
        }
      />
      <main className="flex-1 flex flex-col gap-gutter-md">
        {hiddenNotice && (
          <div className="mx-gutter-md mt-gutter-md p-gutter-md rounded bg-light-error-container text-light-on-error-container border border-light-error/30">
            <p className="font-title text-title-md">Listing hidden for review</p>
            <p className="font-body text-body-sm mt-gutter-xs">Your scam report has been sent to MonKpa moderation. This listing is hidden from search until the review is done.</p>
          </div>
        )}

        {/* Gallery */}
        <section aria-label="Property photographs" className="flex flex-col gap-gutter-xs">
          <div className="relative h-64 bg-light-surface-container-high overflow-hidden">
            <ListingPhoto url={photos[photo]?.url} alt={`${item.title}, photo ${photo + 1}`} />
            {photos.length > 0 && !lowData && (
              <span className="absolute bottom-gutter-sm right-gutter-sm px-gutter-sm py-0.5 rounded bg-light-inverse-surface/85 text-light-inverse-on-surface font-label text-label-sm tabular-nums">
                {photo + 1} / {photos.length}
              </span>
            )}
          </div>
          {photos.length > 1 && !lowData && (
            <div className="px-gutter-md grid grid-cols-3 gap-gutter-xs">
              {photos.map((media, index) => (
                <button
                  key={media.url}
                  type="button"
                  onClick={() => setPhoto(index)}
                  aria-label={`Show photo ${index + 1}`}
                  aria-current={index === photo}
                  className={`h-16 rounded overflow-hidden ${index === photo ? 'border-2 border-light-primary' : 'border border-light-outline-variant'}`}
                >
                  <img src={media.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="px-gutter-md flex flex-col gap-gutter-md">
          {/* Title, price & availability */}
          <section className="flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between gap-gutter-sm">
              {fresh ? (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-md">Available</span>
              ) : (
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md">
                  Not recently confirmed
                </span>
              )}
              <span className={`font-body text-body-sm ${fresh ? 'text-light-secondary' : 'text-warning'}`}>{confirmedLabel(item.lastConfirmedAt, 'Last confirmed')}</span>
            </div>
            <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">{item.title}</h1>
            <div className="flex items-baseline gap-gutter-sm">
              <span className="font-headline text-display-lg-mobile text-light-primary tabular-nums">{money(item.priceAmountMinor, item.currency)}</span>
              <span className="font-body text-body-md text-light-on-surface-variant">{periodWords(item.pricePeriod)}</span>
            </div>
            <p className="font-body text-body-md text-light-on-surface-variant flex items-center gap-gutter-xs">
              <Icon name="location_on" className="text-[18px] text-light-primary" />
              <span>{placeLine(item, false)}{item.county ? ` · ${item.county} County` : ''}</span>
            </p>
            {item.pinApproximate && <p className="font-body text-body-sm text-light-on-surface-variant">The map pin is within about 200 m of the room, not the exact door.</p>}
          </section>

          {/* Permanent anti-scam warning */}
          <section aria-label="Safety warning">
            <SafetyAlert>Never pay before you see the room and meet the owner. MonKpa never asks you to send money.</SafetyAlert>
          </section>

          {/* Verification */}
          {item.verification && badge ? (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm" aria-labelledby="ver-heading">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${badge.className} font-label text-label-md`}>
                  <Icon name={badge.icon} className="text-[16px]" />
                  <span>{item.verification.level === 'certified' ? 'MonKpa Certified' : 'Verified Listing'}</span>
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">Expires {shortDate(item.verification.expiresAt)}</span>
              </div>
              <h2 id="ver-heading" className="font-title text-title-md text-light-on-surface">
                What MonKpa checked
              </h2>
              <ul className="flex flex-col gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
                {item.verification.checks.map((check) => (
                  <li key={check.key} className="flex items-center gap-gutter-xs">
                    <Icon name="check_circle" className="text-light-secondary text-[16px]" />
                    <span>
                      {CHECK_TEXT[check.key] ?? check.key}
                      {check.at ? ` (${shortDate(check.at)})` : ''}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs border-t border-light-outline-variant">
                {item.verification.level === 'certified' ? 'Certified' : 'Verified'} {shortDate(item.verification.decidedAt)}. Verification is not a guarantee of safety. Payment never buys verification.
              </p>
            </section>
          ) : (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface font-label text-label-md">
                  {item.owner?.phoneConfirmed ? 'Phone Confirmed' : 'Not verified'}
                </span>
                <Link to="/verification" className="font-label text-label-md text-light-primary">
                  What badges mean
                </Link>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                This owner has not been checked by MonKpa yet.{item.owner?.phoneConfirmed ? " Only the lister's phone number was confirmed with an SMS code." : ''} Visit before you pay anything.
              </p>
            </section>
          )}

          {item.description && (
            <section className="flex flex-col gap-gutter-xs">
              <h2 className="font-title text-title-md text-light-on-surface">About this room</h2>
              <p className="font-body text-body-md text-light-on-surface-variant text-pretty whitespace-pre-line">{item.description}</p>
            </section>
          )}

          {specs.length > 0 && (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm" aria-labelledby="specs-heading">
              <h2 id="specs-heading" className="font-title text-title-md text-light-on-surface">
                Room specifications
              </h2>
              <div className="grid grid-cols-2 gap-gutter-sm">
                {specs.map(([label, value]) => (
                  <div key={label} className="flex flex-col">
                    <span className="font-label text-label-sm text-light-on-surface-variant">{label}</span>
                    <span className="font-body text-body-md text-light-on-surface">{value}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Owner */}
          {item.owner && (
            <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm">
                <span className="w-11 h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-title text-title-md">
                  {item.owner.initials}
                </span>
                <div className="flex flex-col">
                  <span className="font-title text-title-md text-light-on-surface">{item.owner.name ?? 'MonKpa lister'}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    Lister{item.owner.phoneConfirmed ? ' · Phone Confirmed' : ''} · Published {shortDate(item.owner.publishedAt)}
                  </span>
                </div>
              </div>
              {contact && (
                <div className="p-gutter-sm rounded bg-success-container text-on-success-container flex items-center justify-between">
                  <span className="font-mono text-mono-md tabular-nums">{prettyPhone(contact.phone)}</span>
                  <span className="font-label text-label-md">Unlocked</span>
                </div>
              )}
              {!contact && !item.viewer?.isOwner && (
                <p className="font-body text-body-sm text-light-on-surface-variant">Tap Call or WhatsApp to see the number. Meet in daylight, bring someone with you, and ask for a receipt for any money you pay.</p>
              )}
            </section>
          )}

          <div className="flex items-center justify-center pb-gutter-md">
            <button
              type="button"
              onClick={() => (user ? setReportOpen(true) : (setPending(null), setSignInOpen(true)))}
              className="inline-flex items-center gap-gutter-xs min-h-[40px] px-gutter-md text-light-error font-label text-label-md hover:underline"
            >
              <Icon name="flag" className="text-[18px]" />
              <span>Report this listing</span>
            </button>
          </div>
        </div>
      </main>

      {/* Sticky contact bar */}
      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-md py-gutter-sm grid grid-cols-2 gap-gutter-sm">
        {item.viewer?.isOwner ? (
          <p className="col-span-2 min-h-[48px] flex items-center justify-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
            This is your listing.
            <Link to="/my-listings" className="font-label text-label-md text-light-primary">
              Manage it
            </Link>
          </p>
        ) : (
          <>
            {contactButton(
              'call',
              <>
                <Icon name="call" className="text-[20px]" />
                <span>{revealing ? 'Loading…' : 'Call owner'}</span>
              </>,
              'inline-flex items-center justify-center gap-gutter-xs min-h-[48px] px-gutter-md rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg',
            )}
            {contactButton(
              'whatsapp',
              <>
                <Icon name="chat" className="text-[20px]" />
                <span>WhatsApp</span>
              </>,
              'inline-flex items-center justify-center gap-gutter-xs min-h-[48px] px-gutter-md rounded bg-light-secondary text-light-on-secondary hover:bg-light-primary-container font-label text-label-lg',
            )}
          </>
        )}
      </div>

      {signInOpen && (
        <Sheet title={pending ? 'Sign in to contact owner' : 'Sign in to report'} onClose={() => setSignInOpen(false)}>
          <p className="font-body text-body-sm text-light-on-surface-variant">Enter your Liberian phone number. Searching and contacting owners is always free.</p>
          <SignInSteps flow={flow} compact />
        </Sheet>
      )}

      {reportOpen && (
        <ReportSheet
          onClose={() => setReportOpen(false)}
          onSubmit={async (reason, note) => {
            try {
              const result = await reportListing(item.id, reason, note);
              setReportOpen(false);
              if (result.listingHidden) {
                setHiddenNotice(true);
                toast('Scam report sent · Listing hidden for review');
              } else {
                toast('Report sent. MonKpa will review it within 24 hours.');
              }
              return null;
            } catch (error) {
              return error instanceof ApiError ? error.message : 'The report could not be sent. Try again.';
            }
          }}
        />
      )}
    </Page>
  );
}

/**
 * Open the dialer or WhatsApp through a link click rather than by changing window.location,
 * so the room page stays usable when the browser has no app for tel: links (desktop).
 */
function openLink(href: string, newTab: boolean) {
  const link = document.createElement('a');
  link.href = href;
  if (newTab) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Bottom sheet / dialog in the mockup's modal style. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-light-scrim/50 flex items-end sm:items-center justify-center p-gutter-md" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[390px] max-h-[90vh] overflow-y-auto bg-light-surface-container-lowest rounded-lg p-gutter-lg flex flex-col gap-gutter-md border border-light-outline-variant"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-headline-md text-light-on-surface">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant">
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ReportSheet({ onClose, onSubmit }: { onClose: () => void; onSubmit: (reason: ReportReason, note: string) => Promise<string | null> }) {
  const [reason, setReason] = useState<ReportReason>('scam');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field =
    'px-gutter-sm rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface font-body text-body-md focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none';
  return (
    <Sheet title="Report listing" onClose={onClose}>
      <label className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface">Reason</span>
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)} className={`min-h-[44px] ${field}`}>
          {REASONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-gutter-xs">
        <span className="font-label text-label-md text-light-on-surface">What happened? (optional)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} className={`py-gutter-sm ${field}`} />
      </label>
      {reason === 'scam' && <p className="font-body text-body-sm text-light-on-surface-variant">A scam report hides this listing from search until MonKpa reviews it.</p>}
      {error && (
        <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          const problem = await onSubmit(reason, note);
          setBusy(false);
          if (problem) setError(problem);
        }}
        className="w-full min-h-[44px] rounded bg-light-error text-light-on-error font-label text-label-lg disabled:opacity-60"
      >
        {busy ? 'Sending…' : 'Submit report'}
      </button>
    </Sheet>
  );
}
