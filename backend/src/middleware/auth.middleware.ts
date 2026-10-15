import type { Request, Response, NextFunction } from 'express';
import type { RowDataPacket } from 'mysql2';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';

export interface AuthRequest extends Request {
  userId?: number;
}

/** The authenticated user's id; only call from routes behind `authenticate`. */
export const uid = (req: AuthRequest): number => req.userId as number;

export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  const token = header.slice('Bearer '.length);
  const secret = process.env.JWT_SECRET as string;

  let payload: { userId?: unknown; ver?: unknown };
  try {
    // Pin the algorithm so a token can't pick a weaker one (e.g. "none").
    payload = jwt.verify(token, secret, { algorithms: ['HS256'] }) as typeof payload;
    if (typeof payload.userId !== 'number') throw new Error('Malformed token');
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }

  // A password change or reset bumps token_version, revoking every older token;
  // a deleted account revokes all of them. Tokens from before versioning count as 0.
  const [rows] = await pool.query<RowDataPacket[]>('SELECT token_version FROM users WHERE id = ?', [payload.userId]);
  if (!rows[0] || (payload.ver ?? 0) !== rows[0].token_version) {
    return res.status(401).json({ message: 'Your session has ended. Please log in again.' });
  }

  req.userId = payload.userId;
  next();
};
