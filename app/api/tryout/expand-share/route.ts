import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  UUID_REGEX,
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { ensureUserProfile } from '@/lib/server/profile';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:expand-share:${user.id}`, {
    limit: 15,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  const tryoutId = isRecord(body) ? body.tryoutId : null;
  if (typeof tryoutId !== 'string' || !UUID_REGEX.test(tryoutId)) {
    return jsonError('tryoutId tidak valid.', 400);
  }

  const admin = createAdminClient();

  // Single atomic transaction first (fast path for 99.9% of provisioned users)
  let { data: maxSharedUsers, error } = await admin.rpc(
    'expand_tryout_share_capacity',
    { p_user_id: user.id, p_tryout_id: tryoutId }
  );

  // Only check auto-provisioning if INSUFFICIENT_CREDITS could have been caused by a missing legacy profile row
  if (error?.message?.includes('INSUFFICIENT_CREDITS')) {
    const { profile } = await ensureUserProfile(admin, user);
    if (profile && profile.credits >= 1) {
      const retry = await admin.rpc('expand_tryout_share_capacity', {
        p_user_id: user.id,
        p_tryout_id: tryoutId,
      });
      maxSharedUsers = retry.data;
      error = retry.error;
    }
  }

  if (error) {
    const message = error.message ?? '';
    if (message.includes('INSUFFICIENT_CREDITS')) {
      return jsonError('Kuota tidak cukup. Silakan beli kuota terlebih dahulu.', 402);
    }
    if (message.includes('TRYOUT_NOT_FOUND_OR_FORBIDDEN')) {
      return jsonError('Anda bukan pemilik tryout ini.', 403);
    }
    console.error('[expand-share] RPC failed:', error);
    return jsonError('Gagal menambah kapasitas share. Silakan coba lagi.', 500);
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('credits')
    .eq('id', user.id)
    .single<{ credits: number }>();

  return NextResponse.json({
    maxSharedUsers: Number(maxSharedUsers),
    remainingCredits: profile?.credits ?? 0,
  });
}
