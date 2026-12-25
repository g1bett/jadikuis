import { NextResponse, type NextRequest } from 'next/server';
import type { Transaction } from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import {
  getMidtransStatusUrl,
  isMidtransFailedStatus,
  isMidtransPaidStatus,
  parseMidtransGrossAmount,
  settlePaidTransaction,
} from '@/lib/server/midtrans';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';

/**
 * GET /api/payment/status
 * Returns the authenticated user's recent quota purchase transactions.
 */
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('transactions')
    .select('id, order_id, user_id, quota_amount, gross_amount, status, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    logError('api/payment/status', 'list transactions failed', error, {
      userId: user.id,
    });
    return jsonError('Gagal memuat riwayat transaksi.', 500);
  }

  return NextResponse.json({
    transactions: (data ?? []) as Transaction[],
  });
}

/**
 * POST /api/payment/status
 * Reconciles a pending transaction directly against Midtrans Core Status API
 * (works automatically in both Sandbox & Production via NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION).
 */
export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`payment:status:${user.id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  const orderId =
    isRecord(body) && typeof body.orderId === 'string'
      ? body.orderId.trim()
      : '';
  if (!orderId || orderId.length > 80) {
    return jsonError('orderId tidak valid.', 400);
  }

  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) {
    return jsonError('Konfigurasi Midtrans belum tersedia di server.', 500);
  }

  const admin = createAdminClient();
  const { data: tx, error: txError } = await admin
    .from('transactions')
    .select('id, order_id, user_id, quota_amount, gross_amount, status, created_at')
    .eq('order_id', orderId)
    .eq('user_id', user.id)
    .maybeSingle<Transaction>();

  if (txError) {
    logError('api/payment/status', 'fetch transaction failed', txError, { orderId });
    return jsonError('Gagal memeriksa transaksi.', 500);
  }
  if (!tx) {
    return jsonError('Transaksi tidak ditemukan.', 404);
  }

  // Already finalized locally — return immediately without hitting Midtrans
  if (tx.status !== 'pending') {
    const { data: profile } = await admin
      .from('profiles')
      .select('credits')
      .eq('id', user.id)
      .maybeSingle<{ credits: number }>();

    return NextResponse.json({
      orderId: tx.order_id,
      status: tx.status,
      credited: 0,
      remainingCredits: profile?.credits ?? null,
    });
  }

  const authHeader = Buffer.from(`${serverKey}:`).toString('base64');

  let midtransRes: Response;
  try {
    midtransRes = await fetch(getMidtransStatusUrl(orderId), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${authHeader}`,
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    logError('api/payment/status', 'Midtrans status request failed', error, {
      orderId,
    });
    return jsonError(
      'Gagal menghubungi Midtrans untuk mengecek status pembayaran.',
      502
    );
  }

  const midtransData = (await midtransRes.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;

  // Midtrans returns 404 or status_code "404" if user opened Snap popup but never picked a payment method
  const statusCodeStr = String(midtransData?.status_code ?? midtransRes.status);
  if (midtransRes.status === 404 || statusCodeStr === '404') {
    return NextResponse.json({
      orderId: tx.order_id,
      status: 'pending',
      midtransStatus: 'not_started',
      credited: 0,
      message:
        'Pembayaran belum dipilih atau belum diselesaikan di halaman Midtrans.',
    });
  }

  if (!midtransRes.ok || !midtransData) {
    return jsonError('Gagal membaca status pembayaran dari Midtrans.', 502);
  }

  const transactionStatus =
    typeof midtransData.transaction_status === 'string'
      ? midtransData.transaction_status
      : '';
  const fraudStatus =
    typeof midtransData.fraud_status === 'string'
      ? midtransData.fraud_status
      : undefined;

  let nextStatus: Transaction['status'] = tx.status;
  let credited = 0;

  if (isMidtransPaidStatus(transactionStatus, fraudStatus)) {
    const parsedGross = parseMidtransGrossAmount(midtransData.gross_amount);
    if (parsedGross === null || parsedGross !== tx.gross_amount) {
      return jsonError('Nominal pembayaran tidak cocok dengan pesanan.', 400);
    }

    const settle = await settlePaidTransaction(admin, orderId, parsedGross);
    if (!settle.ok) {
      return jsonError('Gagal memverifikasi & menambahkan kuota.', 500);
    }
    nextStatus = 'paid';
    if (settle.outcome === 'credited') {
      credited = settle.credited;
    }
  } else if (isMidtransFailedStatus(transactionStatus)) {
    await admin
      .from('transactions')
      .update({ status: 'failed' })
      .eq('id', tx.id)
      .eq('status', 'pending');
    nextStatus = 'failed';
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('credits')
    .eq('id', user.id)
    .maybeSingle<{ credits: number }>();

  return NextResponse.json({
    orderId: tx.order_id,
    status: nextStatus,
    midtransStatus: transactionStatus || 'pending',
    credited,
    remainingCredits: profile?.credits ?? null,
  });
}
