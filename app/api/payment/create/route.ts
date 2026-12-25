import { randomBytes } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import type { QuotaPackageType } from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { ensureUserProfile } from '@/lib/server/profile';
import { getMidtransSnapUrl } from '@/lib/server/midtrans';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';

interface ServerQuotaPackage {
  quota: number;
  amount: number;
  label: string;
}

// Strict server-side pricing table — never trust client-supplied prices.
const SERVER_PACKAGES: Record<QuotaPackageType, ServerQuotaPackage> = {
  '1_quota': { quota: 1, amount: 4000, label: '1 Kuota JadiKuis' },
  '10_quota': { quota: 10, amount: 25000, label: '10 Kuota JadiKuis' },
  '20_quota': { quota: 20, amount: 40000, label: '20 Kuota JadiKuis' },
};

// Small packages (Rp 4.000) stay on low-fee QRIS/e-wallet channels so fixed VA/OTC fees don't wipe out margin.
const SMALL_PACKAGE_ENABLED_PAYMENTS = [
  'other_qris',
  'gopay',
  'shopeepay',
  'dana',
] as const;

// Larger packages (Rp 25.000 & Rp 40.000) also allow active Virtual Accounts & OTC, while excluding Cards/PayLater.
const STANDARD_PACKAGE_ENABLED_PAYMENTS = [
  'other_qris',
  'gopay',
  'shopeepay',
  'dana',
  'bni_va',
  'bri_va',
  'echannel',
  'permata_va',
  'cimb_va',
  'bsi_va',
  'indomaret',
  'alfamart',
] as const;

function getEnabledPaymentsForPackage(packageType: QuotaPackageType): readonly string[] {
  return packageType === '1_quota'
    ? SMALL_PACKAGE_ENABLED_PAYMENTS
    : STANDARD_PACKAGE_ENABLED_PAYMENTS;
}

function isQuotaPackageType(value: unknown): value is QuotaPackageType {
  return typeof value === 'string' && value in SERVER_PACKAGES;
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  // 1. Auth & Rate Limit
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`payment:create:${user.id}`, {
    limit: 10,
    windowMs: 5 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(
      rl,
      'Terlalu banyak permintaan transaksi dalam waktu singkat. Silakan tunggu beberapa menit.'
    );
  }

  // 2. Validate packageType
  const body = await readJsonBody(request);
  const packageType = isRecord(body) ? body.packageType : null;
  if (!isQuotaPackageType(packageType)) {
    return jsonError('Paket kuota tidak valid.', 400);
  }

  const serverKey = process.env.MIDTRANS_SERVER_KEY;
  if (!serverKey) {
    console.error('[payment/create] Missing MIDTRANS_SERVER_KEY');
    return jsonError(
      'Konfigurasi pembayaran belum lengkap di server. Hubungi administrator.',
      500
    );
  }

  const pkg = SERVER_PACKAGES[packageType];
  const randomSuffix = randomBytes(2).toString('hex').toUpperCase();
  const orderId = `JADIKUIS-${user.id.slice(0, 6).toUpperCase()}-${Date.now()}-${randomSuffix}`;

  const admin = createAdminClient();

  // 3. Ensure profile exists & read customer details
  const { profile, error: profileError } = await ensureUserProfile(admin, user);
  if (profileError || !profile) {
    return jsonError(profileError || 'Profil pengguna tidak ditemukan.', 500);
  }

  const customerEmail = profile.email || user.email || 'user@jadikuis.id';
  const customerName =
    profile.full_name?.trim() || customerEmail.split('@')[0] || 'Pengguna JadiKuis';

  // 4. Insert pending transaction record
  const { error: insertError } = await admin.from('transactions').insert({
    order_id: orderId,
    user_id: user.id,
    quota_amount: pkg.quota,
    gross_amount: pkg.amount,
    status: 'pending',
  });

  if (insertError) {
    console.error('[payment/create] insert transaction failed:', insertError);
    return jsonError('Gagal membuat catatan transaksi.', 500);
  }

  // 5. Call Midtrans Snap API
  const authHeader = Buffer.from(`${serverKey}:`).toString('base64');

  try {
    const midtransRes = await fetch(getMidtransSnapUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Basic ${authHeader}`,
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: orderId,
          gross_amount: pkg.amount,
        },
        item_details: [
          {
            id: packageType,
            price: pkg.amount,
            quantity: 1,
            name: pkg.label,
          },
        ],
        customer_details: {
          first_name: customerName.slice(0, 50),
          email: customerEmail,
        },
        enabled_payments: getEnabledPaymentsForPackage(packageType),
      }),
    });

    const midtransData = await midtransRes.json().catch(() => null);

    if (!midtransRes.ok || !midtransData?.token) {
      console.error('[payment/create] Midtrans error:', midtransRes.status, midtransData);
      await admin
        .from('transactions')
        .update({ status: 'failed' })
        .eq('order_id', orderId);

      return jsonError(
        'Gagal terhubung ke gateway pembayaran Midtrans. Periksa konfigurasi atau coba lagi.',
        502
      );
    }

    return NextResponse.json({
      token: midtransData.token as string,
      redirectUrl:
        typeof midtransData.redirect_url === 'string'
          ? midtransData.redirect_url
          : null,
      orderId,
    });
  } catch (error) {
    logError('api/payment/create', 'Midtrans request failed', error, { orderId });
    await admin
      .from('transactions')
      .update({ status: 'failed' })
      .eq('order_id', orderId);

    return jsonError(
      'Terjadi kesalahan jaringan saat menghubungi Midtrans.',
      502
    );
  }
}
