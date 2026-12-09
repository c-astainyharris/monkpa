import type { NextFunction, Request, Response } from 'express';

export const asyncRoute =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };

/** JSON-safe copy: BigInt as string, Prisma Decimal as its string form. */
export const jsonSafe = (value: any): any =>
  JSON.parse(JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)));

export const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** A query or path value that must be a UUID, or undefined when absent or malformed. */
export const uuidParam = (value: unknown): string | undefined => {
  const raw = text(value);
  return isUuid(raw) ? raw.toLowerCase() : undefined;
};

/** Prisma Decimal (or null) to a plain number (or null). */
export const num = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(String(value));
  return Number.isFinite(parsed) ? parsed : null;
};
