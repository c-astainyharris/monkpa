import type { RequestHandler } from 'express';
import { sendProblem } from './problem.js';
import { authConfig } from '../modules/auth/config.js';
import { ACCESS_COOKIE, CSRF_COOKIE, readCookies, REFRESH_COOKIE } from '../modules/auth/cookies.js';
import { safeEqual } from '../modules/auth/crypto.js';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection (API conventions: "session cookies plus a CSRF double-submit token
 * (X-CSRF-Token) on every non-GET request"; threat model: "SameSite=Lax cookies plus
 * double-submit token; Origin check").
 *
 * 1. A state-changing request whose Origin is not the web app (or the API itself) is refused.
 *    This also stops a hostile site from signing a visitor in to another account.
 * 2. A state-changing request that carries session cookies must send X-CSRF-Token equal to the
 *    mk_csrf cookie. Requests without session cookies (curl with the dev header) are unaffected.
 */
export const csrfProtection: RequestHandler = (req, res, next) => {
  if (SAFE.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    const self = `${req.protocol}://${req.get('host')}`;
    if (origin !== self && !authConfig().webOrigins.includes(origin)) {
      return sendProblem(res, 403, 'forbidden', 'This request came from a site MonKpa does not trust.');
    }
  }

  const cookies = readCookies(req);
  if (cookies[ACCESS_COOKIE] || cookies[REFRESH_COOKIE]) {
    const header = req.get('x-csrf-token') ?? '';
    const cookie = cookies[CSRF_COOKIE] ?? '';
    if (!cookie || !header || !safeEqual(header, cookie)) {
      return sendProblem(res, 403, 'csrf_failed', 'Refresh the page and try again.');
    }
  }
  next();
};
