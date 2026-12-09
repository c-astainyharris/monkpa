import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon, type IconName } from './Icon';
import { useLowData } from './state';

/**
 * The 430 px mobile column every mockup screen sits in. `bottom` is the space kept free for
 * the fixed bottom bar (80 px for the tab bar, 96 px for the contact bar).
 */
export function Page({ children, bottom = 80 }: { children: ReactNode; bottom?: 0 | 80 | 92 | 96 }) {
  const pad = { 0: '', 80: 'pb-[80px]', 92: 'pb-[92px]', 96: 'pb-[96px]' }[bottom];
  return <div className={`min-h-screen flex flex-col max-w-[430px] mx-auto bg-light-surface ${pad}`}>{children}</div>;
}

/** Low-data switch, as in the mockup header. */
export function LowDataSwitch() {
  const { on, toggle } = useLowData();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      className={`inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded border border-light-outline-variant transition-colors duration-state-change ${
        on ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
      }`}
    >
      <Icon name="data_saver_on" className="text-[16px]" />
      <span className="font-label text-label-md">Low data</span>
    </button>
  );
}

/** Logo block: home_pin mark, MonKpa, Liberia. */
export function Brand() {
  return (
    <Link to="/" className="flex items-center gap-gutter-sm" aria-label="MonKpa Home">
      <span className="w-9 h-9 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
        <Icon name="home_pin" className="text-[20px]" />
      </span>
      <div className="flex flex-col">
        <span className="font-headline text-title-lg text-light-primary leading-none">MonKpa</span>
        <span className="font-body text-body-sm text-light-on-surface-variant leading-none mt-0.5">Liberia</span>
      </div>
    </Link>
  );
}

/** Compact top navigation of the home and search screens. */
export function TopBar({ extra }: { extra?: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const next = encodeURIComponent(location.pathname + location.search);
  return (
    <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
      <Brand />
      <div className="flex items-center gap-gutter-sm">
        {extra}
        <LowDataSwitch />
        <Link
          to={user ? '/account' : `/sign-in?next=${next}`}
          className="inline-flex items-center gap-gutter-xs min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change"
        >
          <Icon name="person" className="text-[16px]" />
          <span className="font-label text-label-md">{user ? 'Account' : 'Sign in'}</span>
        </Link>
      </div>
    </header>
  );
}

/**
 * Contextual header: back arrow and a title. Back goes to the previous screen when there is
 * one in this visit, otherwise to `fallback`.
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
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(fallback);
  };
  const Title = titleAs;
  return (
    <header className="sticky top-0 z-30 bg-light-surface-container-lowest border-b border-light-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-gutter-sm">
      <div className="flex items-center gap-gutter-sm min-w-0">
        <button
          type="button"
          onClick={back}
          className="w-10 h-10 rounded-full flex items-center justify-center text-light-on-surface hover:bg-light-surface-container-low shrink-0"
          aria-label={backLabel}
        >
          <Icon name="arrow_back" className="text-[22px]" />
        </button>
        <Title className={`${titleClass} text-light-on-surface truncate`}>{title}</Title>
      </div>
      {actions}
    </header>
  );
}

const TABS: Array<{ to: string; label: string; icon: IconName; match: (path: string) => boolean }> = [
  { to: '/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  { to: '/search', label: 'Search', icon: 'search', match: (p) => p.startsWith('/search') },
  { to: '/saved', label: 'Saved', icon: 'favorite', match: (p) => p.startsWith('/saved') || p.startsWith('/contacts') },
  { to: '/create-listing', label: 'Post', icon: 'add_circle', match: (p) => p.startsWith('/create-listing') },
  { to: '/account', label: 'Account', icon: 'person', match: (p) => p.startsWith('/account') || p.startsWith('/sign-in') },
];

/** Fixed five-tab bar; the current tab is filled. */
export function BottomNav() {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 bg-light-surface-container-lowest border-t border-light-outline-variant px-gutter-sm py-gutter-xs grid grid-cols-5 items-center"
    >
      {TABS.map((tab) => {
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col items-center justify-center min-h-[48px] ${
              active ? 'text-light-primary' : 'text-light-on-surface-variant hover:text-light-primary'
            }`}
          >
            <Icon name={tab.icon} filled={active} className="text-[22px]" />
            <span className="font-label text-label-sm">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Warning banner used on the home, room and safety screens. */
export function SafetyAlert({ children, title, link }: { children: ReactNode; title?: string; link?: boolean }) {
  return (
    <div role="alert" className="flex items-start gap-gutter-sm p-gutter-md rounded-md bg-warning-container border border-warning/30 text-on-warning-container">
      <Icon name="shield" className="text-warning text-[22px] shrink-0" />
      <div className="flex flex-col gap-gutter-xs">
        {title && <span className="font-title text-title-md text-on-warning-container">{title}</span>}
        <span className="font-body text-body-sm text-on-warning-container">{children}</span>
        {link && (
          <Link to="/safety" className="font-label text-label-md text-warning underline mt-gutter-xs">
            Read Safety Centre
          </Link>
        )}
      </div>
    </div>
  );
}

/** Loading and error states in the mockup card style. */
export function StatusCard({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-lg text-center flex flex-col items-center gap-gutter-sm">
      <Icon name={icon} className="text-light-on-surface-variant text-[36px]" />
      <h2 className="font-title text-title-md text-light-on-surface">{title}</h2>
      {children && <p className="font-body text-body-sm text-light-on-surface-variant">{children}</p>}
      {action}
    </section>
  );
}
