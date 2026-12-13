import { useEffect, useState } from 'react';
import { getConfig } from '../api';

export type Pilot = { id: string; name: string } | null;
type Config = { pilot: Pilot; features: string[]; links: Record<string, string> };

// Undefined while loading.
let cached: Config | undefined;
let pending: Promise<Config> | null = null;

/** Load the site settings once per page load: the pilot county and the switched-on features. */
export function loadConfig(): Promise<Config> {
  if (cached !== undefined) return Promise.resolve(cached);
  pending ??= getConfig()
    .then((config) => (cached = { pilot: config.pilotCounty, features: config.features ?? [], links: config.links ?? {} }))
    .catch(() => {
      pending = null;
      return { pilot: null, features: [], links: {} };
    });
  return pending;
}

/** Load the launch pilot county once per page load (Montserrado at launch). */
export const loadPilot = (): Promise<Pilot> => loadConfig().then((config) => config.pilot);

/** The pilot county; undefined while it loads. */
export function usePilot(): Pilot | undefined {
  const [pilot, setPilot] = useState<Pilot | undefined>(cached?.pilot);
  useEffect(() => {
    let live = true;
    loadConfig().then((value) => live && setPilot(value.pilot));
    return () => {
      live = false;
    };
  }, []);
  return pilot;
}

/**
 * Whether a switched-off feature (REQ-ADM-001) is on. False while loading and whenever the
 * server does not name it, so a feature's screens appear only after it is switched on.
 */
export function useFeature(name: string): boolean {
  const [on, setOn] = useState(Boolean(cached?.features.includes(name)));
  useEffect(() => {
    let live = true;
    loadConfig().then((value) => live && setOn(value.features.includes(name)));
    return () => {
      live = false;
    };
  }, [name]);
  return on;
}

/** Footer and social links set by the super admin (only the filled-in ones). */
export function useFooterLinks(): Record<string, string> {
  const [links, setLinks] = useState<Record<string, string>>(cached?.links ?? {});
  useEffect(() => {
    let live = true;
    loadConfig().then((value) => live && setLinks(value.links));
    return () => {
      live = false;
    };
  }, []);
  return links;
}
