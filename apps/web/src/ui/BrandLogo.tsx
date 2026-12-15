/**
 * MonKpa brand mark (brand identity board: two roof halves and an open door).
 * Colours: Deep Forest #012D1D (left roof, "Mon"), Fresh Green #006E2D (right roof, door, "Kpa").
 * The same shapes are in public/brand/*.svg for use outside the app.
 */
const LEFT = 'M225 1 0 217v354l193-106V318l193-164z';
const RIGHT = 'M547 1l225 216v354L579 465V318L386 154z';
const DOOR = 'M317 310l127-60v290l-127-59z';

const COLOURS = {
  colour: { left: '#012D1D', right: '#006E2D', mon: 'text-[#012D1D]', kpa: 'text-[#006E2D]' },
  white: { left: '#FFFFFF', right: '#FFFFFF', mon: 'text-white', kpa: 'text-white' },
} as const;

export type BrandTone = keyof typeof COLOURS;

/** The symbol alone. Width follows the height (772 x 571). */
export function BrandSymbol({ tone = 'colour', className = 'h-8' }: { tone?: BrandTone; className?: string }) {
  const c = COLOURS[tone];
  return (
    <svg viewBox="0 0 772 571" className={`${className} w-auto shrink-0`} aria-hidden="true" focusable="false" data-brand-symbol>
      <path fill={c.left} d={LEFT} />
      <path fill={c.right} d={RIGHT} />
      <path fill={c.right} d={DOOR} />
    </svg>
  );
}

/** "MonKpa" in Jost Bold, two colours as on the brand board. */
export function BrandWordmark({ tone = 'colour', className = 'text-title-lg' }: { tone?: BrandTone; className?: string }) {
  const c = COLOURS[tone];
  return (
    <span className={`font-headline font-bold leading-none tracking-[-0.01em] ${className}`} data-brand-wordmark>
      <span className={c.mon}>Mon</span>
      <span className={c.kpa}>Kpa</span>
    </span>
  );
}

/** Symbol and wordmark side by side (the primary logo). */
export function BrandLockup({ tone = 'colour', size = 'md' }: { tone?: BrandTone; size?: 'sm' | 'md' | 'lg' }) {
  const symbol = size === 'sm' ? 'h-6' : size === 'lg' ? 'h-9 md:h-10' : 'h-8 md:h-9';
  const text = size === 'sm' ? 'text-[20px]' : size === 'lg' ? 'text-[28px] md:text-[32px]' : 'text-[24px] md:text-[28px]';
  return (
    <span className="inline-flex items-center gap-2">
      <BrandSymbol tone={tone} className={symbol} />
      <BrandWordmark tone={tone} className={text} />
    </span>
  );
}
