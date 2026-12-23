import { NextResponse, type NextRequest } from 'next/server';
import type { Question } from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { ensureUserProfile } from '@/lib/server/profile';
import {
  cleanupStaleTempUploads,
  deleteTryoutQuestionImages,
  deleteUserAvatarByUrl,
} from '@/lib/server/storage';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';

export async function PATCH(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`profile:patch:${user.id}`, {
    limit: 15,
    windowMs: 5 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  if (!isRecord(body) || typeof body.full_name !== 'string') {
    return jsonError('Nama tidak valid.', 400);
  }

  const trimmedName = body.full_name.trim();
  if (trimmedName.length < 1) {
    return jsonError('Nama tidak boleh kosong.', 400);
  }
  if (trimmedName.length > 80) {
    return jsonError('Nama maksimal 80 karakter.', 400);
  }

  const admin = createAdminClient();
  const { profile, error: profileError } = await ensureUserProfile(admin, user);
  if (profileError || !profile) {
    return jsonError(profileError || 'Profil pengguna tidak ditemukan.', 500);
  }

  const { error: updateError } = await admin
    .from('profiles')
    .update({ full_name: trimmedName })
    .eq('id', user.id);

  if (updateError) {
    logError('api/profile', 'update failed', updateError, { userId: user.id });
    return jsonError('Gagal memperbarui nama profil.', 500);
  }

  // Keep auth user_metadata in sync (best-effort)
  await admin.auth.admin
    .updateUserById(user.id, {
      user_metadata: {
        ...user.user_metadata,
        full_name: trimmedName,
      },
    })
    .catch((err) => {
      console.warn('[api/profile] auth metadata sync failed:', err);
    });

  return NextResponse.json({
    profile: {
      ...profile,
      full_name: trimmedName,
    },
  });
}

/**
 * DELETE /api/profile
 * Permanently deletes the authenticated user's account, cascading all DB rows
 * and cleaning up all Supabase Storage assets (avatar, question images, temp uploads).
 */
export async function DELETE(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`profile:delete:${user.id}`, {
    limit: 5,
    windowMs: 15 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  const confirmText =
    isRecord(body) && typeof body.confirmText === 'string'
      ? body.confirmText.trim().toUpperCase()
      : '';
  if (confirmText !== 'HAPUS') {
    return jsonError('Ketik HAPUS untuk mengonfirmasi penghapusan akun.', 400);
  }

  const admin = createAdminClient();

  // Gather all storage assets to remove cleanly before deleting auth user
  const [{ data: profile }, { data: userTryouts }] = await Promise.all([
    admin
      .from('profiles')
      .select('avatar_url')
      .eq('id', user.id)
      .maybeSingle<{ avatar_url: string | null }>(),
    admin
      .from('tryouts')
      .select('id, questions')
      .eq('user_id', user.id),
  ]);

  const { error: deleteUserError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteUserError) {
    logError('api/profile', 'delete auth user failed', deleteUserError, {
      userId: user.id,
    });
    return jsonError(
      'Gagal menghapus akun. Silakan coba lagi atau hubungi dukungan.',
      500
    );
  }

  // Best-effort Storage cleanup (non-blocking if partial failure)
  await Promise.allSettled([
    deleteUserAvatarByUrl(admin, profile?.avatar_url),
    cleanupStaleTempUploads(admin, user.id, 0),
    ...((userTryouts ?? []) as Array<{ id: string; questions: Question[] }>).map(
      (t) =>
        deleteTryoutQuestionImages(
          admin,
          t.id,
          Array.isArray(t.questions) ? t.questions : []
        )
    ),
  ]);

  return NextResponse.json({ deleted: true });
}
