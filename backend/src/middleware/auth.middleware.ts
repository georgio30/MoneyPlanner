import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthRequest extends Request {
  userId?: number;
}

/** The authenticated user's id; only call from routes behind `authenticate`. */
export const uid = (req: AuthRequest): number => req.userId as number;

export const authenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  const token = header.slice('Bearer '.length);
  const secret = process.env.JWT_SECRET as string;

  try {
    // Pin the algorithm so a token can't pick a weaker one (e.g. "none").
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] }) as { userId?: unknown };
    if (typeof payload.userId !== 'number') throw new Error('Malformed token');
    req.userId = payload.userId;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};
