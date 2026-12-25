import { NextResponse, type NextRequest } from 'next/server';
import { MediaResolution, type Part } from '@google/genai';
import { PDFDocument } from 'pdf-lib';
import type {
  PendingImageCrop,
  Question,
  Tryout,
  TryoutPayload,
} from '@/types/examify';
import { createAdminClient } from '@/utils/supabase/admin';
import {
  getAuthenticatedUser,
  isRecord,
  jsonError,
  verifySameOrigin,
} from '@/lib/server/http';
import { ensureUserProfile } from '@/lib/server/profile';
import {
  GEMINI_MODEL,
  getGeminiClient,
  isUnsupportedMediaResolutionError,
} from '@/lib/server/gemini';
import { generateShareCode } from '@/lib/server/share-code';
import {
  TRYOUT_RESPONSE_SCHEMA,
  TRYOUT_SYSTEM_PROMPT,
  normalizeTryoutPayload,
} from '@/lib/server/tryout-ai';
import { resolveSliceAbsolutePage } from '@/lib/crop-geometry';
import { extractDocxWithImages } from '@/lib/server/docx-extractor';
import {
  deleteQuestionImagesByUrls,
  deleteTryoutUpload,
  detectImageMimeFromMagicBytes,
  downloadTryoutUpload,
  hasPdfMagicBytes,
  hasZipMagicBytes,
} from '@/lib/server/storage';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';
export const maxDuration = 300;

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_RAW_TEXT_LENGTH = 200_000;
const PDF_PAGES_PER_CHUNK = 12;
const TEXT_CHARS_PER_CHUNK = 25_000;
const CHUNK_RETRY_ATTEMPTS = 2;
const MAX_SHARE_CODE_ATTEMPTS = 5;

const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type UploadKind = {
  kind: 'image' | 'pdf' | 'docx';
  mimeType: string;
};

type ProgressCallback = (
  message: string,
  current?: number,
  total?: number
) => void;

function resolveUploadKind(fileName: string, mimeType: string): UploadKind | null {
  const mime = (mimeType || '').toLowerCase().trim();
  const name = (fileName || '').toLowerCase().trim();

  if (mime === 'image/jpeg' || name.endsWith('.jpg') || name.endsWith('.jpeg')) {
    return { kind: 'image', mimeType: 'image/jpeg' };
  }
  if (mime === 'image/png' || name.endsWith('.png')) {
    return { kind: 'image', mimeType: 'image/png' };
  }
  if (mime === 'image/webp' || name.endsWith('.webp')) {
    return { kind: 'image', mimeType: 'image/webp' };
  }
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return { kind: 'pdf', mimeType: 'application/pdf' };
  }
  if (mime === DOCX_MIME_TYPE || name.endsWith('.docx')) {
    return { kind: 'docx', mimeType: DOCX_MIME_TYPE };
  }
  return null;
}

/**
 * Uploads a buffer via Gemini Files API (no 33% base64 bloat) and waits until ACTIVE.
 * Caller is responsible for deleting `uploaded.name` in a `finally` block.
 */
async function uploadToGeminiFilesApi(
  buffer: Buffer,
  mimeType: string
): Promise<{ uri: string; name: string; mimeType: string }> {
  const ai = getGeminiClient();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  let uploaded = await ai.files.upload({
    file: blob,
    config: { mimeType },
  });

  // Poll briefly if Gemini is still processing a large PDF
  let pollAttempts = 0;
  while (uploaded.state === 'PROCESSING' && uploaded.name && pollAttempts < 30) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    uploaded = await ai.files.get({ name: uploaded.name });
    pollAttempts++;
  }

  if (uploaded.state === 'FAILED' || !uploaded.uri || !uploaded.name) {
    throw new Error(`Gemini Files API upload failed (state: ${String(uploaded.state)})`);
  }

  return {
    uri: uploaded.uri,
    name: uploaded.name,
    mimeType: uploaded.mimeType || mimeType,
  };
}

async function callGeminiExtraction(
  parts: Part[],
  label: string,
  options?: { highMediaResolution?: boolean }
): Promise<TryoutPayload> {
  const ai = getGeminiClient();
  let lastError: unknown = null;
  let useHighMediaRes = Boolean(options?.highMediaResolution);

  for (let attempt = 1; attempt <= CHUNK_RETRY_ATTEMPTS; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: TRYOUT_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: TRYOUT_RESPONSE_SCHEMA,
          temperature: 0.1,
          maxOutputTokens: 65536,
          ...(useHighMediaRes
            ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH }
            : {}),
        },
      });

      const finishReason = response.candidates?.[0]?.finishReason;
      const text = response.text;
      if (!text) {
        throw new Error(
          `Gemini returned empty response for ${label} (finishReason: ${String(finishReason)}).`
        );
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(
          `Gemini returned invalid JSON for ${label} (finishReason: ${String(finishReason)}).`
        );
      }

      return normalizeTryoutPayload(parsed);
    } catch (err) {
      lastError = err;
      if (useHighMediaRes && isUnsupportedMediaResolutionError(err)) {
        useHighMediaRes = false;
        console.warn(
          `[generate] ${label} retrying without mediaResolution:`,
          err
        );
        continue;
      }
      console.warn(
        `[generate] ${label} attempt ${attempt}/${CHUNK_RETRY_ATTEMPTS} failed:`,
        err
      );
      if (attempt < CHUNK_RETRY_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }

  throw lastError;
}

interface PdfSlice {
  buffer: Buffer;
  startPage: number; // 1-based original page
  endPage: number; // 1-based original page
  totalPages: number;
}

/**
 * Splits PDFs > 12 pages into clean, non-overlapping 12-page slices.
 * PDFs <= 12 pages stay as a single slice with zero re-encoding overhead.
 */
async function splitPdfCleanly(buffer: Buffer): Promise<PdfSlice[]> {
  let srcDoc: PDFDocument;
  try {
    srcDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch (err) {
    console.warn('[generate] pdf-lib could not parse PDF, sending as single file:', err);
    return [{ buffer, startPage: 1, endPage: 1, totalPages: 1 }];
  }

  const totalPages = srcDoc.getPageCount();
  if (totalPages <= PDF_PAGES_PER_CHUNK) {
    return [{ buffer, startPage: 1, endPage: totalPages, totalPages }];
  }

  const slices: PdfSlice[] = [];
  for (let startIdx = 0; startIdx < totalPages; startIdx += PDF_PAGES_PER_CHUNK) {
    const endIdx = Math.min(startIdx + PDF_PAGES_PER_CHUNK - 1, totalPages - 1);
    const pageIndices: number[] = [];
    for (let p = startIdx; p <= endIdx; p++) pageIndices.push(p);

    const sliceDoc = await PDFDocument.create();
    const copied = await sliceDoc.copyPages(srcDoc, pageIndices);
    for (const page of copied) sliceDoc.addPage(page);

    const bytes = await sliceDoc.save();
    slices.push({
      buffer: Buffer.from(bytes),
      startPage: startIdx + 1,
      endPage: endIdx + 1,
      totalPages,
    });
  }

  return slices;
}

/**
 * Splits very long plain text (> 25,000 chars) cleanly along question/paragraph boundaries.
 */
function splitLongTextCleanly(text: string): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (cleaned.length <= TEXT_CHARS_PER_CHUNK) return [cleaned];

  const slices: string[] = [];
  let cursor = 0;

  while (cursor < cleaned.length) {
    if (cleaned.length - cursor <= TEXT_CHARS_PER_CHUNK) {
      slices.push(cleaned.slice(cursor).trim());
      break;
    }

    const windowEnd = cursor + TEXT_CHARS_PER_CHUNK;
    const minBreak = cursor + Math.floor(TEXT_CHARS_PER_CHUNK * 0.6);
    const segment = cleaned.slice(minBreak, windowEnd);

    let breakOffset = -1;
    const qMatches = [...segment.matchAll(/\n(?=\s*(?:Soal\s+)?\d+[.)]\s)/gi)];
    if (qMatches.length > 0) {
      const last = qMatches[qMatches.length - 1];
      if (typeof last.index === 'number') breakOffset = minBreak + last.index;
    }
    if (breakOffset === -1) {
      const dbl = cleaned.lastIndexOf('\n\n', windowEnd);
      if (dbl >= minBreak) breakOffset = dbl;
    }
    if (breakOffset === -1) {
      const sgl = cleaned.lastIndexOf('\n', windowEnd);
      if (sgl >= minBreak) breakOffset = sgl;
    }
    if (breakOffset === -1) breakOffset = windowEnd;

    const piece = cleaned.slice(cursor, breakOffset).trim();
    if (piece) slices.push(piece);
    cursor = breakOffset;
    while (cursor < cleaned.length && cleaned[cursor] === '\n') cursor++;
  }

  return slices;
}

async function extractTryoutPipeline(
  fileBuffer: Buffer | null,
  uploadKind: UploadKind | null,
  rawText: string,
  docxExtractedText: string,
  onProgress: ProgressCallback
): Promise<TryoutPayload> {
  const ai = getGeminiClient();
  const allQuestions: Question[] = [];
  const allPendingCrops: PendingImageCrop[] = [];
  let suggestedTitle = '';

  const appendBatch = (
    batch: TryoutPayload,
    sliceMeta: { startPage: number; endPage: number; totalPages: number }
  ) => {
    if (!suggestedTitle && batch.questions.length > 0 && batch.suggested_title) {
      suggestedTitle = batch.suggested_title;
    }
    const questionOffset = allQuestions.length;
    for (const q of batch.questions) {
      allQuestions.push({
        ...q,
        number: allQuestions.length + 1,
      });
    }
    for (const crop of batch.pendingCrops ?? []) {
      const absolutePage = resolveSliceAbsolutePage(
        crop.page,
        sliceMeta.startPage,
        sliceMeta.endPage,
        sliceMeta.totalPages
      );
      if (!absolutePage) continue;
      allPendingCrops.push({
        ...crop,
        questionNumber: crop.questionNumber + questionOffset,
        page: absolutePage,
      });
    }
  };

  if (fileBuffer && uploadKind && uploadKind.kind === 'pdf') {
    onProgress('Memeriksa jumlah halaman PDF...');
    const slices = await splitPdfCleanly(fileBuffer);

    for (let i = 0; i < slices.length; i++) {
      const slice = slices[i];
      const slicePageCount = slice.endPage - slice.startPage + 1;
      if (slices.length === 1) {
        onProgress(
          `Mengekstrak soal dari PDF (${slice.totalPages} halaman)...`,
          1,
          1
        );
      } else {
        onProgress(
          `Mengekstrak halaman ${slice.startPage}–${slice.endPage} dari ${slice.totalPages} (bagian ${i + 1}/${slices.length})...`,
          i + 1,
          slices.length
        );
      }

      const uploaded = await uploadToGeminiFilesApi(slice.buffer, 'application/pdf');
      try {
        const parts: Part[] = [
          {
            fileData: {
              fileUri: uploaded.uri,
              mimeType: uploaded.mimeType,
            },
          },
          {
            text:
              slices.length > 1
                ? `Ekstrak semua soal dari file PDF terlampir ini (terdiri dari ${slicePageCount} halaman). Untuk field "page" pada diagram_bbox dan option_bboxes, WAJIB gunakan indeks halaman 1 sampai ${slicePageCount} sesuai urutan halaman di file PDF terlampir (halaman pertama file ini = 1), BUKAN nomor halaman tercetak. Kembalikan JSON sesuai skema.`
                : `Ekstrak semua soal dari dokumen PDF terlampir ini (${slice.totalPages} halaman). Untuk field "page" pada diagram_bbox dan option_bboxes, WAJIB gunakan indeks halaman 1 sampai ${slice.totalPages} sesuai urutan halaman file PDF (halaman pertama = 1), BUKAN nomor halaman tercetak. Kembalikan JSON sesuai skema.`,
          },
        ];

        const batch = await callGeminiExtraction(
          parts,
          `pdf-slice-${i + 1}/${slices.length}`,
          { highMediaResolution: true }
        );
        appendBatch(batch, slice);
      } finally {
        await ai.files.delete({ name: uploaded.name }).catch(() => {});
      }
    }
  } else if (fileBuffer && uploadKind && uploadKind.kind === 'image') {
    onProgress('Mengekstrak soal dari foto...', 1, 1);
    const uploaded = await uploadToGeminiFilesApi(fileBuffer, uploadKind.mimeType);
    try {
      const parts: Part[] = [
        {
          fileData: {
            fileUri: uploaded.uri,
            mimeType: uploaded.mimeType,
          },
        },
        {
          text: 'Ekstrak semua soal dari gambar di atas sesuai aturan (gunakan page = 1 untuk setiap diagram_bbox / option_bboxes) dan kembalikan JSON sesuai skema.',
        },
      ];
      const batch = await callGeminiExtraction(parts, 'image-single', {
        highMediaResolution: true,
      });
      appendBatch(batch, { startPage: 1, endPage: 1, totalPages: 1 });
    } finally {
      await ai.files.delete({ name: uploaded.name }).catch(() => {});
    }
  }

  const combinedText = [docxExtractedText, rawText].filter(Boolean).join('\n\n');
  if (combinedText) {
    const textSlices = splitLongTextCleanly(combinedText);
    for (let i = 0; i < textSlices.length; i++) {
      onProgress(
        textSlices.length > 1
          ? `Mengekstrak teks soal bagian ${i + 1} dari ${textSlices.length}...`
          : 'Mengekstrak soal dari teks...',
        i + 1,
        textSlices.length
      );
      const parts: Part[] = [
        { text: `Teks soal dari pengguna:\n\n${textSlices[i]}` },
        {
          text: 'Ekstrak semua soal di atas sesuai aturan dan kembalikan JSON sesuai skema.',
        },
      ];
      const batch = await callGeminiExtraction(
        parts,
        `text-slice-${i + 1}/${textSlices.length}`
      );
      appendBatch(batch, { startPage: 1, endPage: 1, totalPages: 1 });
    }
  }

  return {
    suggested_title:
      suggestedTitle || `Tryout ${new Date().toLocaleDateString('id-ID')}`,
    questions: allQuestions,
    pendingCrops: allPendingCrops,
  };
}

interface ParsedGenerateInput {
  file: File | null;
  storagePath: string | null;
  fileName: string;
  mimeType: string;
  rawText: string;
}

async function parseGenerateRequest(
  request: NextRequest
): Promise<ParsedGenerateInput | null> {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();

  if (contentType.includes('application/json')) {
    try {
      const body = await request.json();
      if (!isRecord(body)) return null;
      return {
        file: null,
        storagePath:
          typeof body.storagePath === 'string' && body.storagePath.trim()
            ? body.storagePath.trim()
            : null,
        fileName: typeof body.fileName === 'string' ? body.fileName.trim() : '',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType.trim() : '',
        rawText: typeof body.rawText === 'string' ? body.rawText.trim() : '',
      };
    } catch {
      return null;
    }
  }

  try {
    const formData = await request.formData();
    const fileEntry = formData.get('file');
    const file = fileEntry instanceof File && fileEntry.size > 0 ? fileEntry : null;
    const rawTextEntry = formData.get('rawText');
    const rawText = typeof rawTextEntry === 'string' ? rawTextEntry.trim() : '';
    return {
      file,
      storagePath: null,
      fileName: file?.name || '',
      mimeType: file?.type || '',
      rawText,
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const wantsStream = (request.headers.get('accept') || '').includes(
    'text/event-stream'
  );

  // 1. Auth & Rate Limit
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:generate:${user.id}`, {
    limit: 10,
    windowMs: 5 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(
      rl,
      'Terlalu banyak permintaan pembuatan tryout. Tunggu beberapa saat lalu coba lagi.'
    );
  }

  // 2. Parse & validate input (JSON with storagePath OR multipart/form-data)
  const parsedInput = await parseGenerateRequest(request);
  if (!parsedInput) {
    return jsonError('Format request tidak valid.', 400);
  }

  const { file, storagePath, fileName, mimeType, rawText } = parsedInput;

  if (!file && !storagePath && !rawText) {
    return jsonError(
      'Unggah file soal atau tempel teks soal terlebih dahulu.',
      400
    );
  }
  if (storagePath && !storagePath.startsWith(`${user.id}/`)) {
    return jsonError('Akses file tidak valid.', 403);
  }

  const hasFileInput = Boolean(file || storagePath);
  const uploadKind = hasFileInput ? resolveUploadKind(fileName, mimeType) : null;
  if (hasFileInput && !uploadKind) {
    return jsonError(
      'Format file tidak didukung. Gunakan JPG, PNG, WEBP, PDF, atau DOCX.',
      400
    );
  }
  if (file && file.size > MAX_FILE_SIZE) {
    return jsonError('Ukuran file maksimal 5 MB.', 400);
  }
  if (rawText.length > MAX_RAW_TEXT_LENGTH) {
    return jsonError(
      `Teks soal terlalu panjang (maksimal ${MAX_RAW_TEXT_LENGTH.toLocaleString('id-ID')} karakter).`,
      400
    );
  }

  const admin = createAdminClient();

  // 3. Atomically deduct 1 credit BEFORE the AI call (fast 1-RTT path; falls back to auto-provision only if needed)
  let { data: deducted, error: deductError } = await admin.rpc(
    'decrement_credits',
    { p_user_id: user.id, p_amount: 1 }
  );
  if (deductError) {
    console.error('[generate] decrement_credits failed:', deductError);
    return jsonError('Gagal memproses kuota. Silakan coba lagi.', 500);
  }
  if (deducted !== true) {
    // Verify whether the profile row was missing (legacy account) vs genuinely 0 credits
    const { profile, error: profileError } = await ensureUserProfile(admin, user);
    if (profileError || !profile) {
      return jsonError(profileError || 'Profil pengguna tidak ditemukan.', 500);
    }
    if (profile.credits < 1) {
      return jsonError('Kuota tidak cukup. Silakan beli kuota terlebih dahulu.', 402);
    }
    const retry = await admin.rpc('decrement_credits', {
      p_user_id: user.id,
      p_amount: 1,
    });
    deducted = retry.data;
    deductError = retry.error;
    if (deductError) {
      console.error('[generate] retry decrement_credits failed:', deductError);
      return jsonError('Gagal memproses kuota. Silakan coba lagi.', 500);
    }
    if (deducted !== true) {
      return jsonError('Kuota tidak cukup. Silakan beli kuota terlebih dahulu.', 402);
    }
  }

  let refunded = false;
  const refundCredit = async () => {
    if (refunded) return;
    refunded = true;
    const { error } = await admin.rpc('increment_credits', {
      p_user_id: user.id,
      p_amount: 1,
    });
    if (error) console.error('[generate] CRITICAL refund failed:', user.id, error);
  };

  // Core runner shared between SSE streaming and plain JSON response
  const executeGeneration = async (
    onProgress: ProgressCallback
  ): Promise<
    | {
        ok: true;
        tryout: Tryout;
        remainingCredits: number | null;
        pendingCrops: PendingImageCrop[];
      }
    | { ok: false; error: string; status: number }
  > => {
    let docxUploadedUrls: string[] = [];
    let succeeded = false;
    try {
      let fileBuffer: Buffer | null = null;
      let effectiveUploadKind: UploadKind | null = uploadKind;

      if (storagePath) {
        onProgress('Mengunduh file dari penyimpanan...');
        fileBuffer = await downloadTryoutUpload(admin, storagePath);
        if (fileBuffer.length > MAX_FILE_SIZE) {
          await refundCredit();
          return { ok: false, error: 'Ukuran file maksimal 5 MB.', status: 400 };
        }
      } else if (file) {
        fileBuffer = Buffer.from(await file.arrayBuffer());
      }

      // Verify binary magic bytes match declared upload kind
      if (fileBuffer && effectiveUploadKind) {
        if (
          effectiveUploadKind.kind === 'pdf' &&
          !hasPdfMagicBytes(fileBuffer)
        ) {
          await refundCredit();
          return {
            ok: false,
            error:
              'File PDF tidak valid atau rusak. Kuota Anda telah dikembalikan.',
            status: 400,
          };
        }
        if (
          effectiveUploadKind.kind === 'docx' &&
          !hasZipMagicBytes(fileBuffer)
        ) {
          await refundCredit();
          return {
            ok: false,
            error:
              'File DOCX tidak valid atau rusak. Kuota Anda telah dikembalikan.',
            status: 400,
          };
        }
        if (effectiveUploadKind.kind === 'image') {
          const detectedImageMime = detectImageMimeFromMagicBytes(fileBuffer);
          if (
            !detectedImageMime ||
            (detectedImageMime !== 'image/jpeg' &&
              detectedImageMime !== 'image/png' &&
              detectedImageMime !== 'image/webp')
          ) {
            await refundCredit();
            return {
              ok: false,
              error:
                'File gambar tidak valid. Gunakan JPG, PNG, atau WEBP asli. Kuota Anda telah dikembalikan.',
              status: 400,
            };
          }
          effectiveUploadKind = { kind: 'image', mimeType: detectedImageMime };
        }
      }

      let docxExtractedText = '';
      if (fileBuffer && effectiveUploadKind?.kind === 'docx') {
        onProgress('Membaca dokumen Word & mengunggah gambar...');
        const extracted = await extractDocxWithImages(admin, user.id, fileBuffer);
        docxExtractedText = extracted.text;
        docxUploadedUrls = extracted.uploadedUrls;
        if (!docxExtractedText && !rawText) {
          await refundCredit();
          return {
            ok: false,
            error:
              'File DOCX tidak mengandung teks soal yang dapat dibaca. Kuota Anda telah dikembalikan.',
            status: 422,
          };
        }
      }

      const payload = await extractTryoutPipeline(
        fileBuffer,
        effectiveUploadKind,
        rawText,
        docxExtractedText,
        onProgress
      );

      if (payload.questions.length === 0) {
        await refundCredit();
        return {
          ok: false,
          error:
            'Tidak ada soal yang berhasil dikenali dari input. Kuota Anda telah dikembalikan.',
          status: 422,
        };
      }

      onProgress(`Menyimpan ${payload.questions.length} soal ke akunmu...`);

      let tryout: Tryout | null = null;
      for (let attempt = 0; attempt < MAX_SHARE_CODE_ATTEMPTS && !tryout; attempt++) {
        const { data, error } = await admin
          .from('tryouts')
          .insert({
            user_id: user.id,
            title: payload.suggested_title,
            share_code: generateShareCode(),
            max_shared_users: 10,
            questions: payload.questions,
          })
          .select('*')
          .single<Tryout>();

        if (!error && data) {
          tryout = data;
          break;
        }
        if (error?.code === '23505') continue;
        console.error('[generate] insert tryout failed:', error);
        break;
      }

      if (!tryout) {
        await refundCredit();
        return {
          ok: false,
          error:
            'Gagal menyimpan tryout. Kuota Anda telah dikembalikan, silakan coba lagi.',
          status: 500,
        };
      }

      const { data: updatedProfile } = await admin
        .from('profiles')
        .select('credits')
        .eq('id', user.id)
        .single<{ credits: number }>();

      succeeded = true;
      return {
        ok: true,
        tryout,
        remainingCredits: updatedProfile?.credits ?? null,
        pendingCrops: payload.pendingCrops ?? [],
      };
    } catch (error) {
      logError('api/tryout/generate', 'Gemini extraction failed', error, {
        userId: user.id,
      });
      await refundCredit();
      return {
        ok: false,
        error:
          'AI gagal memproses soal. Kuota Anda telah dikembalikan, silakan coba lagi.',
        status: 502,
      };
    } finally {
      if (storagePath) {
        await deleteTryoutUpload(admin, storagePath);
      }
      if (!succeeded && docxUploadedUrls.length > 0) {
        await deleteQuestionImagesByUrls(admin, docxUploadedUrls);
      }
    }
  };

  if (!wantsStream) {
    const result = await executeGeneration(() => {});
    if (!result.ok) {
      return jsonError(result.error, result.status);
    }
    return NextResponse.json(
      {
        tryout: result.tryout,
        remainingCredits: result.remainingCredits,
        pendingCrops: result.pendingCrops,
      },
      { status: 201 }
    );
  }

  // SSE Streaming Response for real-time progress & long-running large PDFs
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed by client
        }
      };

      const result = await executeGeneration((message, current, total) => {
        sendEvent('progress', { message, current, total });
      });

      if (result.ok) {
        sendEvent('done', {
          tryout: result.tryout,
          remainingCredits: result.remainingCredits,
          pendingCrops: result.pendingCrops,
        });
      } else {
        sendEvent('error', { error: result.error, status: result.status });
      }

      try {
        controller.close();
      } catch {
        // Ignore
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
