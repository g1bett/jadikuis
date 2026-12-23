import { NextResponse, type NextRequest } from 'next/server';
import type { OptionKey, Question, Tryout } from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  UUID_REGEX,
  getAuthenticatedUser,
  isRecord,
  jsonError,
  verifySameOrigin,
} from '@/lib/server/http';
import {
  detectImageMimeFromMagicBytes,
  ensureQuestionImagesBucket,
  uploadQuestionImage,
} from '@/lib/server/storage';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

const VALID_OPTION_KEYS = new Set<OptionKey>(['A', 'B', 'C', 'D', 'E']);
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_SINGLE_CROP_BYTES = 3 * 1024 * 1024; // 3 MB per cropped diagram
const MAX_CROPS_PER_REQUEST = 60;

interface CropManifestItem {
  field: string;
  questionNumber: number;
  target: 'question' | OptionKey;
}

function parseManifest(raw: unknown): CropManifestItem[] {
  if (typeof raw !== 'string') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const items: CropManifestItem[] = [];
  for (const entry of parsed.slice(0, MAX_CROPS_PER_REQUEST)) {
    if (!isRecord(entry)) continue;
    const field = typeof entry.field === 'string' ? entry.field.trim() : '';
    const questionNumber =
      typeof entry.questionNumber === 'number'
        ? Math.round(entry.questionNumber)
        : NaN;
    const target = entry.target;

    if (!field || !Number.isInteger(questionNumber) || questionNumber < 1) {
      continue;
    }
    if (
      target !== 'question' &&
      !(typeof target === 'string' && VALID_OPTION_KEYS.has(target as OptionKey))
    ) {
      continue;
    }

    items.push({
      field,
      questionNumber,
      target: target as 'question' | OptionKey,
    });
  }

  return items;
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:upload-images:${user.id}`, {
    limit: 20,
    windowMs: 5 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError('Format request tidak valid.', 400);
  }

  const tryoutId = formData.get('tryoutId');
  if (typeof tryoutId !== 'string' || !UUID_REGEX.test(tryoutId)) {
    return jsonError('tryoutId tidak valid.', 400);
  }

  const manifest = parseManifest(formData.get('manifest'));
  if (manifest.length === 0) {
    return jsonError('Tidak ada gambar yang diunggah.', 400);
  }

  const admin = createAdminClient();

  // Only the tryout owner can attach cropped images
  const { data: tryout, error: fetchError } = await admin
    .from('tryouts')
    .select('*')
    .eq('id', tryoutId)
    .maybeSingle<Tryout>();

  if (fetchError) {
    console.error('[upload-images] fetch tryout failed:', fetchError);
    return jsonError('Gagal memuat tryout.', 500);
  }
  if (!tryout) {
    return jsonError('Tryout tidak ditemukan.', 404);
  }
  if (tryout.user_id !== user.id) {
    return jsonError('Anda tidak memiliki izin mengubah tryout ini.', 403);
  }

  // Pre-warm bucket check once, then upload cropped images in parallel batches of 6
  await ensureQuestionImagesBucket(admin);

  const UPLOAD_CONCURRENCY = 6;
  const uploadedBindings: Array<{
    questionNumber: number;
    target: 'question' | OptionKey;
    url: string;
  }> = [];

  for (let i = 0; i < manifest.length; i += UPLOAD_CONCURRENCY) {
    const chunk = manifest.slice(i, i + UPLOAD_CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (item) => {
        const fileEntry = formData.get(item.field);
        if (!(fileEntry instanceof File) || fileEntry.size === 0) return null;
        if (fileEntry.size > MAX_SINGLE_CROP_BYTES) return null;

        try {
          const buffer = Buffer.from(await fileEntry.arrayBuffer());
          const detectedMime = detectImageMimeFromMagicBytes(buffer);
          if (!detectedMime || !ALLOWED_IMAGE_TYPES.has(detectedMime)) {
            return null;
          }

          const url = await uploadQuestionImage(
            admin,
            buffer,
            detectedMime,
            `tryouts/${tryout.id}`
          );
          return {
            questionNumber: item.questionNumber,
            target: item.target,
            url,
          };
        } catch (err) {
          console.error(
            `[upload-images] failed for Q${item.questionNumber} (${item.target}):`,
            err
          );
          return null;
        }
      })
    );

    for (const binding of chunkResults) {
      if (binding) uploadedBindings.push(binding);
    }
  }

  if (uploadedBindings.length === 0) {
    return jsonError('Gagal mengunggah gambar ke penyimpanan.', 500);
  }

  const currentQuestions: Question[] = Array.isArray(tryout.questions)
    ? tryout.questions
    : [];

  const updatedQuestions: Question[] = currentQuestions.map((q) => {
    const bindingsForQ = uploadedBindings.filter(
      (b) => b.questionNumber === q.number
    );
    if (bindingsForQ.length === 0) return q;

    let nextImageUrl = q.image_url ?? null;
    const nextOptionImages = { ...(q.option_images ?? {}) };
    let hasOptionImage = Object.values(nextOptionImages).some(Boolean);

    for (const binding of bindingsForQ) {
      if (binding.target === 'question') {
        nextImageUrl = binding.url;
      } else {
        nextOptionImages[binding.target] = binding.url;
        hasOptionImage = true;
      }
    }

    return {
      ...q,
      ...(nextImageUrl ? { image_url: nextImageUrl } : {}),
      ...(hasOptionImage ? { option_images: nextOptionImages } : {}),
    };
  });

  const { data: updatedTryout, error: updateError } = await admin
    .from('tryouts')
    .update({ questions: updatedQuestions })
    .eq('id', tryout.id)
    .select('*')
    .single<Tryout>();

  if (updateError || !updatedTryout) {
    console.error('[upload-images] update tryout failed:', updateError);
    return jsonError('Gagal menyimpan URL gambar ke tryout.', 500);
  }

  return NextResponse.json({
    tryout: updatedTryout,
    uploadedCount: uploadedBindings.length,
  });
}
