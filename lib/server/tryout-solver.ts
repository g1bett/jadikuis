import type { Part } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OptionKey, Question } from '@/types/examify';
import { GEMINI_MODEL, getGeminiClient } from '@/lib/server/gemini';
import { isTrustedStorageImageUrl } from '@/lib/server/storage';
import {
  SOLVE_RESPONSE_SCHEMA,
  SOLVE_SYSTEM_PROMPT,
  needsAiSolution,
  normalizeSolvedBatch,
  type SolvedQuestionUpdate,
} from '@/lib/server/tryout-ai';

const SOLVE_BATCH_SIZE = 6;
const SOLVE_CONCURRENCY = 5;
const SOLVE_RETRY_ATTEMPTS = 2;
const SOLVE_BATCH_TIMEOUT_MS = 35_000;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout (${ms}ms) while ${label}`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function formatQuestionsForSolver(batch: Question[]): string {
  const payload = batch.map((q) => ({
    number: q.number,
    type: q.type,
    question_text: q.question_text,
    options: q.options ?? null,
    ...(Array.isArray(q.sub_questions) && q.sub_questions.length > 0
      ? {
          sub_questions: q.sub_questions.map((s) => ({
            label: s.label,
            prompt: s.prompt,
          })),
        }
      : {}),
  }));
  return JSON.stringify(payload, null, 2);
}

const OPTION_KEYS: readonly OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

async function fetchImageAsInlinePart(url: string): Promise<Part | null> {
  if (!isTrustedStorageImageUrl(url)) {
    return null;
  }
  try {
    const res = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > 4 * 1024 * 1024) {
      return null;
    }
    return {
      inlineData: {
        data: Buffer.from(arrayBuffer).toString('base64'),
        mimeType: contentType.split(';')[0].trim(),
      },
    };
  } catch {
    return null;
  }
}

async function buildSolverParts(batch: Question[]): Promise<Part[]> {
  const parts: Part[] = [
    {
      text: `Selesaikan ${batch.length} soal berikut dan kembalikan JSON sesuai skema:\n\n${formatQuestionsForSolver(batch)}`,
    },
  ];

  // Fetch all diagram/option images in parallel instead of sequentially
  const imageRequests: Array<{ label: string; promise: Promise<Part | null> }> =
    [];

  for (const q of batch) {
    if (q.image_url) {
      imageRequests.push({
        label: `Gambar/diagram untuk Soal nomor ${q.number}:`,
        promise: fetchImageAsInlinePart(q.image_url),
      });
    }
    if (q.option_images) {
      for (const key of OPTION_KEYS) {
        const optUrl = q.option_images[key];
        if (!optUrl) continue;
        imageRequests.push({
          label: `Gambar pilihan ${key} untuk Soal nomor ${q.number}:`,
          promise: fetchImageAsInlinePart(optUrl),
        });
      }
    }
  }

  if (imageRequests.length > 0) {
    const resolved = await Promise.all(
      imageRequests.map(async (req) => ({
        label: req.label,
        part: await req.promise,
      }))
    );
    for (const item of resolved) {
      if (item.part) {
        parts.push({ text: item.label });
        parts.push(item.part);
      }
    }
  }

  return parts;
}

async function solveSingleBatch(
  batch: Question[]
): Promise<Map<number, SolvedQuestionUpdate>> {
  const ai = getGeminiClient();
  const parts = await buildSolverParts(batch);

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= SOLVE_RETRY_ATTEMPTS; attempt++) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: SOLVE_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: SOLVE_RESPONSE_SCHEMA,
            temperature: 0.2,
            maxOutputTokens: 32768,
          },
        }),
        SOLVE_BATCH_TIMEOUT_MS,
        `solving batch [${batch.map((q) => q.number).join(',')}]`
      );

      const text = response.text;
      if (!text) {
        const finishReason = response.candidates?.[0]?.finishReason;
        throw new Error(
          `Empty solver response (finishReason: ${String(finishReason)}).`
        );
      }

      const parsed: unknown = JSON.parse(text);
      return normalizeSolvedBatch(parsed, batch);
    } catch (error) {
      lastError = error;
      console.warn(
        `[solver] batch [${batch.map((q) => q.number).join(',')}] attempt ${attempt}/${SOLVE_RETRY_ATTEMPTS} failed:`,
        error
      );
      if (attempt < SOLVE_RETRY_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
      }
    }
  }

  throw lastError;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runner() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runner()
  );
  await Promise.all(workers);
  return results;
}

/**
 * Solves a list of questions in small focused batches (6 questions per Gemini call)
 * for high math/reasoning accuracy and fast parallel execution.
 * Collects partial successes even when one batch fails so callers can cache
 * completed batches before reporting an error.
 */
export async function solveQuestionsInBatches(
  questionsToSolve: Question[]
): Promise<{
  solved: Map<number, SolvedQuestionUpdate>;
  failedCount: number;
  firstError: unknown;
}> {
  const merged = new Map<number, SolvedQuestionUpdate>();
  if (questionsToSolve.length === 0) {
    return { solved: merged, failedCount: 0, firstError: null };
  }

  const batches: Question[][] = [];
  for (let i = 0; i < questionsToSolve.length; i += SOLVE_BATCH_SIZE) {
    batches.push(questionsToSolve.slice(i, i + SOLVE_BATCH_SIZE));
  }

  let failedCount = 0;
  let firstError: unknown = null;

  const batchResults = await runWithConcurrency(
    batches,
    SOLVE_CONCURRENCY,
    async (batch) => {
      try {
        return await solveSingleBatch(batch);
      } catch (error) {
        failedCount += 1;
        if (!firstError) firstError = error;
        return null;
      }
    }
  );

  for (const map of batchResults) {
    if (!map) continue;
    for (const [num, update] of map) {
      merged.set(num, update);
    }
  }

  return { solved: merged, failedCount, firstError };
}

/**
 * Ensures the target questions (or all questions if `targetNumbers` is omitted)
 * have AI answers and explanations, solving only missing ones and caching the
 * merged result back into `tryouts.questions` in Supabase.
 * Any completed batches are persisted even if another batch fails, so retries
 * never redo already-solved questions.
 */
export async function ensureQuestionsSolvedAndCached(
  admin: SupabaseClient,
  tryoutId: string,
  currentQuestions: Question[],
  targetNumbers?: number[]
): Promise<{ questions: Question[]; solvedCount: number }> {
  const targetSet = targetNumbers ? new Set(targetNumbers) : null;
  const toSolve = currentQuestions.filter(
    (q) => (!targetSet || targetSet.has(q.number)) && needsAiSolution(q)
  );

  if (toSolve.length === 0) {
    return { questions: currentQuestions, solvedCount: 0 };
  }

  const { solved: solvedMap, failedCount, firstError } =
    await solveQuestionsInBatches(toSolve);

  let mergedQuestions = currentQuestions;

  if (solvedMap.size > 0) {
    // Re-read the latest questions JSONB right before updating so concurrent
    // on-demand requests (e.g. clicking Q1 and Q2 simultaneously) don't overwrite each other.
    const { data: latestRow } = await admin
      .from('tryouts')
      .select('questions')
      .eq('id', tryoutId)
      .maybeSingle<{ questions: Question[] }>();

    const baseQuestions =
      latestRow && Array.isArray(latestRow.questions)
        ? latestRow.questions
        : currentQuestions;

    mergedQuestions = baseQuestions.map((q) => {
      const update = solvedMap.get(q.number);
      if (!update) return q;
      return {
        ...q,
        ai_answer: update.ai_answer,
        ai_explanation: update.ai_explanation,
        ...(update.sub_questions ? { sub_questions: update.sub_questions } : {}),
      };
    });

    const { error: updateError } = await admin
      .from('tryouts')
      .update({ questions: mergedQuestions })
      .eq('id', tryoutId);

    if (updateError) {
      console.error('[solver] failed to cache solved questions:', updateError);
    }
  }

  if (failedCount > 0) {
    throw firstError ?? new Error(`${failedCount} solver batch(es) failed.`);
  }

  return { questions: mergedQuestions, solvedCount: solvedMap.size };
}
