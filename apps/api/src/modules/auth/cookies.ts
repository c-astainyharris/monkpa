import type { Request, Response, CookieOptions } from 'express';
import { authConfig } from './config.js';

export const ACCESS_COOKIE = 'mk_at';
export const REFRESH_COOKIE = 'mk_rt';
export const CSRF_COOKIE = 'mk_csrf';

const API_PATH = '/api/v1';
const REFRESH_PATH = '/api/v1/auth';

export function readCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // Ignore a malformed value rather than failing the request.
    }
  }
  return out;
}

const base = (): CookieOptions => {
  const { cookieSecure, cookieDomain } = authConfig();
  return { secure: cookieSecure, sameSite: 'lax', ...(cookieDomain ? { domain: cookieDomain } : {}) };
};

/** Spec: 15-minute access token and 30-day refresh token in httpOnly, Secure, SameSite=Lax cookies. */
export function setSessionCookies(res: Response, accessToken: string, refreshToken: string) {
  const { accessTtlSeconds, refreshTtlDays } = authConfig();
  res.cookie(ACCESS_COOKIE, accessToken, { ...base(), httpOnly: true, path: API_PATH, maxAge: accessTtlSeconds * 1000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...base(), httpOnly: true, path: REFRESH_PATH, maxAge: refreshTtlDays * 86_400_000 });
}

export function clearSessionCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...base(), httpOnly: true, path: API_PATH });
  res.clearCookie(REFRESH_COOKIE, { ...base(), httpOnly: true, path: REFRESH_PATH });
}

/**
 * CSRF double-submit cookie. httpOnly on purpose: the web app learns the token from the JSON
 * body of GET /auth/csrf (works even when the API is on another subdomain) and sends it back in
 * X-CSRF-Token; the server compares the header with this cookie.
 */
export function setCsrfCookie(res: Response, token: string) {
  const { refreshTtlDays } = authConfig();
  res.cookie(CSRF_COOKIE, token, { ...base(), httpOnly: true, path: API_PATH, maxAge: refreshTtlDays * 86_400_000 });
}
