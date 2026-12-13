import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFeature } from '../ui/pilot';
import { ReviewsSection } from '../ui/Reviews';
import { ApiError, getLatestRate, getListing, recordTap, recordView, reportListing, requestAvailability, revealContact, type Contact, type Listing, type ReportReason } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { ListingPhoto } from '../ui/ListingCard';
import { BackHeader, Container, Page, SafetyAlert, Sheet, SiteFooter, StatusCard } from '../ui/Shell';
import { badgeOf, confirmedLabel, money, periodWords, placeLine, priceLabel, shortDate } from '../ui/format';
import { detailRows, typeCopy, useCategories } from '../ui/listingTypes';
import { useLowData, useSaved, useToast } from '../ui/state';
import { usePhoneSignIn } from '../ui/usePhoneSignIn';
import { SignInSteps } from '../SignIn';

// The six reasons from REQ-RPT-001, worded as in the mockup where it has them.
const REASONS: Array<[ReportReason, string]> = [
  ['scam', 'Scam or fake owner'],
  ['already_rented', 'Already taken'],
  ['wrong_info', 'Wrong information'],
  ['duplicate', 'Duplicate listing'],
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

/** Listing details (listing_details mockup): two columns on desktop, contact reveal, favourites and reports. */
/** The listing ID from /listing/{id} or from the end of /l/{county}/{community}/{slug}-{id}. */
const listingIdFrom = (params: { id?: string; slug?: string }) =>
  params.id ?? params.slug?.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)?.[0]?.toLowerCase() ?? '';

export function ListingDetails() {
  const chatOn = useFeature('messaging');
  const bookingOn = useFeature('booking');
  const reviewsOn = useFeature('reviews');
  const id = listingIdFrom(useParams());
  const { user } = useAuth();
  const toast = useToast();
  const saved = useSaved();
  const { on: lowData } = useLowData();

  const [item, setItem] = useState<Listing | null>(null);
  // REQ-CUR-001: the price in the other currency at MonKpa's reference rate, marked "≈".
  const [rate, setRate] = useState<{ rate: number; effectiveAt: string } | null>(null);
  useEffect(() => {
    getLatestRate().then(setRate).catch(() => setRate(null));
  }, []);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [photo, setPhoto] = useState(0);
  const [contact, setContact] = useState<Contact | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [hiddenNotice, setHiddenNotice] = useState(false);
  const [asking, setAsking] = useState(false);
  const navigate = useNavigate();
  const categories = useCategories();

  useEffect(() => {
    let live = true;
    setStatus('loading');
    setContact(null);
    getListing(id)
      .then((result) => {
        if (!live) return;
        setItem(result.item);
        setStatus(result.item ? 'ready' : 'missing');
        if (result.item) document.title = `${result.item.title} | MonKpa`;
        // REQ-DASH-001: count the view for the lister (once a day per viewer, server side).
        if (result.item) recordView(result.item.id).catch(() => undefined);
      })
      .catch((error) => live && setStatus(error instanceof ApiError && error.status === 404 ? 'missing' : 'error'));
    return () => {
      live = false;
      document.title = 'MonKpa — Find your room';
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
        <BackHeader title="Listing" titleAs="span" titleClass="font-title text-title-md" fallback="/search" backLabel="Back to search results" />
        <main className="flex-1">
          <Container className="pt-gutter-md md:pt-gutter-lg">
            {status === 'loading' && <DetailsSkeleton />}
            {status === 'missing' && (
              <StatusCard
                icon="search_off"
                title="This listing is not available"
                action={
                  <Link to="/search" className="font-label text-label-md text-light-primary hover:underline">
                    Search other listings
                  </Link>
                }
              >
                It may be taken, hidden for review, or no longer listed.
              </StatusCard>
            )}
            {status === 'error' && (
              <StatusCard icon="error" title="The listing could not load">
                Check your connection and try again.
              </StatusCard>
            )}
          </Container>
        </main>
      </Page>
    );
  }

  const photos = item.media.filter((media) => media.url);
  const badge = badgeOf(item.verificationLevel);
  const copy = typeCopy(item.categoryKey);
  const fields = categories?.find((category) => category.key === item.categoryKey)?.fields ?? [];
  const specs = detailRows(item as unknown as Record<string, unknown>, fields);
  const isSaved = saved.isSaved(item.id);
  const fresh = item.status === 'active';

  // REQ-AVL-001: a seeker can ask the owner to confirm (once a day per listing).
  async function askOwner() {
    if (!item) return;
    if (!user) {
      navigate(`/sign-in?next=${encodeURIComponent(`/listing/${item.id}`)}`);
      return;
    }
    setAsking(true);
    try {
      await requestAvailability(item.id);
      toast('We asked the owner to confirm. Check back later.');
    } catch (error) {
      toast(error instanceof ApiError && error.status === 429 ? 'You already asked about this listing today.' : error instanceof ApiError ? error.message : 'Your request could not be sent. Try again.');
    } finally {
      setAsking(false);
    }
  }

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
    // REQ-SEO-001: share the stable address, whose WhatsApp preview shows photo, price, place and badge.
    const url = `${window.location.origin}${item.sharePath ?? `/listing/${item.id}`}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, text: `${item.title} · ${priceLabel(item.priceAmountMinor, item.currency, item.pricePeriod)} on MonKpa`, url });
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

  const contactCard = item.viewer?.isOwner ? (
    <p className="min-h-[48px] flex items-center justify-center gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
      This is your listing.
      <Link to="/my-listings" className="font-label text-label-md text-light-primary hover:underline">
        Manage it
      </Link>
    </p>
  ) : (
    <div className="grid grid-cols-2 gap-gutter-sm">
      {contactButton(
        'call',
        <>
          <Icon name="call" className="text-[20px]" />
          <span>{revealing ? 'Loading…' : 'Call owner'}</span>
        </>,
        'press inline-flex items-center justify-center gap-gutter-xs min-h-[48px] px-gutter-md rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container hover:shadow-card transition-colors font-label text-label-lg',
      )}
      {contactButton(
        'whatsapp',
        <>
          <Icon name="chat" className="text-[20px]" />
          <span>WhatsApp</span>
        </>,
        'press inline-flex items-center justify-center gap-gutter-xs min-h-[48px] px-gutter-md rounded bg-light-secondary text-light-on-secondary hover:opacity-90 hover:shadow-card transition font-label text-label-lg',
      )}
      {/* Booking (feature.booking): hotels and guest houses take date requests. */}
      {bookingOn && (item.categoryKey === 'hotel' || item.categoryKey === 'guest_house') && (
        <Link
          to={`/book/${item.id}`}
          data-book
          className="press col-span-2 inline-flex items-center justify-center gap-gutter-xs min-h-[44px] px-gutter-md rounded bg-light-primary-container text-light-on-primary-container font-label text-label-lg"
        >
          <Icon name="calendar_month" className="text-[20px]" />
          <span>Request to book</span>
        </Link>
      )}
      {/* In-app chat (feature.messaging): shown only when it is switched on. */}
      {chatOn && (
        <Link
          to={`/messages/new?listing=${item.id}`}
          data-message-owner
          className="press col-span-2 inline-flex items-center justify-center gap-gutter-xs min-h-[44px] px-gutter-md rounded border border-light-outline text-light-on-surface hover:bg-light-surface-container-low font-label text-label-lg"
        >
          <Icon name="forum" className="text-[20px]" />
          <span>Message the owner</span>
        </Link>
      )}
    </div>
  );

  const card = 'bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-sm';

  return (
    <Page bottom={96}>
      <BackHeader
        title={copy.specsHeading.replace(/ details$/, '') + ' details'}
        titleAs="span"
        titleClass="font-title text-title-md"
        fallback="/search"
        backLabel="Back to search results"
        actions={
          <div className="flex items-center gap-gutter-xs">
            <button
              type="button"
              onClick={share}
              className="press w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low"
              aria-label="Share listing"
              title="Share"
            >
              <Icon name="share" className="text-[20px]" />
            </button>
            <button
              type="button"
              onClick={() => void saved.toggle(item.id)}
              aria-pressed={isSaved}
              title={isSaved ? 'Saved' : 'Save'}
              className={`press w-10 h-10 rounded-full flex items-center justify-center hover:bg-light-surface-container-low ${isSaved ? 'text-light-error' : 'text-light-on-surface'}`}
              aria-label={isSaved ? 'Remove from favourites' : 'Save to favourites'}
            >
              <Icon name="favorite" filled={isSaved} className={`text-[20px] ${isSaved ? 'animate-pop' : ''}`} />
            </button>
          </div>
        }
      />
      <main className="flex-1 flex flex-col page-enter">
        <Container className="md:pt-gutter-md pb-gutter-md !px-0 md:!px-gutter-lg">
          {hiddenNotice && (
            <div className="mx-gutter-md md:mx-0 mt-gutter-md p-gutter-md rounded bg-light-error-container text-light-on-error-container border border-light-error/30 animate-fade-up">
              <p className="font-title text-title-md">Listing hidden for review</p>
              <p className="font-body text-body-sm mt-gutter-xs">Your scam report has been sent to MonKpa. This listing is hidden from search until the review is done.</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-xl items-start">
            {/* Left: photos and details */}
            <div className="lg:col-span-8 flex flex-col gap-gutter-md md:gap-gutter-lg min-w-0">
              <section aria-label="Photos" className="flex flex-col gap-gutter-xs">
                <div className="relative h-64 md:h-[420px] bg-light-surface-container-high overflow-hidden md:rounded-md">
                  <ListingPhoto key={photo} url={photos[photo]?.url} alt={`${item.title}, photo ${photo + 1}`} />
                  {photos.length > 1 && !lowData && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous photo"
                        onClick={() => setPhoto((photo - 1 + photos.length) % photos.length)}
                        className="press hidden md:flex absolute left-gutter-sm top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-light-surface-container-lowest/90 items-center justify-center shadow-card hover:bg-light-surface-container-lowest"
                      >
                        <Icon name="arrow_back" className="text-[20px]" />
                      </button>
                      <button
                        type="button"
                        aria-label="Next photo"
                        onClick={() => setPhoto((photo + 1) % photos.length)}
                        className="press hidden md:flex absolute right-gutter-sm top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-light-surface-container-lowest/90 items-center justify-center shadow-card hover:bg-light-surface-container-lowest rotate-180"
                      >
                        <Icon name="arrow_back" className="text-[20px]" />
                      </button>
                    </>
                  )}
                  {photos.length > 0 && !lowData && (
                    <span className="absolute bottom-gutter-sm right-gutter-sm px-gutter-sm py-0.5 rounded bg-light-inverse-surface/85 text-light-inverse-on-surface font-label text-label-sm tabular-nums">
                      {photo + 1} / {photos.length}
                    </span>
                  )}
                </div>
                {photos.length > 1 && !lowData && (
                  <div className="px-gutter-md md:px-0 grid grid-cols-3 md:grid-cols-6 gap-gutter-xs">
                    {photos.map((media, index) => (
                      <button
                        key={media.url}
                        type="button"
                        onClick={() => setPhoto(index)}
                        aria-label={`Show photo ${index + 1}`}
                        aria-current={index === photo}
                        className={`press h-16 md:h-20 rounded overflow-hidden transition ${index === photo ? 'ring-2 ring-light-primary' : 'border border-light-outline-variant opacity-80 hover:opacity-100'}`}
                      >
                        <img src={media.thumbUrl ?? media.url} alt="" loading="lazy" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <div className="px-gutter-md md:px-0 flex flex-col gap-gutter-md md:gap-gutter-lg">
                <section className="flex flex-col gap-gutter-xs animate-fade-up">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="inline-flex items-center gap-gutter-xs font-label text-label-md text-light-on-surface-variant">
                      <Icon name={copy.icon} className="text-[18px]" />
                      {item.category ?? copy.name}
                    </span>
                    {fresh ? (
                      <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-md">Available</span>
                    ) : (
                      <span className="inline-flex items-center px-gutter-sm py-0.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md">Not recently confirmed</span>
                    )}
                  </div>
                  <h1 className="font-headline text-headline-lg-mobile md:text-headline-lg text-light-on-surface">{item.title}</h1>
                  <p className="font-body text-body-md text-light-on-surface-variant flex items-center gap-gutter-xs">
                    <Icon name="location_on" className="text-[18px] text-light-primary" />
                    <span>
                      {placeLine(item, false)}
                      {item.county ? ` · ${item.county} County` : ''}
                    </span>
                  </p>
                  {/* Price shows here on phones; on desktop it is in the contact card */}
                  <div className="lg:hidden flex items-baseline gap-gutter-sm pt-gutter-xs">
                    <span className="font-headline text-display-lg-mobile text-light-primary tabular-nums">{money(item.priceAmountMinor, item.currency)}</span>
                    <span className="font-body text-body-md text-light-on-surface-variant">{periodWords(item.pricePeriod)}</span>
                  {rate && <ApproxPrice amountMinor={item.priceAmountMinor} currency={item.currency} rate={rate} />}
                    {rate && <ApproxPrice amountMinor={item.priceAmountMinor} currency={item.currency} rate={rate} />}
                  </div>
                  <span className={`lg:hidden font-body text-body-sm ${fresh ? 'text-light-secondary' : 'text-warning'}`}>{confirmedLabel(item.lastConfirmedAt, 'Last confirmed')}</span>
                  {item.pinApproximate && <p className="font-body text-body-sm text-light-on-surface-variant">The map pin is within about 200 m of the place, not the exact door.</p>}
                </section>

                {!fresh && <StaleNotice hidden={item.status === 'hidden'} isOwner={Boolean(item.viewer?.isOwner)} asking={asking} onAsk={() => void askOwner()} />}

                <section aria-label="Safety warning" className="lg:hidden">
                  <SafetyAlert>Never pay before you see the place and meet the owner. MonKpa never asks you to send money.</SafetyAlert>
                </section>

                {item.description && (
                  <section className="flex flex-col gap-gutter-xs">
                    <h2 className="font-title text-title-md md:text-title-lg text-light-on-surface">{copy.detailsHeading}</h2>
                    <p className="font-body text-body-md text-light-on-surface-variant text-pretty whitespace-pre-line">{item.description}</p>
                  </section>
                )}

                {categories === null ? (
                  <div className={card} aria-hidden="true">
                    <span className="skeleton h-5 w-40 rounded" />
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-gutter-sm">
                      {[0, 1, 2, 3, 4, 5].map((key) => (
                        <span key={key} className="skeleton h-10 rounded" />
                      ))}
                    </div>
                  </div>
                ) : (
                  specs.length > 0 && (
                    <section className={`${card} animate-fade-in`} aria-labelledby="specs-heading">
                      <h2 id="specs-heading" className="font-title text-title-md text-light-on-surface">
                        {copy.specsHeading}
                      </h2>
                      <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-gutter-md gap-y-gutter-sm">
                        {specs.map(([label, value]) => (
                          <div key={label} className="flex flex-col">
                            <dt className="font-label text-label-sm text-light-on-surface-variant">{label}</dt>
                            <dd className="font-body text-body-md text-light-on-surface">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  )
                )}

                {item.verification && badge ? (
                  <section className={card} aria-labelledby="ver-heading">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${badge.className} font-label text-label-md`}>
                        <Icon name={badge.icon} className="text-[16px]" />
                        <span>
                          {item.verification.level === 'certified' ? 'MonKpa Certified (site visit)' : 'Verified by MonKpa (call)'}, {shortDate(item.verification.decidedAt)}
                        </span>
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
                      {item.verification.level === 'certified' ? 'Certified' : 'Verified'} {shortDate(item.verification.decidedAt)}. Verification is not a guarantee of safety. Payment never buys
                      verification.
                    </p>
                  </section>
                ) : (
                  <section className={card}>
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface font-label text-label-md">
                        {item.owner?.phoneConfirmed ? 'Phone confirmed' : 'Not verified'}
                      </span>
                      <Link to="/verification" className="font-label text-label-md text-light-primary hover:underline">
                        What badges mean
                      </Link>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      MonKpa has not checked this owner yet.
                      {item.owner?.phoneConfirmed ? " Only the owner's phone number was confirmed with an SMS code." : ''} Visit before you pay anything.
                    </p>
                  </section>
                )}

                {/* Reviews after a real contact (feature.reviews): shown only when it is switched on. */}
                {reviewsOn && (
                  <div className="mx-gutter-md md:mx-0">
                    <ReviewsSection listingId={item.id} />
                  </div>
                )}

                <div className="flex items-center justify-center lg:justify-start pb-gutter-md">
                  <button
                    type="button"
                    onClick={() => (user ? setReportOpen(true) : (setPending(null), setSignInOpen(true)))}
                    className="press inline-flex items-center gap-gutter-xs min-h-[40px] px-gutter-md lg:px-0 text-light-error font-label text-label-md hover:underline"
                  >
                    <Icon name="flag" className="text-[18px]" />
                    <span>Report this listing</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right (desktop): price, owner and contact stay in view */}
            <aside className="hidden lg:flex lg:col-span-4 lg:sticky lg:top-[84px] flex-col gap-gutter-md animate-fade-up">
              <section className={`${card} shadow-card`}>
                <div className="flex items-baseline gap-gutter-sm">
                  <span className="font-headline text-display-lg-mobile text-light-primary tabular-nums">{money(item.priceAmountMinor, item.currency)}</span>
                  <span className="font-body text-body-md text-light-on-surface-variant">{periodWords(item.pricePeriod)}</span>
                </div>
                <span className={`font-body text-body-sm ${fresh ? 'text-light-secondary' : 'text-warning'}`}>{confirmedLabel(item.lastConfirmedAt, 'Last confirmed')}</span>
                {item.owner && <OwnerRow owner={item.owner} />}
                {contact && <PhoneRow phone={contact.phone} />}
                {contactCard}
                {!contact && !item.viewer?.isOwner && <p className="font-body text-body-sm text-light-on-surface-variant">The number shows after you tap Call or WhatsApp.</p>}
              </section>
              <SafetyAlert>Never pay before you see the place and meet the owner. MonKpa never asks you to send money.</SafetyAlert>
            </aside>

            {/* Phones and tablets: owner card in the flow */}
            {item.owner && (
              <section className={`lg:hidden mx-gutter-md md:mx-0 ${card}`}>
                <OwnerRow owner={item.owner} />
                {contact && <PhoneRow phone={contact.phone} />}
                {!contact && !item.viewer?.isOwner && (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    Tap Call or WhatsApp to see the number. Meet in daylight, bring someone with you, and ask for a receipt for any money you pay.
                  </p>
                )}
              </section>
            )}
          </div>
        </Container>
        <SiteFooter />
        {/* Room for the bottom bar on tablets */}
        <div className="hidden md:block lg:hidden h-[88px]" aria-hidden="true" />
      </main>

      {/* Contact bar on phones and tablets */}
      <div className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] md:max-w-none z-30 bg-light-surface-container-lowest/95 backdrop-blur border-t border-light-outline-variant px-gutter-md py-gutter-sm">
        <div className="md:max-w-xl md:mx-auto">{contactCard}</div>
      </div>

      {signInOpen && (
        <Sheet title={pending ? 'Sign in to contact the owner' : 'Sign in to report'} onClose={() => setSignInOpen(false)}>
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
                toast('Scam report sent. The listing is hidden for review.');
              } else {
                toast(result.ownerAsked ? 'Report sent. We asked the owner to confirm it is still free.' : 'Report sent. MonKpa will review it within 24 hours.');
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

function OwnerRow({ owner }: { owner: NonNullable<Listing['owner']> }) {
  return (
    <div className="flex items-center gap-gutter-sm">
      <span className="w-11 h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-title text-title-md shrink-0">{owner.initials}</span>
      <div className="flex flex-col min-w-0">
        <span className="font-title text-title-md text-light-on-surface truncate">{owner.name ?? 'MonKpa lister'}</span>
        <span className="font-body text-body-sm text-light-on-surface-variant">
          Owner{owner.phoneConfirmed ? ' · Phone confirmed' : ''} · Posted {shortDate(owner.publishedAt)}
        </span>
      </div>
    </div>
  );
}

function PhoneRow({ phone }: { phone: string }) {
  return (
    <div className="p-gutter-sm rounded bg-success-container text-on-success-container flex items-center justify-between animate-fade-in">
      <span className="font-mono text-mono-md tabular-nums">{prettyPhone(phone)}</span>
      <span className="font-label text-label-md">Number shown</span>
    </div>
  );
}

function DetailsSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md lg:gap-gutter-xl" aria-label="Loading listing">
      <div className="lg:col-span-8 flex flex-col gap-gutter-md">
        <span className="skeleton h-64 md:h-[420px] rounded-md" />
        <span className="skeleton h-6 w-1/3 rounded" />
        <span className="skeleton h-8 w-3/4 rounded" />
        <span className="skeleton h-4 w-1/2 rounded" />
        <span className="skeleton h-28 rounded-md" />
      </div>
      <div className="hidden lg:flex lg:col-span-4 flex-col gap-gutter-md">
        <span className="skeleton h-56 rounded-md" />
      </div>
    </div>
  );
}

/**
 * Open the dialer or WhatsApp through a link click rather than by changing window.location,
 * so the listing page stays usable when the browser has no app for tel: links (desktop).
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
        className="press w-full min-h-[44px] rounded bg-light-error text-light-on-error font-label text-label-lg hover:opacity-90 disabled:opacity-60"
      >
        {busy ? 'Sending…' : 'Submit report'}
      </button>
    </Sheet>
  );
}

/** Shown when the owner has not confirmed recently (REQ-AVL-001). */
function StaleNotice({ hidden, isOwner, asking, onAsk }: { hidden: boolean; isOwner: boolean; asking: boolean; onAsk: () => void }) {
  return (
    <section role="status" className="animate-fade-in p-gutter-md rounded-md bg-warning-container text-on-warning-container border border-warning/30 flex flex-col gap-gutter-sm">
      <div className="flex items-start gap-gutter-sm">
        <Icon name={hidden ? 'visibility_off' : 'schedule'} className="text-[20px] shrink-0 mt-0.5" />
        <div className="flex flex-col gap-gutter-xs">
          <p className="font-title text-title-md">{hidden ? 'Not in search results' : 'Not recently confirmed'}</p>
          <p className="font-body text-body-sm">
            {isOwner
              ? 'Confirm it is still available from My listings so people can find it again.'
              : hidden
                ? 'The owner has not confirmed this listing for a while, so it no longer shows in search. It may already be taken.'
                : 'The owner has not confirmed this listing recently. It may already be taken.'}
          </p>
        </div>
      </div>
      {isOwner ? (
        <Link to="/my-listings" className="press self-start min-h-[40px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface inline-flex items-center font-label text-label-md hover:border-light-primary">
          Go to My listings
        </Link>
      ) : (
        <button
          type="button"
          onClick={onAsk}
          disabled={asking}
          className="press self-start min-h-[40px] px-gutter-md rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface inline-flex items-center gap-gutter-xs font-label text-label-md hover:border-light-primary disabled:opacity-60"
        >
          <Icon name="help" className="text-[18px]" />
          {asking ? 'Sending…' : 'Ask the owner if it is still free'}
        </button>
      )}
    </section>
  );
}

/** "≈ L$4,750" beside a US$25 price (or the other way round), with the rate's date on hover. */
function ApproxPrice({ amountMinor, currency, rate }: { amountMinor: string | number | undefined; currency: string | undefined; rate: { rate: number; effectiveAt: string } }) {
  const minor = Number(amountMinor ?? 0);
  if (!minor || (currency !== 'USD' && currency !== 'LRD')) return null;
  const converted = currency === 'LRD' ? minor / rate.rate : minor * rate.rate;
  const other = currency === 'LRD' ? 'USD' : 'LRD';
  return (
    <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums" title={`MonKpa reference rate US$1 = L$${rate.rate} (${shortDate(rate.effectiveAt)}). The owner sets the real price.`}>
      ≈ {money(Math.round(converted / 100) * 100, other)}
    </span>
  );
}
