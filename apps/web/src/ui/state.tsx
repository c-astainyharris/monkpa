import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, getFavorites, removeFavorite, saveFavorite } from '../api';
import { useAuth } from '../auth';

// localStorage can throw (private mode, blocked storage); these never break the page.
function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Not saved; the setting still works for this visit.
  }
}

// ---------- Toast ----------

const ToastContext = createContext<(message: string) => void>(() => undefined);

/** One short message at a time above the bottom bar, as in the mockups. */
function ToastHost({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const timer = useRef<number>();
  const show = useCallback((text: string) => {
    setMessage(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(''), 2800);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-[84px] md:bottom-gutter-lg left-1/2 -translate-x-1/2 z-[60] max-w-[360px] w-[calc(100%-32px)] pointer-events-none"
      >
        {message && (
          <span key={message} className="block animate-fade-up bg-light-inverse-surface text-light-inverse-on-surface px-gutter-md py-gutter-sm rounded shadow-lift font-body text-body-sm">
            {message}
          </span>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ---------- Low-data mode ----------

type LowData = { on: boolean; toggle: () => void };
const LowDataContext = createContext<LowData>({ on: false, toggle: () => undefined });
const LOW_DATA_KEY = 'monkpa_low_data';

/**
 * Low-data mode hides photos everywhere. It starts on when the phone asks to save data
 * (Save-Data / Data Saver) and the user has not chosen otherwise; the choice is remembered.
 */
function LowDataHost({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [on, setOn] = useState(() => {
    const saved = readStore(LOW_DATA_KEY);
    if (saved !== null) return saved === '1';
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return Boolean(connection?.saveData);
  });
  const toggle = useCallback(() => {
    setOn((value) => {
      const next = !value;
      writeStore(LOW_DATA_KEY, next ? '1' : '0');
      toast(next ? 'Low-data mode on: photos hidden' : 'Low-data mode off');
      return next;
    });
  }, [toast]);
  const value = useMemo(() => ({ on, toggle }), [on, toggle]);
  return <LowDataContext.Provider value={value}>{children}</LowDataContext.Provider>;
}

export const useLowData = () => useContext(LowDataContext);

// ---------- Saved rooms ----------

type Saved = {
  ids: Set<string>;
  isSaved: (id: string) => boolean;
  toggle: (id: string) => Promise<void>;
  /** Save (true) or remove (false), whatever the heart shows now. */
  set: (id: string, on: boolean) => Promise<void>;
};
const SavedContext = createContext<Saved>({ ids: new Set(), isSaved: () => false, toggle: async () => undefined, set: async () => undefined });

/**
 * Which listings the signed-in user saved, so every heart on every card is right. A guest who
 * taps a heart goes to sign-in and comes back to the same page.
 */
function SavedHost({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [ids, setIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    if (!user) {
      setIds(new Set());
      return;
    }
    getFavorites()
      .then((items) => live && setIds(new Set(items.map((item) => item.listingId))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [user]);

  const set = useCallback(
    async (id: string, on: boolean) => {
      if (!user) {
        navigate(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`);
        return;
      }
      const wasSaved = !on;
      setIds((current) => {
        const next = new Set(current);
        if (wasSaved) next.delete(id);
        else next.add(id);
        return next;
      });
      try {
        if (wasSaved) await removeFavorite(id);
        else await saveFavorite(id);
        toast(wasSaved ? 'Removed from favourites' : 'Saved to favourites');
      } catch (error) {
        // Put the heart back as it was and say why.
        setIds((current) => {
          const next = new Set(current);
          if (wasSaved) next.add(id);
          else next.delete(id);
          return next;
        });
        toast(error instanceof ApiError ? error.message : 'Could not update your saved rooms.');
      }
    },
    [user, navigate, location, toast],
  );
  const toggle = useCallback((id: string) => set(id, !ids.has(id)), [ids, set]);

  const value = useMemo(() => ({ ids, isSaved: (id: string) => ids.has(id), toggle, set }), [ids, toggle, set]);
  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

export const useSaved = () => useContext(SavedContext);

// ---------- Search location (County › District › Community) ----------

export type SearchPlace = {
  countyId?: string;
  districtId?: string;
  communityId?: string;
  /** "Montserrado · Greater Monrovia (Any)" */
  label: string;
  /** Short form for buttons: "Greater Monrovia, Montserrado" */
  short: string;
};

const PLACE_KEY = 'monkpa_location';
const RECENT_KEY = 'monkpa_recent_locations';
export const ANY_PLACE: SearchPlace = { label: 'Anywhere in Liberia', short: 'Liberia' };

export function loadPlace(): SearchPlace {
  try {
    const saved = JSON.parse(readStore(PLACE_KEY) ?? 'null');
    if (saved && typeof saved.label === 'string') return saved as SearchPlace;
  } catch {
    // Ignore a damaged value.
  }
  return ANY_PLACE;
}

export function loadRecentPlaces(): SearchPlace[] {
  try {
    const saved = JSON.parse(readStore(RECENT_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((item) => item && typeof item.label === 'string').slice(0, 3) : [];
  } catch {
    return [];
  }
}

/** Remember the chosen place for the home and search screens, and keep the last three. */
export function storePlace(place: SearchPlace) {
  writeStore(PLACE_KEY, JSON.stringify(place));
  if (!place.countyId) return;
  const recent = loadRecentPlaces().filter((item) => item.label !== place.label);
  writeStore(RECENT_KEY, JSON.stringify([place, ...recent].slice(0, 3)));
}

/** Query string for a place: countyId, districtId, communityId. */
export function placeParams(place: SearchPlace): Record<string, string> {
  const params: Record<string, string> = {};
  if (place.countyId) params.countyId = place.countyId;
  if (place.districtId) params.districtId = place.districtId;
  if (place.communityId) params.communityId = place.communityId;
  return params;
}

export function AppState({ children }: { children: ReactNode }) {
  return (
    <ToastHost>
      <LowDataHost>
        <SavedHost>{children}</SavedHost>
      </LowDataHost>
    </ToastHost>
  );
}
