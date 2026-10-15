import type { Request, Response } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { HttpError, conflict } from '../lib/http.js';
import { body, currency, requiredString } from '../lib/validate.js';

const BCRYPT_ROUNDS = 12;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 8;

// Compared against when the email doesn't exist, so a login for an unknown
// account takes as long as one with a wrong password (no user enumeration).
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', BCRYPT_ROUNDS);

function parseEmail(b: Record<string, unknown>): string {
  const email = requiredString(b, 'email', 255).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  return email;
}

export function parseNewPassword(b: Record<string, unknown>, key = 'password'): string {
  const password = b[key];
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  // bcrypt silently ignores everything after 72 bytes.
  if (Buffer.byteLength(password) > 72) throw new HttpError(400, 'Password is too long');
  return password;
}

export function signToken(userId: number): string {
  return jwt.sign({ userId }, process.env.JWT_SECRET as string, { expiresIn: '7d', algorithm: 'HS256' });
}

export const login = async (req: Request, res: Response) => {
  const b = body(req);
  const email = typeof b.email === 'string' ? b.email.trim() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!email || !password) throw new HttpError(400, 'email and password are required');

  const [users] = await pool.query<RowDataPacket[]>(
    'SELECT id, name, email, password_hash, base_currency FROM users WHERE email = ?',
    [email],
  );
  const user = users[0];
  const match = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !match) throw new HttpError(401, 'Invalid credentials');

  return res.json({
    token: signToken(user.id),
    user: { id: user.id, name: user.name, email: user.email, base_currency: user.base_currency },
  });
};

export const register = async (req: Request, res: Response) => {
  const b = body(req);
  const name = requiredString(b, 'name', 100);
  const email = parseEmail(b);
  const password = parseNewPassword(b);
  const baseCurrency = currency(b, 'base_currency', 'USD');

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const [result] = await pool.query<ResultSetHeader>(
      'INSERT INTO users (name, email, password_hash, base_currency) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, baseCurrency],
    );
    return res.status(201).json({ id: result.insertId, name, email });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('Email already exists');
    throw err;
  }
};
