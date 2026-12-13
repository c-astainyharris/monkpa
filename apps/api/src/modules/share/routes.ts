/**
 * REQ-SEO-001: the shareable listing page at /l/{county}/{community}/{slug}-{id}.
 *
 * The web host sends /l/* here (Vite does it in development; see the README for production). The
 * answer is the web app's own index.html with the listing's preview tags in it, so the same
 * address works for people (the app starts and shows the listing) and for WhatsApp, Facebook
 * and search engines (they read the tags without running JavaScript). No phone number is ever
 * written into this HTML: the number still comes only from the signed-in reveal.
 */
import { readFile } from 'node:fs/promises';
import { Router, type Response } from 'express';
import { ListingStatus, type PrismaClient } from '@prisma/client';
import { asyncRoute } from '../../lib/http.js';
import { authConfig } from '../auth/config.js';
import { fallbackShell, idFromSlug, injectPage, listingMeta, listingPath, missingMeta, type PageMeta } from './page.js';

const LIVE: ListingStatus[] = [ListingStatus.active, ListingStatus.needs_confirmation];
const SHELL_TTL_MS = 5 * 60_000;

const webOrigin = () => (authConfig().webOrigins[0] ?? '').replace(/\/$/, '');

let shellCache: { html: string; at: number } | null = null;

/**
 * The web app's index.html: from WEB_INDEX_FILE (the built apps/web/dist/index.html) when set,
 * otherwise fetched from the web origin. Kept for five minutes; null when neither can be read.
 */
async function appShell(): Promise<string | null> {
  if (shellCache && Date.now() - shellCache.at < SHELL_TTL_MS) return shellCache.html;
  let html: string | null = null;
  try {
    if (process.env.WEB_INDEX_FILE) {
      html = await readFile(process.env.WEB_INDEX_FILE, 'utf8');
    } else if (webOrigin()) {
      const response = await fetch(`${webOrigin()}/index.html`, { signal: AbortSignal.timeout(3000), headers: { accept: 'text/html' } });
      if (response.ok) html = await response.text();
    }
  } catch {
    html = null;
  }
  // A page that is not the app (an error page, or this route answering itself) is not used.
  if (html && !/<div id="root">/.test(html)) html = null;
  if (html) shellCache = { html, at: Date.now() };
  return html ?? shellCache?.html ?? null;
}

/** Clears the cached index.html (tests). */
export const resetShellCache = () => {
  shellCache = null;
};

async function sendPage(res: Response, meta: PageMeta, appPath: string) {
  const shell = (await appShell()) ?? fallbackShell(`${webOrigin()}${appPath}`);
  res.status(meta.status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Previews are cached by WhatsApp anyway; five minutes keeps price changes reasonably fresh.
  res.setHeader('Cache-Control', meta.status === 200 ? 'public, max-age=300' : 'public, max-age=60');
  if (!meta.index) res.setHeader('X-Robots-Tag', 'noindex');
  res.send(injectPage(shell, meta));
}

export function shareRoutes(prisma: PrismaClient) {
  const router = Router();

  router.get(
    ['/l/:county/:community/:slug', '/l/:slug'],
    asyncRoute(async (req, res) => {
      const id = idFromSlug(String(req.params.slug ?? ''));
      if (!id) return sendPage(res, missingMeta(), '/search');

      const listing = await prisma.listing.findFirst({
        where: { id, deletedAt: null, status: { in: [...LIVE, ListingStatus.hidden] } },
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          priceAmountMinor: true,
          currency: true,
          pricePeriod: true,
          verificationLevel: true,
          category: { select: { label: true } },
          county: { select: { name: true } },
          district: { select: { name: true } },
          community: { select: { name: true } },
          media: { where: { kind: 'photo' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { secureUrl: true } },
        },
      });
      if (!listing) return sendPage(res, missingMeta(), '/search');

      const parts = {
        id: listing.id,
        title: listing.title,
        county: listing.county?.name,
        district: listing.district?.name,
        community: listing.community?.name,
      };
      // The words before the ID changed (new title or place) or were left out: send to the current address.
      const canonical = listingPath(parts);
      if (req.path.toLowerCase() !== canonical.toLowerCase()) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        return res.redirect(301, canonical);
      }

      // The badge shows only while its verification is approved and unexpired, as on the listing page.
      const verified =
        listing.verificationLevel === 'none'
          ? null
          : await prisma.verification.findFirst({
              where: { listingId: listing.id, level: listing.verificationLevel, status: 'approved', expiresAt: { gt: new Date() } },
              select: { level: true },
            });

      const hidden = listing.status === ListingStatus.hidden;
      const meta = listingMeta(
        {
          ...parts,
          description: listing.description,
          priceAmountMinor: listing.priceAmountMinor,
          currency: listing.currency,
          pricePeriod: listing.pricePeriod,
          badge: verified?.level ?? null,
          categoryName: listing.category?.label ?? null,
          photoUrl: listing.media[0]?.secureUrl ?? null,
        },
        webOrigin(),
        // Not confirmed for a while: still opens, but search engines are asked not to list it.
        hidden ? { index: false, note: 'May no longer be available' } : {},
      );
      return sendPage(res, meta, `/listing/${listing.id}`);
    }),
  );

  return router;
}
