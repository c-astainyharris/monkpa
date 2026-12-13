import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { CategoryInfo, Listing } from '../api';
import { Icon } from './Icon';
import { badgeOf, confirmedLabel, placeLine, priceLabel } from './format';
import { cardFacts } from './listingTypes';
import { useLowData, useSaved } from './state';

/** Photo area: the photo (fading in when loaded), the low-data placeholder, or "no photo yet". */
export function ListingPhoto({ url, alt, compact = false, zoom = false }: { url?: string; alt: string; compact?: boolean; zoom?: boolean }) {
  const { on: lowData } = useLowData();
  const [loaded, setLoaded] = useState(false);
  if (url && !lowData) {
    return (
      <img
        src={url}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        className={`fade-img w-full h-full object-cover ${loaded ? 'loaded' : ''} ${zoom ? 'group-hover:scale-[1.03]' : ''}`}
      />
    );
  }
  return (
    <div className="w-full h-full bg-light-surface-container-low flex flex-col items-center justify-center gap-gutter-xs text-light-on-surface-variant p-gutter-md">
      <Icon name="image_not_supported" className={compact ? 'text-[24px]' : 'text-[28px]'} />
      {!compact && <span className="font-body text-body-sm">{lowData ? 'Photos hidden to save data' : 'No photo yet'}</span>}
    </div>
  );
}

export function FavButton({ id, title }: { id: string; title: string }) {
  const saved = useSaved();
  const on = saved.isSaved(id);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        void saved.toggle(id);
      }}
      aria-pressed={on}
      aria-label={on ? `Remove ${title} from saved` : `Save ${title}`}
      className={`press absolute top-gutter-sm right-gutter-sm w-10 h-10 rounded-full bg-light-surface-container-lowest/95 border border-light-outline-variant flex items-center justify-center hover:scale-105 ${
        on ? 'text-light-error' : 'text-light-on-surface'
      }`}
    >
      <Icon key={on ? 'on' : 'off'} name="favorite" filled={on} className={`text-[20px] ${on ? 'animate-pop' : ''}`} />
    </button>
  );
}

function Badge({ level }: { level: string | undefined }) {
  const badge = badgeOf(level);
  if (!badge) return null;
  return (
    <span className={`absolute top-gutter-sm left-gutter-sm inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${badge.className}`}>
      <Icon name={badge.icon} className="text-[14px]" />
      <span className="font-label text-label-md">{badge.label}</span>
    </span>
  );
}

function Facts({ facts }: { facts: string[] }) {
  if (!facts.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-gutter-xs pt-gutter-xs">
      {facts.map((fact) => (
        <span key={fact} className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant font-label text-label-md">
          {fact}
        </span>
      ))}
    </div>
  );
}

/**
 * Listing card from the home and search mockups. The short facts under the title depend on the
 * listing type: room type and water for rooms, bedrooms for houses, Wi-Fi for hotels, hours for
 * food places. `categories` comes from useCategories().
 */
export function ListingCard({
  listing,
  categories,
  linkLabel = 'View details',
  compact = false,
  index = 0,
}: {
  listing: Listing;
  categories?: CategoryInfo[] | null;
  linkLabel?: string;
  compact?: boolean;
  index?: number;
}) {
  const href = `/listing/${listing.id}`;
  const badge = badgeOf(listing.verificationLevel);
  const price = priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod);
  // Search in the other currency: the converted price, marked "≈" (REQ-CUR-001).
  const approx = listing.approxPrice ? `≈ ${priceLabel(listing.approxPrice.amountMinor, listing.approxPrice.currency, listing.pricePeriod)}` : null;
  const fields = categories?.find((item) => item.key === listing.categoryKey)?.fields ?? [];
  const facts = cardFacts(listing as unknown as Record<string, unknown>, listing.categoryKey, fields);
  const photo = listing.media[0]?.thumbUrl ?? listing.media[0]?.url;
  // Cards arrive one after another, quickly.
  const style = { animationDelay: `${Math.min(index, 8) * 40}ms` };

  if (compact) {
    return (
      <article style={style} className="group animate-fade-up card-hover bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-row">
        <Link to={href} className="w-28 md:w-40 shrink-0 bg-light-surface-container-high relative overflow-hidden" tabIndex={-1} aria-hidden="true">
          <ListingPhoto url={photo} alt={listing.title} compact zoom />
        </Link>
        <div className="p-gutter-md flex-1 flex flex-col gap-gutter-xs min-w-0">
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="flex flex-col">
              <span className="font-headline text-headline-md text-light-primary tabular-nums">{price}</span>
              {approx && <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">{approx}</span>}
            </span>
            {badge && <span className={`px-gutter-xs py-0.5 rounded-sm ${badge.className} font-label text-label-sm`}>{badge.label}</span>}
          </div>
          {(listing.paidPlacement || listing.featured) && <span data-paid-label className="self-start px-gutter-xs py-0.5 rounded-sm bg-light-surface-container-high text-light-on-surface-variant font-label text-label-sm">{listing.featured ? 'Featured' : 'Paid listing'}</span>}
          <Link to={href} className="font-title text-title-md text-light-on-surface hover:text-light-primary">
            {listing.title}
          </Link>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            {listing.category ? `${listing.category} · ` : ''}
            {placeLine(listing, false)}
          </p>
          <Facts facts={facts} />
          <div className="pt-gutter-xs mt-auto border-t border-light-outline-variant flex items-center justify-between">
            <span className="font-body text-body-sm text-light-secondary">{confirmedLabel(listing.lastConfirmedAt)}</span>
            <Link to={href} className="font-label text-label-md text-light-primary hover:underline">
              {linkLabel}
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article style={style} className="group animate-fade-up card-hover h-full bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
      <div className="relative h-48 md:h-52 bg-light-surface-container-high overflow-hidden">
        <Link to={href} className="block w-full h-full" tabIndex={-1} aria-hidden="true">
          <ListingPhoto url={photo} alt={listing.title} zoom />
        </Link>
        <Badge level={listing.verificationLevel} />
        <FavButton id={listing.id} title={listing.title} />
      </div>
      <div className="p-gutter-md flex-1 flex flex-col gap-gutter-sm">
        <span className="flex items-baseline flex-wrap gap-x-gutter-sm">
          <span className="font-headline text-headline-md text-light-primary tabular-nums">{price}</span>
          {approx && <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums" title="Converted with MonKpa's reference rate">{approx}</span>}
        </span>
        {(listing.paidPlacement || listing.featured) && <span data-paid-label className="self-start px-gutter-xs py-0.5 rounded-sm bg-light-surface-container-high text-light-on-surface-variant font-label text-label-sm">{listing.featured ? 'Featured' : 'Paid listing'}</span>}
        <Link to={href} className="font-title text-title-md text-light-on-surface hover:text-light-primary block">
          {listing.title}
        </Link>
        <p className="font-body text-body-sm text-light-on-surface-variant">
          {listing.category && listing.categoryKey !== 'empty_single_room' ? `${listing.category} · ` : ''}
          {placeLine(listing)}
        </p>
        <Facts facts={facts} />
        <div className="pt-gutter-xs mt-auto border-t border-light-outline-variant flex items-center justify-between gap-gutter-sm">
          <span className="font-body text-body-sm text-light-secondary">{confirmedLabel(listing.lastConfirmedAt)}</span>
          <Link to={href} className="font-label text-label-md text-light-primary hover:underline">
            {linkLabel}
          </Link>
        </div>
      </div>
    </article>
  );
}

/** Grey placeholder shaped like a listing card, shown while results load. */
export function ListingCardSkeleton({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex" aria-hidden="true">
        <div className="skeleton w-28 md:w-40 h-32 rounded-none" />
        <div className="flex-1 p-gutter-md flex flex-col gap-gutter-sm">
          <div className="skeleton h-5 w-24" />
          <div className="skeleton h-4 w-3/4" />
          <div className="skeleton h-3 w-1/2" />
        </div>
      </div>
    );
  }
  return (
    <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col" aria-hidden="true">
      <div className="skeleton h-48 md:h-52 rounded-none" />
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        <div className="skeleton h-6 w-28" />
        <div className="skeleton h-4 w-4/5" />
        <div className="skeleton h-3 w-1/2" />
        <div className="flex gap-gutter-xs">
          <div className="skeleton h-5 w-16" />
          <div className="skeleton h-5 w-20" />
        </div>
      </div>
    </div>
  );
}
