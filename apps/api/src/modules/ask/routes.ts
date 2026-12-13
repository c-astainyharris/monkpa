/**
 * AI search (feature.ai_search; off at launch): GET /search/ask?q= turns a plain question into
 * search filters with the built-in parser. Results then come from the ordinary search over real
 * listings; nothing is invented. While the switch is off this answers 404 (feature gate).
 */
import { Router } from 'express';
import type { PrismaClient } from '@prisma/client';
import { sendProblem } from '../../middleware/problem.js';
import { asyncRoute, text } from '../../lib/http.js';
import { aliasList } from '../locations/names.js';
import { parseQuestion, searchParamsFor, type Place } from './parser.js';

let cached: { at: number; places: Place[] } | null = null;

async function placesFor(prisma: PrismaClient): Promise<Place[]> {
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.places;
  const [communities, districts] = await Promise.all([
    prisma.community.findMany({ select: { id: true, name: true, aliases: true, districtId: true } }),
    prisma.district.findMany({ select: { id: true, name: true } }),
  ]);
  const places: Place[] = [
    ...communities.map((c) => ({ id: c.id, name: c.name, aliases: aliasList(c.aliases), kind: 'community' as const, districtId: c.districtId })),
    ...districts.map((d) => ({ id: d.id, name: d.name, aliases: [], kind: 'district' as const })),
  ];
  cached = { at: Date.now(), places };
  return places;
}

export function askRoutes(prisma: PrismaClient) {
  const router = Router();
  router.get(
    '/search/ask',
    asyncRoute(async (req, res) => {
      const q = text(req.query.q).trim().slice(0, 200);
      if (q.length < 3) return sendProblem(res, 422, 'validation_failed', 'Ask in a few words, for example “2 bedroom in Sinkor under $200”.');
      const { understood, labels, ignored } = parseQuestion(q, await placesFor(prisma));
      res.json({ question: q, understood, labels, ignored, params: searchParamsFor(understood), matched: labels.length > 0 });
    }),
  );
  return router;
}
