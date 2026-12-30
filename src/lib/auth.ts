import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { db } from './db';
import { UserSummary } from '@/types';

export const SESSION_COOKIE_NAME = 'screpper_session';
// Persistent session until manual logout (400 days maxAge per browser cookie spec, 10 years JWT)
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 365 * 10; // 10 years
const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 400; // 400 days (browser maximum)

export interface SessionPayload {
  userId: string;
  username: string;
  email: string;
  role: 'admin' | 'user' | 'manager';
  iat: number;
  exp: number;
}

function getSecret(): string {
  return process.env.JWT_SECRET || 'the_scrapper_super_secret_jwt_key_2026_xyz';
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf-8');
}

export function signSessionToken(user: {
  id: string;
  username: string;
  email: string;
  role: 'admin' | 'user' | 'manager';
}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: SessionPayload = {
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const data = `${header}.${encodedPayload}`;
  const sig = toBase64Url(crypto.createHmac('sha256', getSecret()).update(data).digest());
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, encodedPayload, sig] = parts;
  const data = `${header}.${encodedPayload}`;
  const expectedSig = toBase64Url(crypto.createHmac('sha256', getSecret()).update(data).digest());

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(fromBase64Url(encodedPayload)) as SessionPayload;
    if (!payload.userId || !payload.exp) return null;
    if (Math.floor(Date.now() / 1000) >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req?: NextRequest | Request): string | null {
  if (req) {
    if ('cookies' in req && typeof req.cookies?.get === 'function') {
      const cookieVal = req.cookies.get(SESSION_COOKIE_NAME)?.value;
      if (cookieVal) return cookieVal;
    }
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    const rawCookie = req.headers.get('cookie') || '';
    const match = rawCookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return null;
}

export async function getAuthUser(req?: NextRequest | Request): Promise<UserSummary | null> {
  let token = extractTokenFromRequest(req);

  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get(SESSION_COOKIE_NAME)?.value || null;
    } catch {
      token = null;
    }
  }

  const payload = verifySessionToken(token);
  if (!payload) return null;

  const user = await db.findByIdAsync(payload.userId);
  if (!user || !user.isActive) return null;

  return {
    id: user.id,
    username: user.username,
    phoneNumber: user.phoneNumber,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

function isHttpsRequest(req?: NextRequest | Request): boolean {
  if (!req) return process.env.NODE_ENV === 'production';
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  if ('nextUrl' in req && req.nextUrl?.protocol) {
    return req.nextUrl.protocol === 'https:';
  }
  return req.url.startsWith('https://');
}

export function setSessionCookie(res: NextResponse, token: string, req?: NextRequest | Request): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/',
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse, req?: NextRequest | Request): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/',
    maxAge: 0,
  });
}

export const OTP_CHALLENGE_COOKIE = 'screpper_otp_challenge';

export function signOtpChallenge(email: string, code: string, expirySeconds: number = 60): string {
  const cleanEmail = email.toLowerCase().trim();
  const exp = Math.floor(Date.now() / 1000) + expirySeconds;
  const codeHash = crypto.createHash('sha256').update(`${cleanEmail}:${code.trim()}`).digest('hex');
  const payload = toBase64Url(JSON.stringify({ email: cleanEmail, codeHash, exp }));
  const sig = toBase64Url(crypto.createHmac('sha256', getSecret()).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyOtpChallenge(
  token: string | undefined | null,
  email: string,
  enteredCode: string
): { valid: boolean; expired?: boolean; reason?: string } {
  if (!token || !token.includes('.')) return { valid: false, reason: 'missing' };
  const [payload, sig] = token.split('.');
  const expectedSig = toBase64Url(crypto.createHmac('sha256', getSecret()).update(payload).digest());
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid_sig' };
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payload)) as { email: string; codeHash: string; exp: number };
    if (Math.floor(Date.now() / 1000) > parsed.exp) {
      return { valid: false, expired: true, reason: 'expired' };
    }
    const cleanEmail = email.toLowerCase().trim();
    if (parsed.email !== cleanEmail) return { valid: false, reason: 'email_mismatch' };
    const enteredHash = crypto.createHash('sha256').update(`${cleanEmail}:${enteredCode.trim()}`).digest('hex');
    if (parsed.codeHash !== enteredHash) return { valid: false, reason: 'wrong_code' };
    return { valid: true };
  } catch {
    return { valid: false, reason: 'parse_error' };
  }
}

export function buildUserScopeFilter(userId: string): Record<string, unknown> {
  if (userId === 'usr_fixed_jon') {
    return {
      $or: [{ userId }, { userId: { $exists: false } }, { userId: null }, { userId: '' }],
    };
  }
  return { userId };
}
