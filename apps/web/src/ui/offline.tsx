/**
 * Offline cache (feature.offline_cache; off at launch). When on, the service worker keeps the
 * app, recent searches and listings opened, and a banner says when the phone is offline. When
 * the switch goes off, the worker is told to stop and the cache is deleted.
 */
import { useEffect, useState } from 'react';
import { loadConfig, useFeature } from './pilot';
import { Icon } from './Icon';

export async function syncOfflineCache(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
  const config = await loadConfig();
  const on = config.features.includes('offline_cache');
  let registration = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!on && !registration) return false;
  if (!registration) registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  const urls = on
    ? ['/', ...performance.getEntriesByType('resource').map((entry) => entry.name).filter((url) => url.startsWith(`${location.origin}/assets/`) || url === `${location.origin}/icon.svg`).map((url) => url.slice(location.origin.length))]
    : [];
  worker?.postMessage({ type: 'offline-cache', on, urls });
  return on;
}

/** "You are offline" while the switch is on and the phone has no connection. */
export function OfflineBanner() {
  const on = useFeature('offline_cache');
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);
  useEffect(() => {
    void syncOfflineCache().catch(() => undefined);
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  if (!on || !offline) return null;
  return (
    <div role="status" data-offline-banner className="sticky top-0 z-50 w-full px-gutter-md py-gutter-xs bg-light-inverse-surface text-light-inverse-on-surface font-body text-body-sm flex items-center justify-center gap-gutter-xs">
      <Icon name="cloud_off" className="text-[18px]" /> You are offline. Showing searches and listings saved on this phone; they may be out of date.
    </div>
  );
}
