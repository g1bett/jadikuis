import { NextResponse, type NextRequest } from 'next/server';
import type { Question } from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  UUID_REGEX,
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { ensureQuestionsSolvedAndCached } from '@/lib/server/tryout-solver';
import { needsAiSolution } from '@/lib/server/tryout-ai';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_NUMBERS_PER_REQUEST = 30;

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:solve:${user.id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  if (!isRecord(body)) {
    return jsonError('Body request tidak valid.', 400);
  }

  const { tryoutId, questionNumbers, metaOnly } = body;
  if (typeof tryoutId !== 'string' || !UUID_REGEX.test(tryoutId)) {
    return jsonError('tryoutId tidak valid.', 400);
  }
  const returnMetaOnly = metaOnly === true;

  let targetNumbers: number[] | undefined;
  if (Array.isArray(questionNumbers)) {
    const valid = [
      ...new Set(
        questionNumbers
          .map((n) => (typeof n === 'number' ? Math.round(n) : NaN))
          .filter((n) => Number.isInteger(n) && n >= 1)
      ),
    ].slice(0, MAX_NUMBERS_PER_REQUEST);

    if (valid.length === 0) {
      return jsonError('questionNumbers tidak valid.', 400);
    }
    targetNumbers = valid;
  }

  const admin = createAdminClient();

  // Fetch tryout & verify access (owner or has tryout_shares row)
  const { data: tryout, error: tryoutError } = await admin
    .from('tryouts')
    .select('id, user_id, questions')
    .eq('id', tryoutId)
    .maybeSingle<{ id: string; user_id: string; questions: Question[] }>();

  if (tryoutError) {
    console.error('[solve] fetch tryout failed:', tryoutError);
    return jsonError('Gagal memuat tryout.', 500);
  }
  if (!tryout) {
    return jsonError('Tryout tidak ditemukan.', 404);
  }

  if (tryout.user_id !== user.id) {
    const { data: share } = await admin
      .from('tryout_shares')
      .select('id')
      .eq('tryout_id', tryout.id)
      .eq('user_id', user.id)
      .maybeSingle<{ id: string }>();
    if (!share) {
      return jsonError('Anda tidak memiliki akses ke tryout ini.', 403);
    }
  }

  const currentQuestions = Array.isArray(tryout.questions)
    ? tryout.questions
    : [];

  try {
    const { questions: updatedQuestions, solvedCount } =
      await ensureQuestionsSolvedAndCached(
        admin,
        tryout.id,
        currentQuestions,
        targetNumbers
      );

    if (returnMetaOnly) {
      const solvedNumbers = updatedQuestions
        .filter((q) => !needsAiSolution(q))
        .map((q) => q.number);
      return NextResponse.json({
        solvedNumbers,
        solvedCount,
      });
    }

    const targetSet = targetNumbers ? new Set(targetNumbers) : null;
    const responseQuestions = targetSet
      ? updatedQuestions.filter((q) => targetSet.has(q.number))
      : updatedQuestions;

    return NextResponse.json({
      questions: responseQuestions,
      solvedCount,
    });
  } catch (error) {
    logError('api/tryout/solve', 'Gemini solver failed', error, { tryoutId });
    return jsonError(
      'AI gagal menyusun pembahasan soal ini. Silakan coba lagi.',
      502
    );
  }
}
