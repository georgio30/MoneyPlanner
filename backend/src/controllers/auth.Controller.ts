import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { HttpError, conflict } from '../lib/http.js';
import { body, currency, requiredString } from '../lib/validate.js';
import { sendMail } from '../lib/mailer.js';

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

// Sessions end 3 days after login, whatever happens in between.
export const SESSION_TTL_SECONDS = 3 * 24 * 60 * 60;

export function signToken(userId: number, tokenVersion: number): string {
  return jwt.sign({ userId, ver: tokenVersion }, process.env.JWT_SECRET as string, { expiresIn: SESSION_TTL_SECONDS, algorithm: 'HS256' });
}

export const login = async (req: Request, res: Response) => {
  const b = body(req);
  const email = typeof b.email === 'string' ? b.email.trim() : '';
  const password = typeof b.password === 'string' ? b.password : '';
  if (!email || !password) throw new HttpError(400, 'email and password are required');

  const [users] = await pool.query<RowDataPacket[]>(
    'SELECT id, name, email, password_hash, base_currency, token_version FROM users WHERE email = ?',
    [email],
  );
  const user = users[0];
  const match = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !match) throw new HttpError(401, 'Invalid credentials');

  return res.json({
    token: signToken(user.id, user.token_version),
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

export const RESET_TOKEN_TTL_MINUTES = 30;

export const hashResetToken = (token: string) => createHash('sha256').update(token).digest('hex');

function appUrl(): string {
  const url = process.env.APP_URL ?? (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',')[0] ?? '';
  return url.trim().replace(/\/+$/, '');
}

async function issuePasswordReset(email: string): Promise<void> {
  const [users] = await pool.query<RowDataPacket[]>('SELECT id, name FROM users WHERE email = ?', [email]);
  const user = users[0];
  if (!user) return;

  const token = randomBytes(32).toString('base64url');
  // A new link replaces any earlier one that hasn't been used yet.
  await pool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [user.id]);
  await pool.query(
    'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, NOW() + INTERVAL ? MINUTE)',
    [user.id, hashResetToken(token), RESET_TOKEN_TTL_MINUTES],
  );

  const link = `${appUrl()}/reset-password?token=${token}`;
  await sendMail({
    to: email,
    subject: 'Reset your Money Planner password',
    text:
      `Hi ${user.name},\n\nUse the link below to choose a new password. ` +
      `It expires in ${RESET_TOKEN_TTL_MINUTES} minutes and can only be used once.\n\n${link}\n\n` +
      `If you didn't ask for this, you can ignore this email.`,
  });
}

export const forgotPassword = async (req: Request, res: Response) => {
  const email = parseEmail(body(req));
  // Respond before doing the work: the same answer and timing whether or not
  // the account exists, so this endpoint can't be used to discover emails.
  issuePasswordReset(email).catch((err) => console.error('Password reset email failed:', err));
  return res.json({ message: 'If an account exists for that email, a reset link has been sent.' });
};

export const resetPassword = async (req: Request, res: Response) => {
  const b = body(req);
  const token = typeof b.token === 'string' ? b.token : '';
  if (!token) throw new HttpError(400, 'Reset token is required');
  const password = parseNewPassword(b);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Lock the row so the same link can't be redeemed twice concurrently.
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT id, user_id FROM password_resets
        WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
      [hashResetToken(token)],
    );
    const reset = rows[0];
    if (!reset) throw new HttpError(400, 'This reset link is invalid or has expired');

    await conn.query('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [passwordHash, reset.user_id]);
    await conn.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [reset.user_id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return res.json({ message: 'Your password has been reset. You can now log in.' });
};
