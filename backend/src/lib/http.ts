import type { NextFunction, Request, Response } from 'express';

/** An error that maps directly to an HTTP response. Throw it from any handler. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (message: string) => new HttpError(409, message);

export const notFoundHandler = (req: Request, res: Response) => {
  res.status(404).json({ message: `Route ${req.method} ${req.path} not found` });
};

// Express 5 forwards rejected promises from async handlers here automatically.
export const errorHandler = (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message });
  }

  const e = err as { code?: string; type?: string; status?: number };
  if (e.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ message: 'A record with these values already exists' });
  }
  if (e.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Malformed JSON body' });
  }
  if (e.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body too large' });
  }

  console.error(err);
  return res.status(500).json({ message: 'Server error' });
};
