import { useEffect, type ReactNode } from 'react';
import { CompanyLinks, SocialLinks } from './FooterLinks';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon, type IconName } from './Icon';
import { useLowData } from './state';

/**
 * Page frame. On phones it is the 430 px column from the mockups with room for the fixed bar at
 * the bottom; from tablet width up the page uses the full window with a centred content width.
 */
export function Page({ children, bottom = 80 }: { children: ReactNode; bottom?: 0 | 80 | 92 | 96 }) {
  const pad = { 0: '', 80: 'pb-[80px]', 92: 'pb-[92px]', 96: 'pb-[96px]' }[bottom];
  return <div className={`min-h-screen flex flex-col w-full max-w-[430px] md:max-w-none mx-auto bg-light-surface ${pad} md:pb-0`}>{children}</div>;
}

/** Centred content width for tablet and desktop (1200 px, as in the desktop mockups). */
export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`w-full max-w-site mx-auto px-gutter-md md:px-gutter-lg ${className}`}>{children}</div>;
}

/** Low-data switch, as in the mockup header. */
export function LowDataSwitch({ long = false }: { long?: boolean }) {
  const { on, toggle } = useLowData();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      className={`press inline-flex items-center gap-gutter-xs min-h-[36px] md:min-h-[40px] px-gutter-sm md:px-gutter-md rounded border ${
        on
          ? 'bg-light-primary text-light-on-primary border-light-primary'
          : 'bg-light-surface-container-low text-light-on-surface-variant border-light-outline-variant hover:bg-light-surface-container'
      }`}
    >
      <Icon name="data_saver_on" className="text-[16px] md:text-[18px]" />
      <span className="font-label text-label-md">{long ? 'Low-data mode' : 'Low data'}</span>
    </button>
  );
}

/** Logo block: home_pin mark, MonKpa, Liberia. */
export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-gutter-sm group" aria-label="MonKpa home">
      <span className="w-9 h-9 md:w-10 md:h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:-rotate-6">
        <Icon name="home_pin" className="text-[20px] md:text-[22px]" />
      </span>
      <div className="flex flex-col">
        <span className="font-headline text-title-lg md:text-headline-md text-light-primary leading-none">MonKpa</span>
        <span className="font-body text-body-sm text-light-on-surface-variant leading-none mt-0.5">Liberia</span>
      </div>
    </Link>
  );
}

const DESKTOP_LINKS: Array<{ to: string; label: string; end?: boolean }> = [
  { to: '/', label: 'Home', end: true },
  { to: '/search', label: 'Find a place' },
  { to: '/saved', label: 'Saved' },
  { to: '/safety', label: 'Safety' },
];

/**
 * Site header. Phones: logo, low-data switch and account (mockup). Tablet and desktop: logo,
 * main links, low-data switch, "Post a listing" and account.
 */
export function TopBar() {
  const { user } = useAuth();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);
  const account = user ? '/account' : `/sign-in?next=${next}`;
  return (
    <header className="sticky top-0 z-30 bg-light-surface-container-lowest/95 backdrop-blur border-b border-light-outline-variant">
      <Container className="py-gutter-sm flex items-center justify-between gap-gutter-sm md:gap-gutter-lg">
        <div className="flex items-center gap-gutter-lg lg:gap-gutter-xl">
          <Brand />
          <nav aria-label="Main" className="hidden md:flex items-center gap-gutter-md lg:gap-gutter-lg whitespace-nowrap">
            {DESKTOP_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  `relative font-label text-label-lg py-gutter-xs transition-colors duration-150 after:absolute after:left-0 after:right-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-light-primary after:transition-transform after:duration-200 after:origin-left ${
                    isActive ? 'text-light-primary after:scale-x-100' : 'text-light-on-surface-variant hover:text-light-primary after:scale-x-0 hover:after:scale-x-100'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-gutter-sm">
          <span className="lg:hidden">
            <LowDataSwitch />
          </span>
          <span className="hidden lg:inline-flex">
            <LowDataSwitch long />
          </span>
          <Link
            to="/create-listing"
            className="press hidden md:inline-flex items-center gap-gutter-xs min-h-[40px] px-gutter-md rounded border border-light-primary text-light-primary hover:bg-light-primary hover:text-light-on-primary"
          >
            <Icon name="add_circle" className="text-[18px]" />
            <span className="font-label text-label-lg whitespace-nowrap">
              Post<span className="hidden lg:inline"> a listing</span>
            </span>
          </Link>
          <Link
            to={account}
            className="press inline-flex items-center gap-gutter-xs min-h-[36px] md:min-h-[40px] px-gutter-sm md:px-gutter-md rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container"
          >
            <Icon name="person" className="text-[16px] md:text-[18px]" />
            <span className="font-label text-label-md md:text-label-lg whitespace-nowrap">{user ? 'Account' : 'Sign in'}</span>
          </Link>
        </div>
      </Container>
    </header>
  );
}

/** Go back within the visit, or to a fallback page when the visit started here. */
export function useBack(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();
  return () => (location.key !== 'default' ? navigate(-1) : navigate(fallback));
}

/**
 * Header of an inner screen. Phones: back arrow and title (mockup). Tablet and desktop: the
 * site header, then a back link and the page title at the top of the content.
 */
export function BackHeader({
  title,
  fallback = '/',
  backLabel = 'Back',
  actions,
  titleAs = 'h1',
  titleClass = 'font-headline text-headline-md',
}: {
  title: string;
  fallback?: string;
  backLabel?: string;
  actions?: ReactNode;
  titleAs?: 'h1' | 'span';
  titleClass?: string;
}) {
  const back = useBack(fallback);
  const Title = titleAs;
  return (
    <>
      <header className="md:hidden sticky top-0 z-30 bg-light-surface-container-lowest/95 backdrop-blur border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm min-w-0">
          <button
            type="button"
            onClick={back}
            className="press w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low shrink-0"
            aria-label={backLabel}
          >
            <Icon name="arrow_back" className="text-[22px]" />
          </button>
          <Title className={`${titleClass} text-light-on-surface truncate`}>{title}</Title>
        </div>
        {actions}
      </header>
      <div className="hidden md:block">
        <TopBar />
        <Container className="pt-gutter-lg flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <button
              type="button"
              onClick={back}
              className="press w-10 h-10 rounded-full border border-light-outline-variant flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low shrink-0"
              aria-label={backLabel}
            >
              <Icon name="arrow_back" className="text-[20px]" />
            </button>
            {titleAs === 'h1' ? (
              <h1 className="font-headline text-headline-lg text-light-on-surface truncate">{title}</h1>
            ) : (
              <span className="font-label text-label-lg text-light-on-surface-variant">{title}</span>
            )}
          </div>
          {actions}
        </Container>
      </div>
    </>
  );
}

const TABS: Array<{
  to: string;
  label: string;
  icon: IconName;
  match: (path: string) => boolean;
}> = [
  { to: '/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  {
    to: '/search',
    label: 'Search',
    icon: 'search',
    match: (p) => p.startsWith('/search'),
  },
  {
    to: '/saved',
    label: 'Saved',
    icon: 'favorite',
    match: (p) => p.startsWith('/saved') || p.startsWith('/contacts'),
  },
  {
    to: '/create-listing',
    label: 'Post',
    icon: 'add_circle',
    match: (p) => p.startsWith('/create-listing') || p.startsWith('/my-listings'),
  },
  {
    to: '/account',
    label: 'Account',
    icon: 'person',
    match: (p) => p.startsWith('/account') || p.startsWith('/sign-in'),
  },
];

/** Fixed five-tab bar on phones; the current tab is filled. Hidden from tablet width up. */
export function BottomNav() {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="md:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest/95 backdrop-blur border-t border-light-outline-variant px-gutter-sm py-gutter-xs grid grid-cols-5 items-center"
    >
      {TABS.map((tab) => {
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? 'page' : undefined}
            className={`press relative flex flex-col items-center justify-center min-h-[48px] ${active ? 'text-light-primary' : 'text-light-on-surface-variant hover:text-light-primary'}`}
          >
            <span className={`absolute top-1 h-7 w-12 rounded-full transition-all duration-200 ${active ? 'bg-light-primary/10 scale-100' : 'scale-50 opacity-0'}`} aria-hidden="true" />
            <Icon name={tab.icon} filled={active} className="text-[22px] relative" />
            <span className="font-label text-label-sm relative">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Link to the feedback form, carrying the page the person was on. */
export function FeedbackLink({ className, label = 'Send feedback' }: { className: string; label?: string }) {
  const { pathname } = useLocation();
  return (
    <Link to={`/feedback?from=${encodeURIComponent(pathname)}`} className={className}>
      {label}
    </Link>
  );
}

/** Site footer on tablet and desktop. */
export function SiteFooter() {
  return (
    <>
      {/* Pushes the footer to the bottom of short pages */}
      <div aria-hidden="true" className="hidden md:block flex-1 min-h-[64px]" />
      <footer className="hidden md:block border-t border-light-outline-variant bg-light-surface-container-low">
        <Container className="py-gutter-xl grid grid-cols-5 gap-gutter-lg">
          <div className="col-span-2 flex flex-col gap-gutter-sm">
            <Brand />
            <p className="font-body text-body-md text-light-on-surface-variant max-w-sm">Find a room in the community you want, check when it was last confirmed, and call the owner yourself.</p>
            <SocialLinks className="pt-gutter-xs" />
          </div>
          <nav aria-label="Find" className="flex flex-col gap-gutter-xs">
            <span className="font-title text-title-md text-light-on-surface">Find</span>
            <Link to="/search?category=empty_single_room" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Empty rooms
            </Link>
            <Link to="/search?category=apartment" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Apartments
            </Link>
            <Link to="/search?category=hotel,guest_house" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Hotels and guest houses
            </Link>
            <Link to="/location?next=/search" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Browse by county
            </Link>
          </nav>
          <nav aria-label="Help" className="flex flex-col gap-gutter-xs">
            <span className="font-title text-title-md text-light-on-surface">Help</span>
            <Link to="/safety" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Safety Centre
            </Link>
            <Link to="/verification" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              What the badges mean
            </Link>
            <Link to="/create-listing" className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary">
              Post a listing
            </Link>
            <FeedbackLink className="font-body text-body-md text-light-on-surface-variant hover:text-light-primary" />
          </nav>
          <CompanyLinks className="flex flex-col gap-gutter-xs" linkClass="font-body text-body-md text-light-on-surface-variant hover:text-light-primary" />
        </Container>
        <Container className="py-gutter-sm border-t border-light-outline-variant font-body text-body-sm text-light-on-surface-variant">
          © {new Date().getFullYear()} MonKpa · Monrovia, Liberia
        </Container>
      </footer>
    </>
  );
}

/** Warning banner used on the home, room and safety screens. */
export function SafetyAlert({ children, title, link }: { children: ReactNode; title?: string; link?: boolean }) {
  return (
    <div role="note" className="flex items-start gap-gutter-sm p-gutter-md rounded-md bg-warning-container border border-warning/30 text-on-warning-container">
      <Icon name="shield" className="text-warning text-[22px] shrink-0" />
      <div className="flex flex-col gap-gutter-xs">
        {title && <span className="font-title text-title-md text-on-warning-container">{title}</span>}
        <span className="font-body text-body-sm md:text-body-md text-on-warning-container">{children}</span>
        {link && (
          <Link to="/safety" className="font-label text-label-md text-warning underline underline-offset-2 hover:no-underline mt-gutter-xs w-fit">
            Read the Safety Centre
          </Link>
        )}
      </div>
    </div>
  );
}

/** Loading, empty and error states in the mockup card style. */
export function StatusCard({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <section className="col-span-full animate-fade-up bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg md:p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
      <span className="w-14 h-14 rounded-full bg-light-surface-container-low flex items-center justify-center">
        <Icon name={icon} className="text-light-on-surface-variant text-[30px]" />
      </span>
      <h2 className="font-title text-title-md text-light-on-surface">{title}</h2>
      {children && <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant max-w-md">{children}</p>}
      {action}
    </section>
  );
}

/**
 * Dialog: slides up from the bottom on phones, fades in at the centre on larger screens.
 * Escape and a tap outside close it.
 */
export function Sheet({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-light-scrim/50 animate-fade-in flex items-end sm:items-center justify-center sm:p-gutter-md" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${wide ? 'sm:max-w-[560px]' : 'sm:max-w-[420px]'} max-h-[90vh] overflow-y-auto bg-light-surface-container-lowest rounded-t-lg sm:rounded-lg p-gutter-lg flex flex-col gap-gutter-md border border-light-outline-variant animate-sheet-up sm:animate-scale-in shadow-lift`}
      >
        <div className="flex items-center justify-between gap-gutter-sm">
          <h2 className="font-headline text-headline-md text-light-on-surface">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="press w-9 h-9 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
