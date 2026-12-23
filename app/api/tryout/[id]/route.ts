import { NextResponse, type NextRequest } from 'next/server';
import type {
  OptionKey,
  Question,
  QuestionOptionImages,
  QuestionOptions,
  QuestionType,
  SubQuestion,
  Tryout,
} from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  UUID_REGEX,
  getAuthenticatedUser,
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import {
  deleteTryoutQuestionImages,
  isTrustedStorageImageUrl,
} from '@/lib/server/storage';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';

const MAX_TITLE_LENGTH = 120;
const MAX_QUESTIONS = 200;
const OPTION_KEYS: readonly OptionKey[] = ['A', 'B', 'C', 'D', 'E'];
const VALID_TYPES = new Set<QuestionType>([
  'single_choice',
  'multiple_choice',
  'short_answer',
]);

function asCleanString(value: unknown, maxLen = 10_000): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function asValidUrl(value: unknown): string | null {
  const str = asCleanString(value, 2000);
  if (!str || !isTrustedStorageImageUrl(str)) return null;
  return str;
}

function sanitizeOptions(raw: unknown): QuestionOptions | null {
  if (!isRecord(raw)) return null;
  const A = asCleanString(raw.A, 2000);
  const B = asCleanString(raw.B, 2000);
  const C = asCleanString(raw.C, 2000);
  const D = asCleanString(raw.D, 2000);
  if (!A || !B || !C || !D) return null;
  const E = asCleanString(raw.E, 2000);
  return E ? { A, B, C, D, E } : { A, B, C, D };
}

function sanitizeOptionImages(raw: unknown): QuestionOptionImages | null {
  if (!isRecord(raw)) return null;
  const out: QuestionOptionImages = {};
  let hasAny = false;
  for (const key of OPTION_KEYS) {
    const url = asValidUrl(raw[key]);
    if (url) {
      out[key] = url;
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}

function sanitizeSubQuestions(raw: unknown): SubQuestion[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const subs: SubQuestion[] = [];
  const seen = new Set<string>();

  for (const item of raw.slice(0, 20)) {
    if (!isRecord(item)) continue;
    const prompt = asCleanString(item.prompt, 4000);
    if (!prompt) continue;
    const rawLabel = asCleanString(item.label, 12)?.toLowerCase();
    const label = rawLabel || String.fromCharCode(97 + subs.length);
    if (seen.has(label)) continue;
    seen.add(label);

    subs.push({
      label,
      prompt,
      file_answer: asCleanString(item.file_answer, 2000),
      ai_answer: asCleanString(item.ai_answer, 2000) ?? '',
      ai_explanation: asCleanString(item.ai_explanation, 8000) ?? '',
    });
  }

  return subs.length > 0 ? subs : null;
}

function sanitizeAnswerForType(
  raw: unknown,
  type: QuestionType,
  allowedLetters: Set<string>,
  nullable: boolean
): string | string[] | null {
  if (raw === null || raw === undefined) {
    if (nullable) return null;
    return type === 'multiple_choice' ? [] : '';
  }

  if (type === 'single_choice') {
    const str = Array.isArray(raw)
      ? asCleanString(raw[0], 10)
      : asCleanString(raw, 10);
    const letter = str?.toUpperCase() ?? '';
    if (letter && allowedLetters.has(letter)) return letter;
    return nullable ? null : '';
  }

  if (type === 'multiple_choice') {
    const list = Array.isArray(raw)
      ? raw
      : typeof raw === 'string'
        ? raw.split(',')
        : [];
    const letters = [
      ...new Set(
        list
          .map((item) => (typeof item === 'string' ? item.trim().toUpperCase() : ''))
          .filter((letter) => allowedLetters.has(letter))
      ),
    ].sort();
    if (letters.length === 0) return nullable ? null : [];
    return letters;
  }

  const text = Array.isArray(raw)
    ? asCleanString(raw.join(', '), 2000)
    : asCleanString(raw, 2000);
  if (!text) return nullable ? null : '';
  return text;
}

function sanitizeQuestionsArray(raw: unknown): Question[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_QUESTIONS) {
    return null;
  }

  const sanitized: Question[] = [];

  for (const item of raw) {
    if (!isRecord(item)) return null;
    const questionText = asCleanString(item.question_text, 12_000);
    if (!questionText) return null;

    const type: QuestionType =
      typeof item.type === 'string' && VALID_TYPES.has(item.type as QuestionType)
        ? (item.type as QuestionType)
        : 'short_answer';

    const imageUrl = asValidUrl(item.image_url);
    const aiExplanation = asCleanString(item.ai_explanation, 15_000) ?? '';
    const number = sanitized.length + 1;

    if (type === 'short_answer') {
      const subQuestions = sanitizeSubQuestions(item.sub_questions);
      sanitized.push({
        number,
        type: 'short_answer',
        question_text: questionText,
        ...(imageUrl ? { image_url: imageUrl } : {}),
        options: null,
        ...(subQuestions ? { sub_questions: subQuestions } : {}),
        file_answer: sanitizeAnswerForType(
          item.file_answer,
          'short_answer',
          new Set(),
          true
        ),
        ai_answer:
          (sanitizeAnswerForType(
            item.ai_answer,
            'short_answer',
            new Set(),
            false
          ) as string) ?? '',
        ai_explanation: aiExplanation,
      });
      continue;
    }

    const options = sanitizeOptions(item.options);
    if (!options) return null;
    const allowedLetters = new Set(Object.keys(options));
    const optionImages = sanitizeOptionImages(item.option_images);

    sanitized.push({
      number,
      type,
      question_text: questionText,
      ...(imageUrl ? { image_url: imageUrl } : {}),
      options,
      ...(optionImages ? { option_images: optionImages } : {}),
      file_answer: sanitizeAnswerForType(
        item.file_answer,
        type,
        allowedLetters,
        true
      ),
      ai_answer:
        (sanitizeAnswerForType(
          item.ai_answer,
          type,
          allowedLetters,
          false
        ) as string | string[]) ?? (type === 'multiple_choice' ? [] : ''),
      ai_explanation: aiExplanation,
    });
  }

  return sanitized;
}

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PATCH /api/tryout/[id]
 * Owner-only server-side mutation for renaming a tryout and/or editing questions & answer keys.
 * Protected columns (`max_shared_users`, `share_code`, `user_id`) are never writable here.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:mutate:${user.id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return jsonError('ID tryout tidak valid.', 400);
  }

  const body = await readJsonBody(request);
  if (!isRecord(body)) {
    return jsonError('Body request tidak valid.', 400);
  }

  const updates: { title?: string; questions?: Question[] } = {};

  if ('title' in body) {
    const cleanTitle = asCleanString(body.title, MAX_TITLE_LENGTH);
    if (!cleanTitle) {
      return jsonError('Judul tryout tidak boleh kosong.', 400);
    }
    updates.title = cleanTitle;
  }

  if ('questions' in body) {
    const cleanQuestions = sanitizeQuestionsArray(body.questions);
    if (!cleanQuestions) {
      return jsonError(
        'Format daftar soal tidak valid. Pastikan setiap soal memiliki teks dan (untuk pilihan ganda) minimal opsi A–D.',
        400
      );
    }
    updates.questions = cleanQuestions;
  }

  if (!updates.title && !updates.questions) {
    return jsonError('Tidak ada perubahan yang dikirim.', 400);
  }

  const admin = createAdminClient();
  const { data: existing, error: fetchError } = await admin
    .from('tryouts')
    .select('id, user_id')
    .eq('id', id)
    .maybeSingle<{ id: string; user_id: string }>();

  if (fetchError) {
    logError('api/tryout/[id]', 'fetch tryout for PATCH failed', fetchError, { id });
    return jsonError('Gagal memuat data tryout.', 500);
  }
  if (!existing) {
    return jsonError('Tryout tidak ditemukan.', 404);
  }
  if (existing.user_id !== user.id) {
    return jsonError('Anda tidak memiliki izin mengubah tryout ini.', 403);
  }

  const { data: updated, error: updateError } = await admin
    .from('tryouts')
    .update(updates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id, user_id, title, share_code, max_shared_users, questions, created_at')
    .single<Tryout>();

  if (updateError || !updated) {
    logError('api/tryout/[id]', 'update tryout failed', updateError, { id });
    return jsonError('Gagal menyimpan perubahan tryout.', 500);
  }

  return NextResponse.json({ tryout: updated });
}

/**
 * DELETE /api/tryout/[id]
 * Owner-only deletion of a tryout + best-effort cleanup of its Supabase Storage images.
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:mutate:${user.id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return jsonError('ID tryout tidak valid.', 400);
  }

  const admin = createAdminClient();
  const { data: existing, error: fetchError } = await admin
    .from('tryouts')
    .select('id, user_id, questions')
    .eq('id', id)
    .maybeSingle<{ id: string; user_id: string; questions: Question[] }>();

  if (fetchError) {
    logError('api/tryout/[id]', 'fetch tryout for DELETE failed', fetchError, { id });
    return jsonError('Gagal memuat data tryout.', 500);
  }
  if (!existing) {
    return jsonError('Tryout tidak ditemukan.', 404);
  }
  if (existing.user_id !== user.id) {
    return jsonError('Anda tidak memiliki izin menghapus tryout ini.', 403);
  }

  const { error: deleteError } = await admin
    .from('tryouts')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (deleteError) {
    logError('api/tryout/[id]', 'delete tryout failed', deleteError, { id });
    return jsonError('Gagal menghapus tryout.', 500);
  }

  // Clean up associated diagram/option images so Supabase Storage never leaks
  const questions = Array.isArray(existing.questions) ? existing.questions : [];
  await deleteTryoutQuestionImages(admin, existing.id, questions);

  return NextResponse.json({ deleted: true });
}
