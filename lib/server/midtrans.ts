import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logError, logWarn } from './logger';

const FAILED_STATUSES = new Set(['cancel', 'deny', 'expire', 'failure']);

export function isMidtransProduction(): boolean {
  return process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION?.trim() === 'true';
}

export function getMidtransSnapUrl(): string {
  return isMidtransProduction()
    ? 'https://app.midtrans.com/snap/v1/transactions'
    : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
}

export function getMidtransStatusUrl(orderId: string): string {
  const host = isMidtransProduction()
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
  return `${host}/v2/${encodeURIComponent(orderId)}/status`;
}

export function getMidtransWebhookSecretKeys(): string[] {
  const keys = [
    process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim(),
    process.env.MIDTRANS_SERVER_KEY?.trim(),
  ].filter((key): key is string => Boolean(key));

  return Array.from(new Set(keys));
}

export function verifyMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureKey: string,
  serverKey: string
): boolean {
  if (!orderId || !statusCode || !grossAmount || !signatureKey || !serverKey) {
    return false;
  }

  const expected = crypto
    .createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signatureKey.toLowerCase(), 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyMidtransSignatureWithAnyKey(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureKey: string,
  secretKeys: readonly string[]
): boolean {
  if (secretKeys.length === 0) {
    return false;
  }

  let matched = false;
  for (const key of secretKeys) {
    if (
      verifyMidtransSignature(
        orderId,
        statusCode,
        grossAmount,
        signatureKey,
        key
      )
    ) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Parses Midtrans `gross_amount` (e.g. "25000.00" or 25000) into an exact integer IDR amount.
 */
export function parseMidtransGrossAmount(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const num = typeof raw === 'number' ? raw : Number(raw.trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = Math.round(num);
  if (Math.abs(num - rounded) > 0.001) return null;
  return rounded;
}

export function isMidtransPaidStatus(
  transactionStatus: string,
  fraudStatus?: string
): boolean {
  return (
    transactionStatus === 'settlement' ||
    (transactionStatus === 'capture' &&
      fraudStatus !== 'challenge' &&
      fraudStatus !== 'deny')
  );
}

export function isMidtransFailedStatus(transactionStatus: string): boolean {
  return FAILED_STATUSES.has(transactionStatus);
}

export type SettleResult =
  | { ok: true; outcome: 'credited'; credited: number; userId: string }
  | { ok: true; outcome: 'idempotent' }
  | { ok: false; outcome: 'amount_mismatch' | 'db_error' };

/**
 * Atomically transitions a `pending` transaction to `paid` (verifying `gross_amount`
 * matches the database record) and increments the user's credits via Postgres RPC.
 * Rolls back status to `pending` if crediting fails so retries remain safe.
 */
export async function settlePaidTransaction(
  admin: SupabaseClient,
  orderId: string,
  verifiedGrossAmount: number
): Promise<SettleResult> {
  // Check existing record first to distinguish amount mismatch from idempotent replay
  const { data: existing, error: fetchError } = await admin
    .from('transactions')
    .select('id, user_id, quota_amount, gross_amount, status')
    .eq('order_id', orderId)
    .maybeSingle<{
      id: string;
      user_id: string;
      quota_amount: number;
      gross_amount: number;
      status: string;
    }>();

  if (fetchError) {
    logError('midtrans/settle', 'fetch transaction failed', fetchError, { orderId });
    return { ok: false, outcome: 'db_error' };
  }

  if (!existing) {
    return { ok: true, outcome: 'idempotent' };
  }

  if (existing.gross_amount !== verifiedGrossAmount) {
    logWarn('midtrans/settle', 'gross_amount mismatch detected', {
      orderId,
      expected: existing.gross_amount,
      received: verifiedGrossAmount,
    });
    return { ok: false, outcome: 'amount_mismatch' };
  }

  if (existing.status !== 'pending') {
    return { ok: true, outcome: 'idempotent' };
  }

  // Atomic claim: only one concurrent caller can transition pending -> paid
  const { data: claimedTx, error: updateError } = await admin
    .from('transactions')
    .update({ status: 'paid' })
    .eq('id', existing.id)
    .eq('status', 'pending')
    .eq('gross_amount', verifiedGrossAmount)
    .select('id, user_id, quota_amount')
    .maybeSingle<{ id: string; user_id: string; quota_amount: number }>();

  if (updateError) {
    logError('midtrans/settle', 'claim transaction failed', updateError, { orderId });
    return { ok: false, outcome: 'db_error' };
  }

  if (!claimedTx) {
    return { ok: true, outcome: 'idempotent' };
  }

  const { error: creditError } = await admin.rpc('increment_credits', {
    p_user_id: claimedTx.user_id,
    p_amount: claimedTx.quota_amount,
  });

  if (creditError) {
    logError('midtrans/settle', 'increment_credits failed', creditError, {
      orderId,
      userId: claimedTx.user_id,
    });
    await admin
      .from('transactions')
      .update({ status: 'pending' })
      .eq('id', claimedTx.id);
    return { ok: false, outcome: 'db_error' };
  }

  return {
    ok: true,
    outcome: 'credited',
    credited: claimedTx.quota_amount,
    userId: claimedTx.user_id,
  };
}
