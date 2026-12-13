/**
 * Promotions (feature.promotions; off at launch): buy a featured slot or a sponsored banner for
 * one listing's community; the strip and banner beside search; moderators review banners.
 * Always labelled and shown apart from the ranked results.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  ApiError,
  cancelPromotion,
  clickPromotion,
  createPromotion,
  decidePromotion,
  getPromotionQuote,
  getPromotionSlots,
  getPromotionsToReview,
  listMyPromotions,
  payPromotion,
  type Promotion,
  type PromotionQuote,
  type PromotionSlots,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { PayBox } from '../ui/PayBox';
import { BackHeader, Page, StatusCard } from '../ui/Shell';
import { priceLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const problem = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const STATUS: Record<Promotion['status'], string> = { pending_payment: 'Waiting for payment', pending_review: 'Being checked', active: 'Live', rejected: 'Not approved', ended: 'Ended', cancelled: 'Cancelled' };

/** Featured strip and banner for one community, shown above search results. */
export function PromotionStrip({ communityId }: { communityId: string }) {
  const on = useFeature('promotions');
  const [slots, setSlots] = useState<PromotionSlots | null>(null);
  useEffect(() => {
    if (on && communityId) getPromotionSlots(communityId).then(setSlots).catch(() => setSlots(null));
    else setSlots(null);
  }, [on, communityId]);
  if (!slots || (!slots.featured.length && !slots.banner)) return null;
  return (
    <section aria-label="Featured" className="col-span-full flex flex-col gap-gutter-xs" data-promotions>
      {slots.banner && (
        <Link to={`/listing/${slots.banner.listing.id}`} onClick={() => void clickPromotion(slots.banner!.promotionId).catch(() => undefined)} data-banner className="flex items-center gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low">
          <span className="px-gutter-xs py-0.5 rounded-sm bg-light-surface-container-high text-light-on-surface-variant font-label text-label-sm">{slots.banner.label}</span>
          <span className="font-body text-body-md text-light-on-surface flex-1">{slots.banner.text}</span>
          <Icon name="chevron_right" className="text-[20px] text-light-on-surface-variant" />
        </Link>
      )}
      {slots.featured.length > 0 && (
        <div className="flex gap-gutter-sm overflow-x-auto pb-1">
          {slots.featured.map((item) => (
            <Link key={item.promotionId} to={`/listing/${item.listing.id}`} onClick={() => void clickPromotion(item.promotionId).catch(() => undefined)} data-featured={item.listing.id} className="shrink-0 w-56 rounded-md border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden flex flex-col">
              <span className="relative h-28 bg-light-surface-container-high">
                {item.listing.coverUrl && <img src={item.listing.coverUrl} alt="" className="w-full h-full object-cover" />}
                <span className="absolute top-gutter-xs left-gutter-xs px-gutter-xs py-0.5 rounded-sm bg-light-surface-container-lowest/90 text-light-on-surface font-label text-label-sm">{item.label}</span>
              </span>
              <span className="p-gutter-xs flex flex-col">
                <span className="font-label text-label-md text-light-primary">{priceLabel(item.listing.priceAmountMinor, item.listing.currency, item.listing.pricePeriod)}</span>
                <span className="font-body text-body-sm text-light-on-surface truncate">{item.listing.title}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
      <p className="font-body text-body-sm text-light-on-surface-variant">Featured and sponsored places are paid. They do not change the order of the results below.</p>
    </section>
  );
}

/** Buy a featured slot or banner for one of my listings. */
export function PromotePage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const on = useFeature('promotions');
  const navigate = useNavigate();
  const toast = useToast();
  const [quote, setQuote] = useState<PromotionQuote | null>(null);
  const [kind, setKind] = useState<'featured' | 'banner'>('featured');
  const [days, setDays] = useState(7);
  const [text, setText] = useState('');
  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (user && on) getPromotionQuote(id).then(setQuote).catch((e) => setError(problem(e, 'This could not load.')));
  }, [user, on, id]);
  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/my-listings/${id}/promote`} replace />;
  const price = quote?.prices.find((row) => row.days === days);
  const create = async () => {
    setError('');
    try {
      setPromotion((await createPromotion({ kind, listingId: id, days, ...(kind === 'banner' ? { text } : {}) })).promotion);
    } catch (e) {
      setError(problem(e, 'Not saved.'));
    }
  };
  return (
    <Page bottom={0}>
      <BackHeader title="Promote" fallback="/my-listings" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {!on && <StatusCard icon="campaign" title="Promotions are not open yet" />}
        {quote && (
          <section className="p-gutter-md rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-gutter-xs" data-promo-quote>
            <h2 className="font-title text-title-lg">{quote.listing.title}</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">{quote.listing.community ?? 'No community chosen'}</p>
            {quote.community && !quote.community.open && <p role="alert" className="font-body text-body-md text-light-error">{quote.community.reason}</p>}
            {quote.community?.open && <p className="font-body text-body-sm">Featured slots free in this community: {quote.community.left}</p>}
            <p className="font-body text-body-sm text-light-on-surface-variant">Promotions are labelled “Featured” or “Sponsored” and shown above search results. They never change the order of results or your badge.</p>
          </section>
        )}
        {quote?.community?.open && !promotion && (
          <section className="flex flex-col gap-gutter-sm">
            <div className="grid grid-cols-2 gap-gutter-xs" role="radiogroup" aria-label="Kind">
              {(['featured', 'banner'] as const).map((key) => (
                <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => setKind(key)} className={`min-h-[48px] rounded border font-label text-label-md ${kind === key ? 'border-light-primary bg-light-primary-container text-light-on-primary-container' : 'border-light-outline'}`}>
                  {key === 'featured' ? 'Featured slot' : 'Sponsored banner'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-gutter-xs" role="radiogroup" aria-label="How long">
              {quote.prices.map((row) => (
                <button key={row.days} type="button" role="radio" aria-checked={days === row.days} onClick={() => setDays(row.days)} className={`min-h-[56px] rounded border font-label text-label-md flex flex-col items-center justify-center ${days === row.days ? 'border-light-primary bg-light-primary-container' : 'border-light-outline'}`}>
                  <span>{row.days} days</span>
                  <span className="font-body text-body-sm">{kind === 'featured' ? row.featured : row.banner}</span>
                </button>
              ))}
            </div>
            {kind === 'banner' && (
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Banner words (10–120 letters, no phone numbers or links)</span>
                <input name="bannerText" maxLength={120} value={text} onChange={(event) => setText(event.target.value)} className="min-h-[48px] px-gutter-sm rounded border border-light-outline font-body text-body-md" />
                <span className="font-body text-body-sm text-light-on-surface-variant">A moderator checks the words before the banner shows. If it is not approved, you get your money back.</span>
              </label>
            )}
            {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
            <button type="button" onClick={() => void create()} className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg">
              Continue to pay {price ? (kind === 'featured' ? price.featured : price.banner) : ''}
            </button>
          </section>
        )}
        {promotion && promotion.status === 'pending_payment' && (
          <section className="p-gutter-md rounded-md border border-light-outline-variant flex flex-col gap-gutter-sm">
            <h2 className="font-title text-title-md">Pay {promotion.amount.label}</h2>
            <PayBox
              amountLabel={promotion.amount.label}
              disabled={quote?.provider.available === false}
              start={async (phone) => (await payPromotion(promotion.id, phone)).payment}
              onPaid={() => {
                toast(promotion.kind === 'banner' ? 'Paid. A moderator checks the banner next.' : 'Paid. Your listing is featured now.');
                navigate('/promotions');
              }}
            />
          </section>
        )}
      </main>
    </Page>
  );
}

/** My promotions. */
export function MyPromotionsPage() {
  const { user, loading } = useAuth();
  const on = useFeature('promotions');
  const toast = useToast();
  const [items, setItems] = useState<Promotion[] | null>(null);
  const load = useCallback(() => listMyPromotions().then((result) => setItems(result.items)).catch(() => setItems([])), []);
  useEffect(() => {
    if (user && on) void load();
  }, [user, on, load]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/promotions" replace />;
  return (
    <Page bottom={0}>
      <BackHeader title="Promotions" fallback="/my-listings" />
      <main className="flex-1 w-full max-w-xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-xs">
        {!on && <StatusCard icon="campaign" title="Promotions are not open yet" />}
        {items?.length === 0 && <StatusCard icon="campaign" title="No promotions yet">Open a live listing in My listings and choose Promote.</StatusCard>}
        {items?.map((item) => (
          <article key={item.id} data-promotion={item.id} data-status={item.status} className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-1">
            <div className="flex justify-between gap-gutter-sm">
              <span className="font-label text-label-md">{item.kind === 'featured' ? 'Featured slot' : 'Sponsored banner'} · {item.listing?.title}</span>
              <span className="font-label text-label-sm text-light-on-surface-variant">{STATUS[item.status]}</span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {item.days} days · {item.amount.label}
              {item.endsAt ? ` · until ${new Date(item.endsAt).toLocaleDateString()}` : ''} · seen {item.impressions} times, opened {item.clicks}
            </span>
            {item.text && <span className="font-body text-body-sm">“{item.text}”</span>}
            {item.rejectReason && <span className="font-body text-body-sm text-light-error">{item.rejectReason}</span>}
            {item.status === 'pending_payment' && (
              <button type="button" onClick={() => void cancelPromotion(item.id).then(() => { toast('Cancelled'); void load(); })} className="self-start font-label text-label-md text-light-error min-h-[36px]">Cancel</button>
            )}
          </article>
        ))}
      </main>
    </Page>
  );
}

/** Banners waiting for a moderator. */
export function PromotionsReviewSection() {
  const on = useFeature('promotions');
  const toast = useToast();
  const [items, setItems] = useState<Promotion[] | null>(null);
  const load = useCallback(() => getPromotionsToReview().then((result) => setItems(result.items)).catch(() => setItems(null)), []);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  if (!on || items === null) return null;
  const decide = async (item: Promotion, outcome: 'approve' | 'reject') => {
    const reason = outcome === 'reject' ? window.prompt('Why is this banner not approved? The lister sees this and is refunded.') ?? '' : '';
    if (outcome === 'reject' && reason.trim().length < 3) return;
    try {
      await decidePromotion(item.id, outcome, reason.trim() || undefined);
      toast(outcome === 'approve' ? 'Banner live' : 'Banner rejected and refunded');
      void load();
    } catch (e) {
      toast(problem(e, 'Not saved.'));
    }
  };
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Banners to check">
      <div className="p-gutter-md border-b border-light-outline-variant">
        <h2 className="font-title text-title-lg">Sponsored banners to check</h2>
        <span className="font-body text-body-sm text-light-on-surface-variant">Paid banners show only after approval. Rejecting refunds the lister.</span>
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {items.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No banners waiting.</p>}
        {items.map((item) => (
          <article key={item.id} data-review-promotion={item.id} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-gutter-xs">
            <span className="font-body text-body-md">“{item.text}”</span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Links to <Link to={`/listing/${item.listing?.id}`} className="text-light-primary">{item.listing?.title}</Link> · {item.listing?.community} · {item.days} days · {item.amount.label}
            </span>
            <div className="flex gap-gutter-xs">
              <button type="button" onClick={() => void decide(item, 'approve')} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Approve</button>
              <button type="button" onClick={() => void decide(item, 'reject')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Reject and refund</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
