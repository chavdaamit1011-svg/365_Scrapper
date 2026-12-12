/**
 * ==============================================================================
 * The screpper - Reusable OTP Generation & 60-Second Expiry Management
 * ==============================================================================
 * Handles:
 * 1. Generating 6-digit secure numerical OTP
 * 2. 60-second strict expiration window
 * 3. Rate limiting and attempt tracking
 * 4. Verification with detailed status codes
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { OtpRecord } from '@/types';
import { connectMongo } from './mongodb';

const OTP_CACHE_FILE = path.join(os.tmpdir(), 'the-screpper-otp-cache.json');

// In-memory OTP store shared across all Next.js route chunks (dev + production)
const globalForOtp = global as unknown as {
  otpStore?: Map<string, OtpRecord>;
};

export const otpStore = globalForOtp.otpStore || new Map<string, OtpRecord>();
globalForOtp.otpStore = otpStore;

function syncLoadOtpStore(): void {
  try {
    if (fs.existsSync(OTP_CACHE_FILE)) {
      const raw = fs.readFileSync(OTP_CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, OtpRecord>;
      const now = Date.now();
      for (const [k, v] of Object.entries(parsed)) {
        if (v && v.expiresAt > now) {
          otpStore.set(k, v);
        }
      }
    }
  } catch {}
}

function syncSaveOtpStore(): void {
  try {
    const now = Date.now();
    const obj: Record<string, OtpRecord> = {};
    for (const [k, v] of otpStore.entries()) {
      if (v && v.expiresAt > now) {
        obj[k] = v;
      }
    }
    fs.writeFileSync(OTP_CACHE_FILE, JSON.stringify(obj), 'utf-8');
  } catch {}
}

export const DEFAULT_OTP_EXPIRY_SECONDS = 60; // STRICT: 60 SECONDS

export interface GenerateOtpResult {
  code: string;
  expiresAt: number;
  remainingSeconds: number;
  maskedEmail: string;
}

export interface VerifyOtpResult {
  success: boolean;
  message: string;
  isExpired?: boolean;
  remainingSeconds?: number;
}

/**
 * Mask an email for safe UI display (e.g. j***e@example.com)
 */
export function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '***@***.com';
  const [local, domain] = email.split('@');
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  const visibleStart = local.slice(0, 2);
  const visibleEnd = local.slice(-1);
  return `${visibleStart}***${visibleEnd}@${domain}`;
}

/**
 * Generate a cryptographically secure 6-digit numeric OTP
 * Valid strictly for 60 seconds.
 */
export function createAndStoreOtp(
  userId: string,
  email: string,
  expirySeconds: number = DEFAULT_OTP_EXPIRY_SECONDS
): GenerateOtpResult {
  // Generate 6 digit numeric code
  const code = crypto.randomInt(100000, 999999).toString();
  const now = Date.now();
  const expiresAt = now + expirySeconds * 1000;

  const record: OtpRecord = {
    code,
    email: email.toLowerCase().trim(),
    userId,
    createdAt: now,
    expiresAt,
    verified: false,
    attempts: 0,
  };

  // Key by email to allow single active OTP per email
  otpStore.set(record.email, record);
  syncSaveOtpStore();

  return {
    code,
    expiresAt,
    remainingSeconds: expirySeconds,
    maskedEmail: maskEmail(email),
  };
}

/**
 * Verify user submitted OTP
 * Returns success or specific error (expired, invalid, too many attempts)
 */
export function verifySubmittedOtp(
  email: string,
  enteredCode: string
): VerifyOtpResult {
  syncLoadOtpStore();
  const cleanEmail = email.toLowerCase().trim();
  const cleanCode = enteredCode.trim();

  const record = otpStore.get(cleanEmail);

  if (!record) {
    return {
      success: false,
      message: 'No OTP request found. Please request a new OTP.',
    };
  }

  const now = Date.now();

  // Check 60-second expiration
  if (now > record.expiresAt) {
    otpStore.delete(cleanEmail); // Clear expired OTP
    syncSaveOtpStore();
    return {
      success: false,
      isExpired: true,
      message: 'OTP has expired (60-second validity ended). Please request a new one.',
    };
  }

  // Check max attempts
  if (record.attempts >= 5) {
    otpStore.delete(cleanEmail);
    syncSaveOtpStore();
    return {
      success: false,
      message: 'Too many incorrect attempts. Please request a new OTP.',
    };
  }

  record.attempts += 1;

  // Compare code
  if (record.code !== cleanCode) {
    syncSaveOtpStore();
    const remainingAttempts = 5 - record.attempts;
    return {
      success: false,
      message: `Invalid OTP code. ${remainingAttempts} attempts remaining.`,
    };
  }

  // Mark verified and clean up
  record.verified = true;
  otpStore.delete(cleanEmail);
  syncSaveOtpStore();

  return {
    success: true,
    message: 'OTP verified successfully.',
  };
}

/**
 * Check remaining seconds on an active OTP
 */
export function getOtpRemainingSeconds(email: string): number {
  const cleanEmail = email.toLowerCase().trim();
  const record = otpStore.get(cleanEmail);
  if (!record) return 0;

  const diffMs = record.expiresAt - Date.now();
  if (diffMs <= 0) {
    otpStore.delete(cleanEmail);
    return 0;
  }

  return Math.ceil(diffMs / 1000);
}

/**
 * MongoDB-backed OTP storage (shared across all workers, processes, and restarts)
 */
export async function createAndStoreOtpMongo(
  userId: string,
  email: string,
  expirySeconds: number = DEFAULT_OTP_EXPIRY_SECONDS
): Promise<GenerateOtpResult> {
  const res = createAndStoreOtp(userId, email, expirySeconds);
  const cleanEmail = email.toLowerCase().trim();
  const now = Date.now();
  try {
    const conn = await connectMongo();
    if (conn?.connection?.db) {
      await conn.connection.db.collection('otp_records').updateOne(
        { email: cleanEmail },
        {
          $set: {
            email: cleanEmail,
            userId,
            code: res.code,
            createdAt: now,
            expiresAt: res.expiresAt,
            attempts: 0,
            verified: false,
          },
        },
        { upsert: true }
      );
    }
  } catch (err: any) {
    console.warn('[OTP] Mongo store warning:', err?.message || err);
  }
  return res;
}

/**
 * MongoDB-backed OTP verification with in-memory fallback
 */
export async function verifySubmittedOtpMongo(
  email: string,
  enteredCode: string
): Promise<VerifyOtpResult> {
  const cleanEmail = email.toLowerCase().trim();
  const cleanCode = enteredCode.trim();

  try {
    const conn = await connectMongo();
    if (conn?.connection?.db) {
      const coll = conn.connection.db.collection('otp_records');
      const doc = await coll.findOne({ email: cleanEmail });
      if (doc) {
        const now = Date.now();
        if (now > Number(doc.expiresAt)) {
          await coll.deleteOne({ email: cleanEmail });
          return {
            success: false,
            isExpired: true,
            message: 'OTP has expired (60-second validity ended). Please request a new one.',
          };
        }
        if (Number(doc.attempts || 0) >= 5) {
          await coll.deleteOne({ email: cleanEmail });
          return {
            success: false,
            message: 'Too many incorrect attempts. Please request a new OTP.',
          };
        }
        if (String(doc.code) !== cleanCode) {
          const nextAttempts = Number(doc.attempts || 0) + 1;
          await coll.updateOne({ email: cleanEmail }, { $set: { attempts: nextAttempts } });
          return {
            success: false,
            message: `Invalid OTP code. ${5 - nextAttempts} attempts remaining.`,
          };
        }
        await coll.deleteOne({ email: cleanEmail });
        otpStore.delete(cleanEmail);
        syncSaveOtpStore();
        return { success: true, message: 'OTP verified successfully.' };
      }
    }
  } catch (err: any) {
    console.warn('[OTP] Mongo verify warning:', err?.message || err);
  }

  return verifySubmittedOtp(email, enteredCode);
}

