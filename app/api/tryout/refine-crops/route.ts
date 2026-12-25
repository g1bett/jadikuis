import { NextResponse, type NextRequest } from 'next/server';
import { MediaResolution, type Part } from '@google/genai';
import type { OptionKey } from '@/types/examify';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  verifySameOrigin,
} from '@/lib/server/http';
import {
  GEMINI_CROP_MODEL,
  getGeminiClient,
  isUnsupportedMediaResolutionError,
} from '@/lib/server/gemini';
import { detectImageMimeFromMagicBytes } from '@/lib/server/storage';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { parseAndNormalizeBox2D } from '@/lib/crop-geometry';
import {
  CROP_REFINE_RESPONSE_SCHEMA,
  CROP_REFINE_SYSTEM_PROMPT,
  normalizeCropRefineResponse,
  type CropRefineTarget,
} from '@/lib/server/crop-refine-ai';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_PAGE_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_TARGETS_PER_PAGE = 25;
const REFINE_TIMEOUT_MS = 22_000;
const VALID_OPTION_KEYS = new Set<OptionKey>(['A', 'B', 'C', 'D', 'E']);
const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Crop refine timeout after ${ms}ms`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function parseTargets(raw: unknown): CropRefineTarget[] {
  if (typeof raw !== 'string') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const targets: CropRefineTarget[] = [];
  const seenIds = new Set<string>();

  for (const entry of parsed.slice(0, MAX_TARGETS_PER_PAGE)) {
    if (!isRecord(entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim().slice(0, 48) : '';
    const questionNumber =
      typeof entry.questionNumber === 'number'
        ? Math.round(entry.questionNumber)
        : Number.NaN;
    const target = entry.target;
    const initialBox = parseAndNormalizeBox2D(entry.initialBox);

    if (
      !id ||
      seenIds.has(id) ||
      !Number.isInteger(questionNumber) ||
      questionNumber < 1 ||
      !initialBox
    ) {
      continue;
    }

    if (
      target !== 'question' &&
      !(typeof target === 'string' && VALID_OPTION_KEYS.has(target as OptionKey))
    ) {
      continue;
    }

    const questionSnippet =
      typeof entry.questionSnippet === 'string'
        ? entry.questionSnippet.trim().slice(0, 320)
        : '';
    const optionSnippet =
      typeof entry.optionSnippet === 'string'
        ? entry.optionSnippet.trim().slice(0, 140)
        : null;

    seenIds.add(id);
    targets.push({
      id,
      questionNumber,
      target: target as 'question' | OptionKey,
      questionSnippet,
      optionSnippet,
      initialBox,
    });
  }

  return targets;
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:refine-crops:${user.id}`, {
    limit: 45,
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

  const pageImageEntry = formData.get('pageImage');
  if (!(pageImageEntry instanceof File) || pageImageEntry.size === 0) {
    return jsonError('Gambar halaman tidak ditemukan.', 400);
  }
  if (pageImageEntry.size > MAX_PAGE_IMAGE_BYTES) {
    return jsonError('Ukuran gambar halaman terlalu besar (maks. 3 MB).', 400);
  }

  const targets = parseTargets(formData.get('targets'));
  if (targets.length === 0) {
    return jsonError('Daftar target crop tidak valid.', 400);
  }

  const buffer = Buffer.from(await pageImageEntry.arrayBuffer());
  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    return jsonError('Format gambar halaman tidak didukung.', 400);
  }

  const promptPayload = targets.map((t) => ({
    id: t.id,
    questionNumber: t.questionNumber,
    target: t.target === 'question' ? 'gambar_soal' : `gambar_opsi_${t.target}`,
    questionSnippet: t.questionSnippet,
    ...(t.optionSnippet ? { optionSnippet: t.optionSnippet } : {}),
    initialBox: t.initialBox,
  }));

  const parts: Part[] = [
    {
      inlineData: {
        data: buffer.toString('base64'),
        mimeType: detectedMime,
      },
    },
    {
      text: `Temukan dan sempurnakan koordinat crop [ymin, xmin, ymax, xmax] (skala 0..1000) pada gambar halaman ini untuk daftar target berikut:\n\n${JSON.stringify(promptPayload, null, 2)}`,
    },
  ];

  const ai = getGeminiClient();
  const validIds = new Set(targets.map((t) => t.id));

  const runModel = async (useHighMediaRes: boolean) => {
    const response = await withTimeout(
      ai.models.generateContent({
        model: GEMINI_CROP_MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: CROP_REFINE_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: CROP_REFINE_RESPONSE_SCHEMA,
          temperature: 0.0,
          maxOutputTokens: 4096,
          ...(useHighMediaRes
            ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH }
            : {}),
        },
      }),
      REFINE_TIMEOUT_MS
    );

    const text = response.text;
    if (!text) {
      throw new Error('Gemini returned empty refine-crops response.');
    }
    const parsed: unknown = JSON.parse(text);
    return normalizeCropRefineResponse(parsed, validIds);
  };

  try {
    let results;
    try {
      results = await runModel(true);
    } catch (err) {
      if (isUnsupportedMediaResolutionError(err)) {
        results = await runModel(false);
      } else {
        throw err;
      }
    }

    return NextResponse.json({ results });
  } catch (error) {
    logError('api/tryout/refine-crops', 'Visual crop refinement failed', error, {
      userId: user.id,
      targetCount: targets.length,
    });
    return jsonError('Gagal menyempurnakan koordinat crop.', 502);
  }
}
