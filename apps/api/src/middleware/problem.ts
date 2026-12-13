import type { ErrorRequestHandler, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

// One error item per field, as the API contract requires: { field, code, message }.
export type ProblemFieldError = {
  field: string;
  code: string;
  message: string;
};

type ProblemExtras = {
  errors?: ProblemFieldError[];
  headers?: Record<string, string>;
  /** Extra members for the client (for example an account decision's reason and appeal window). */
  data?: Record<string, unknown>;
};

const TITLES: Record<number, string> = {
  400: 'Bad request',
  401: 'Sign-in required',
  402: 'Payment required',
  403: 'Not allowed',
  404: 'Not found',
  409: 'Conflict',
  410: 'Gone',
  412: 'Precondition failed',
  413: 'Request too large',
  422: 'Validation failed',
  423: 'Locked',
  429: 'Too many requests',
  500: 'Server error',
  503: 'Service unavailable',
  501: 'Not built yet',
};

/**
 * Sends an application/problem+json response.
 * Body: { type, title, status, code, detail, errors?, requestId } — the shape in the
 * Engineering tab's API conventions. `code` is a stable string clients can switch on.
 */
export function sendProblem(
  res: Response,
  status: number,
  code: string,
  detail: string,
  extras: ProblemExtras = {},
) {
  const requestId = String(res.locals.requestId ?? '');
  for (const [name, value] of Object.entries(extras.headers ?? {})) res.setHeader(name, value);
  res
    .status(status)
    .type('application/problem+json')
    .json({
      type: `https://monkpa.app/problems/${code}`,
      title: TITLES[status] ?? 'Error',
      status,
      code,
      detail,
      ...(extras.errors?.length ? { errors: extras.errors } : {}),
      ...(extras.data ?? {}),
      requestId,
    });
}

export const problemErrorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    return sendProblem(res, 422, 'validation_failed', 'Some fields are invalid.', {
      errors: error.issues.map((issue) => ({
        field: issue.path.join('.') || '(body)',
        code: issue.code,
        message: issue.message,
      })),
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return sendProblem(res, 409, 'conflict', 'A record with this value already exists.');
    }
    if (error.code === 'P2025') {
      return sendProblem(res, 404, 'not_found', 'The record does not exist.');
    }
    if (error.code === 'P2003') {
      return sendProblem(res, 422, 'validation_failed', 'A referenced record does not exist.');
    }
  }

  const transportError = error as { type?: string };
  if (transportError?.type === 'entity.parse.failed') {
    return sendProblem(res, 400, 'malformed_json', 'The request body is not valid JSON.');
  }
  if (transportError?.type === 'entity.too.large') {
    return sendProblem(res, 413, 'too_large', 'The request body is too large.');
  }
  // A missing development media file (express.static) is a 404, not a server error.
  if ((error as { status?: number })?.status === 404) {
    return sendProblem(res, 404, 'not_found', 'File not found.');
  }

  // Keep internal error details in server logs only; never expose stack traces.
  console.error({ requestId: res.locals.requestId, error });
  sendProblem(res, 500, 'server_error', 'An unexpected error occurred.');
};
