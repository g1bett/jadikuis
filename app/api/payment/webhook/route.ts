import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { isRecord, jsonError, readJsonBody } from '@/lib/server/http';
import {
  getMidtransWebhookSecretKeys,
  isMidtransFailedStatus,
  isMidtransPaidStatus,
  parseMidtransGrossAmount,
  settlePaidTransaction,
  verifyMidtransSignatureWithAnyKey,
} from '@/lib/server/midtrans';
import { logError, logWarn } from '@/lib/server/logger';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const webhookSecretKeys = getMidtransWebhookSecretKeys();
  if (webhookSecretKeys.length === 0) {
    logError(
      'api/payment/webhook',
      'Missing MIDTRANS_SIGNATURE_SECRET_KEY and MIDTRANS_SERVER_KEY'
    );
    return jsonError('Server misconfigured', 500);
  }

  const body = await readJsonBody(request);
  if (!isRecord(body)) {
    return jsonError('Invalid payload', 400);
  }

  const orderId = typeof body.order_id === 'string' ? body.order_id : '';
  const statusCode =
    typeof body.status_code === 'string'
      ? body.status_code
      : typeof body.status_code === 'number'
        ? String(body.status_code)
        : '';
  const grossAmount =
    typeof body.gross_amount === 'string'
      ? body.gross_amount
      : typeof body.gross_amount === 'number'
        ? String(body.gross_amount)
        : '';
  const signatureKey =
    typeof body.signature_key === 'string' ? body.signature_key : '';
  const transactionStatus =
    typeof body.transaction_status === 'string' ? body.transaction_status : '';
  const fraudStatus =
    typeof body.fraud_status === 'string' ? body.fraud_status : undefined;

  if (
    !orderId ||
    !statusCode ||
    !grossAmount ||
    !signatureKey ||
    !transactionStatus
  ) {
    return jsonError('Missing required Midtrans fields', 400);
  }

  // 1. Verify SHA-512 signature before touching the database
  if (
    !verifyMidtransSignatureWithAnyKey(
      orderId,
      statusCode,
      grossAmount,
      signatureKey,
      webhookSecretKeys
    )
  ) {
    logWarn('api/payment/webhook', 'Invalid Midtrans signature', { orderId });
    return jsonError('Invalid signature', 403);
  }

  const parsedGrossAmount = parseMidtransGrossAmount(grossAmount);
  if (parsedGrossAmount === null) {
    return jsonError('Invalid gross_amount', 400);
  }

  const admin = createAdminClient();

  // 2. Paid: verify gross_amount matches DB & atomically transition pending -> paid
  if (isMidtransPaidStatus(transactionStatus, fraudStatus)) {
    const settle = await settlePaidTransaction(admin, orderId, parsedGrossAmount);

    if (!settle.ok) {
      if (settle.outcome === 'amount_mismatch') {
        return jsonError('Gross amount mismatch', 400);
      }
      return jsonError('Failed to process payment', 500);
    }

    if (settle.outcome === 'idempotent') {
      return NextResponse.json({ received: true, idempotent: true });
    }

    return NextResponse.json({ received: true, credited: settle.credited });
  }

  // 3. Failed / Cancelled / Expired
  if (isMidtransFailedStatus(transactionStatus)) {
    const { error: failError } = await admin
      .from('transactions')
      .update({ status: 'failed' })
      .eq('order_id', orderId)
      .eq('status', 'pending');

    if (failError) {
      logError('api/payment/webhook', 'mark failed error', failError, { orderId });
      return jsonError('Database error', 500);
    }
  }

  return NextResponse.json({ received: true });
}
