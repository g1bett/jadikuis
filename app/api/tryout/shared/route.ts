import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { normalizeShareCode } from '@/lib/server/share-code';
import { ensureUserProfile } from '@/lib/server/profile';
import { fetchTryoutMetaByShareCode } from '@/lib/server/tryout-summary';
import {
  checkRateLimit,
  getClientIp,
  rateLimitErrorResponse,
} from '@/lib/server/rate-limit';
import { logError, logWarn } from '@/lib/server/logger';

export const runtime = 'nodejs';

interface ClaimShareRow {
  status: 'not_found' | 'owner' | 'already_shared' | 'full' | 'claimed';
  shared_count: number;
  max_shared_users: number;
}

function capacityFullError(maxSharedUsers: number) {
  return jsonError(
    `Kuota akses untuk tryout ini sudah penuh (maksimal ${maxSharedUsers} orang). Minta pemilik tryout menambah kapasitas share.`,
    403,
    { maxSharedUsers }
  );
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  // 1. Auth
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  // 2. Two independent rate limits:
  //    - Strict per-user bucket (immune to X-Forwarded-For spoofing)
  //    - Per-IP bucket (throttles multi-account brute-force from one network)
  const clientIp = getClientIp(request);
  const [userRl, ipRl] = await Promise.all([
    checkRateLimit(`tryout:shared:user:${user.id}`, {
      limit: 15,
      windowMs: 60_000,
    }),
    checkRateLimit(`tryout:shared:ip:${clientIp}`, {
      limit: 30,
      windowMs: 60_000,
    }),
  ]);
  if (!userRl.allowed) {
    return rateLimitErrorResponse(
      userRl,
      'Terlalu banyak percobaan pencarian kode tryout. Silakan tunggu sebentar.'
    );
  }
  if (!ipRl.allowed) {
    return rateLimitErrorResponse(
      ipRl,
      'Terlalu banyak percobaan pencarian kode tryout dari jaringan ini. Silakan tunggu sebentar.'
    );
  }

  // 3. Validate input
  const body = await readJsonBody(request);
  const shareCode = normalizeShareCode(isRecord(body) ? body.shareCode : null);
  if (!shareCode) {
    return jsonError('Kode tryout harus 6 karakter huruf/angka.', 400);
  }

  const admin = createAdminClient();

  // 4. Server-side share_code lookup without transferring full `questions` JSONB
  const { tryout, error: lookupError } =
    await fetchTryoutMetaByShareCode(shareCode);

  if (lookupError) {
    logError('api/tryout/shared', 'lookup failed', lookupError);
    return jsonError('Gagal mencari tryout. Silakan coba lagi.', 500);
  }
  if (!tryout) {
    return jsonError('Kode tryout tidak ditemukan.', 404);
  }

  const isOwner = tryout.user_id === user.id;

  // Ensure profile exists before claiming share (FK tryout_shares.user_id -> profiles.id)
  if (!isOwner) {
    await ensureUserProfile(admin, user);
  }

  // 5. Preferred path: atomic Postgres RPC with row-level lock (`FOR UPDATE`)
  const { data: rpcRows, error: rpcError } = await admin.rpc(
    'claim_tryout_share',
    {
      p_tryout_id: tryout.id,
      p_user_id: user.id,
    }
  );

  if (!rpcError && Array.isArray(rpcRows) && rpcRows.length > 0) {
    const row = rpcRows[0] as ClaimShareRow;
    if (row.status === 'not_found') {
      return jsonError('Kode tryout tidak ditemukan.', 404);
    }
    if (row.status === 'full') {
      return capacityFullError(row.max_shared_users);
    }
    return NextResponse.json({
      id: tryout.id,
      title: tryout.title,
      share_code: tryout.share_code,
      questionCount: tryout.questionCount,
      max_shared_users: row.max_shared_users,
      sharedCount: row.shared_count,
      created_at: tryout.created_at,
      isOwner: row.status === 'owner',
    });
  }

  // Fallback path if `claim_tryout_share` RPC migration hasn't been applied yet
  if (rpcError) {
    logWarn(
      'api/tryout/shared',
      'claim_tryout_share RPC unavailable, using fallback',
      { code: rpcError.code, message: rpcError.message }
    );
  }

  if (isOwner) {
    const { count: sharedCount } = await admin
      .from('tryout_shares')
      .select('id', { count: 'exact', head: true })
      .eq('tryout_id', tryout.id);

    return NextResponse.json({
      id: tryout.id,
      title: tryout.title,
      share_code: tryout.share_code,
      questionCount: tryout.questionCount,
      max_shared_users: tryout.max_shared_users,
      sharedCount: sharedCount ?? 0,
      created_at: tryout.created_at,
      isOwner: true,
    });
  }

  const [
    { data: existingShare, error: existingError },
    { count: initialCount, error: countError },
  ] = await Promise.all([
    admin
      .from('tryout_shares')
      .select('id')
      .eq('tryout_id', tryout.id)
      .eq('user_id', user.id)
      .maybeSingle<{ id: string }>(),
    admin
      .from('tryout_shares')
      .select('id', { count: 'exact', head: true })
      .eq('tryout_id', tryout.id),
  ]);

  if (existingError || countError) {
    logError('api/tryout/shared', 'fallback verification failed', existingError ?? countError);
    return jsonError('Gagal memverifikasi kapasitas tryout.', 500);
  }

  let finalSharedCount = initialCount ?? 0;

  if (!existingShare) {
    if (finalSharedCount >= tryout.max_shared_users) {
      return capacityFullError(tryout.max_shared_users);
    }

    const { data: inserted, error: insertError } = await admin
      .from('tryout_shares')
      .insert({ tryout_id: tryout.id, user_id: user.id })
      .select('id')
      .single<{ id: string }>();

    if (insertError && insertError.code !== '23505') {
      logError('api/tryout/shared', 'insert share failed', insertError);
      return jsonError('Gagal menyimpan akses tryout.', 500);
    }

    if (inserted) {
      const { data: allowedRows, error: allowedError } = await admin
        .from('tryout_shares')
        .select('id')
        .eq('tryout_id', tryout.id)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(tryout.max_shared_users);

      if (allowedError) {
        finalSharedCount += 1;
      } else if (!allowedRows.some((row) => row.id === inserted.id)) {
        await admin.from('tryout_shares').delete().eq('id', inserted.id);
        return capacityFullError(tryout.max_shared_users);
      } else {
        finalSharedCount = allowedRows.length;
      }
    }
  }

  return NextResponse.json({
    id: tryout.id,
    title: tryout.title,
    share_code: tryout.share_code,
    questionCount: tryout.questionCount,
    max_shared_users: tryout.max_shared_users,
    sharedCount: finalSharedCount,
    created_at: tryout.created_at,
    isOwner: false,
  });
}
