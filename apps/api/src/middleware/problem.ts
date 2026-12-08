import type { ErrorRequestHandler, Response } from 'express';

type ProblemExtras = {
  errors?: unknown;
};

export function sendProblem(
  res: Response,
  status: number,
  code: string,
  detail: string,
  extras: ProblemExtras = {},
) {
  const requestId = String(res.locals.requestId ?? '');
  res
    .status(status)
    .type('application/problem+json')
    .json({
      type: `https://monkpa.app/problems/${code}`,
      title: code,
      status,
      detail,
      requestId,
      ...(extras.errors ? { errors: extras.errors } : {}),
    });
}

export const problemErrorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  _next,
) => {
  // Keep internal error details in server logs only; never expose stack traces.
  console.error({ requestId: res.locals.requestId, error });
  sendProblem(
    res,
    500,
    'server.error',
    'An unexpected error occurred.',
  );
};
