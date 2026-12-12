import { useEffect, useState } from 'react';
import { getConfig } from '../api';

export type Pilot = { id: string; name: string } | null;

// Undefined while loading; null when every county is open.
let cached: Pilot | undefined;
let pending: Promise<Pilot> | null = null;

/** Load the launch pilot county once per page load (Montserrado at launch). */
export function loadPilot(): Promise<Pilot> {
  if (cached !== undefined) return Promise.resolve(cached);
  pending ??= getConfig()
    .then((config) => (cached = config.pilotCounty))
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

/** The pilot county; undefined while it loads. */
export function usePilot(): Pilot | undefined {
  const [pilot, setPilot] = useState<Pilot | undefined>(cached);
  useEffect(() => {
    let live = true;
    loadPilot().then((value) => live && setPilot(value));
    return () => {
      live = false;
    };
  }, []);
  return pilot;
}
