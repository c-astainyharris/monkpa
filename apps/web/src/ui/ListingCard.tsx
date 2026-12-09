import { Link } from 'react-router-dom';
import type { Listing } from '../api';
import { Icon } from './Icon';
import { badgeOf, confirmedLabel, placeLine, priceLabel, roomChips } from './format';
import { useLowData, useSaved } from './state';

/** Photo area: the first photo, the low-data placeholder, or a "no photo yet" tile. */
export function ListingPhoto({ url, alt, compact = false }: { url?: string; alt: string; compact?: boolean }) {
  const { on: lowData } = useLowData();
  if (url && !lowData) return <img src={url} alt={alt} loading="lazy" decoding="async" className="w-full h-full object-cover" />;
  return (
    <div className="w-full h-full bg-light-surface-container-low flex flex-col items-center justify-center gap-gutter-xs text-light-on-surface-variant p-gutter-md">
      <Icon name="image_not_supported" className={compact ? 'text-[24px]' : 'text-[28px]'} />
      {!compact && <span className="font-body text-body-sm">{lowData ? 'Low-data mode · Photo hidden' : 'No photo yet'}</span>}
    </div>
  );
}

export function FavButton({ id, title }: { id: string; title: string }) {
  const saved = useSaved();
  const on = saved.isSaved(id);
  return (
    <button
      type="button"
      onClick={() => void saved.toggle(id)}
      aria-pressed={on}
      aria-label={on ? `Remove ${title} from favourites` : `Save ${title} to favourites`}
      className={`absolute top-gutter-sm right-gutter-sm w-10 h-10 rounded-full bg-light-surface-container-lowest/95 border border-light-outline-variant flex items-center justify-center ${
        on ? 'text-light-error' : 'text-light-on-surface'
      }`}
    >
      <Icon name="favorite" filled={on} className="text-[20px]" />
    </button>
  );
}

/** Listing card from the home and search mockups ("card-elevated"). */
export function ListingCard({ listing, linkLabel = 'View details', compact = false }: { listing: Listing; linkLabel?: string; compact?: boolean }) {
  const href = `/listing/${listing.id}`;
  const badge = badgeOf(listing.verificationLevel);
  const price = priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod);
  const chips = roomChips(listing, compact || linkLabel === 'View room');
  const photo = listing.media[0]?.url;

  if (compact) {
    return (
      <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-row">
        <Link to={href} className="w-28 shrink-0 bg-light-surface-container-high relative overflow-hidden" tabIndex={-1} aria-hidden="true">
          <ListingPhoto url={photo} alt={listing.title} compact />
        </Link>
        <div className="p-gutter-md flex-1 flex flex-col gap-gutter-xs min-w-0">
          <div className="flex items-baseline justify-between gap-gutter-sm">
            <span className="font-headline text-headline-md text-light-primary tabular-nums">{price}</span>
            {badge && <span className={`px-gutter-xs py-0.5 rounded-sm ${badge.className} font-label text-label-sm`}>{badge.label}</span>}
          </div>
          <Link to={href} className="font-title text-title-md text-light-on-surface hover:text-light-primary">
            {listing.title}
          </Link>
          <p className="font-body text-body-sm text-light-on-surface-variant">{placeLine(listing, false)}</p>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-gutter-xs pt-gutter-xs">
              {chips.map((chip) => (
                <span key={chip} className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant font-label text-label-md">
                  {chip}
                </span>
              ))}
            </div>
          )}
          <div className="pt-gutter-xs mt-gutter-xs border-t border-light-outline-variant flex items-center justify-between">
            <span className="font-body text-body-sm text-light-secondary">{confirmedLabel(listing.lastConfirmedAt)}</span>
            <Link to={href} className="font-label text-label-md text-light-primary">
              {linkLabel}
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden flex flex-col">
      <div className="relative h-48 bg-light-surface-container-high overflow-hidden">
        <Link to={href} className="block w-full h-full" tabIndex={-1} aria-hidden="true">
          <ListingPhoto url={photo} alt={listing.title} />
        </Link>
        {badge && (
          <span className={`absolute top-gutter-sm left-gutter-sm inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-sm ${badge.className}`}>
            <Icon name={badge.icon} className="text-[14px]" />
            <span className="font-label text-label-md">{badge.label}</span>
          </span>
        )}
        <FavButton id={listing.id} title={listing.title} />
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        <span className="font-headline text-headline-md text-light-primary tabular-nums">{price}</span>
        <Link to={href} className="font-title text-title-md text-light-on-surface hover:text-light-primary block">
          {listing.title}
        </Link>
        <p className="font-body text-body-sm text-light-on-surface-variant">{placeLine(listing)}</p>
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-gutter-xs pt-gutter-xs">
            {chips.map((chip) => (
              <span key={chip} className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface-variant font-label text-label-md">
                {chip}
              </span>
            ))}
          </div>
        )}
        <div className="pt-gutter-xs border-t border-light-outline-variant flex items-center justify-between gap-gutter-sm">
          <span className="font-body text-body-sm text-light-secondary">{confirmedLabel(listing.lastConfirmedAt)}</span>
          <Link to={href} className="font-label text-label-md text-light-primary">
            {linkLabel}
          </Link>
        </div>
      </div>
    </article>
  );
}
