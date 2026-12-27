import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { ensureAuthTables, getSql } from './db.js';

const scryptAsync = promisify(crypto.scrypt);
const SESSION_COOKIE_NAME = 'hoa_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SCRYPT_KEY_LENGTH = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt}$${Buffer.from(derived).toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;

  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  const expectedBuf = Buffer.from(hexHash, 'hex');
  const actualBuf = Buffer.from(derived);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function parseCookies(req) {
  const header = req?.headers?.cookie;
  const cookies = {};
  if (typeof header !== 'string' || !header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function getSessionToken(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token.length >= 20 ? token : null;
}

function isSecureCookie(req) {
  const proto = req?.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.includes('https');
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

export function setSessionCookie(req, res, token) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (isSecureCookie(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req, res) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (isSecureCookie(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export async function createSession(sql, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash}, ${userId}, ${expiresAt})
  `;
  return token;
}

export async function getSessionUser(req) {
  const token = getSessionToken(req);
  if (!token) return null;

  const sql = getSql();
  await ensureAuthTables(sql);
  const tokenHash = hashSessionToken(token);

  const rows = await sql`
    SELECT u.id, u.name, u.email, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > NOW()
    LIMIT 1
  `;

  if (!rows.length) return null;
  const user = rows[0];
  return {
    id: String(user.id),
    name: user.name,
    email: user.email,
    createdAt: user.created_at
  };
}

export async function deleteSessionByRequest(req) {
  const token = getSessionToken(req);
  if (!token) return;

  const sql = getSql();
  await ensureAuthTables(sql);
  const tokenHash = hashSessionToken(token);
  await sql`DELETE FROM sessions WHERE token_hash = ${tokenHash}`;
}
