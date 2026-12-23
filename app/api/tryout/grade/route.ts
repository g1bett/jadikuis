import { NextResponse, type NextRequest } from 'next/server';
import { Type, type Schema } from '@google/genai';
import type {
  GradedDetail,
  Question,
  SubGradedDetail,
  UserAnswer,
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
import { GEMINI_MODEL, getGeminiClient } from '@/lib/server/gemini';
import { ensureUserProfile } from '@/lib/server/profile';
import { ensureQuestionsSolvedAndCached } from '@/lib/server/tryout-solver';
import { checkRateLimit, rateLimitErrorResponse } from '@/lib/server/rate-limit';
import { logError } from '@/lib/server/logger';

export const runtime = 'nodejs';
export const maxDuration = 120;

interface ShortAnswerItem {
  id: string;
  question: string;
  referenceAnswers: string[];
  userAnswer: string;
}

const SHORT_ANSWER_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      id: { type: Type.STRING },
      isCorrect: { type: Type.BOOLEAN },
    },
    required: ['id', 'isCorrect'],
    propertyOrdering: ['id', 'isCorrect'],
  },
};

const SHORT_ANSWER_SYSTEM_PROMPT = `Anda adalah penilai jawaban isian singkat yang adil dan konsisten.
Untuk setiap item, tentukan apakah "userAnswer" BENAR dibandingkan "referenceAnswers" (salah satu cukup).
- Anggap benar jika setara secara matematis/semantik: mis. "0.5" = "1/2" = "$\\frac{1}{2}$", "50%" = "0,5", perbedaan satuan yang setara, huruf besar/kecil, spasi, atau sinonim yang tepat.
- Koma desimal (Indonesia) dan titik desimal dianggap sama.
- Anggap salah jika nilai/konsep berbeda, tidak lengkap secara esensial, atau hanya tebakan umum.
Kembalikan array JSON {id, isCorrect} untuk SETIAP item menggunakan "id" yang persis sama.`;

// ---------------------------------------------------------------------------
// Answer helpers
// ---------------------------------------------------------------------------

function parseUserAnswers(value: unknown): Map<number, UserAnswer> {
  const answers = new Map<number, UserAnswer>();
  if (!isRecord(value)) return answers;

  for (const [key, raw] of Object.entries(value)) {
    const number = Number(key);
    if (!Number.isInteger(number)) continue;
    if (typeof raw === 'string') {
      answers.set(number, raw);
    } else if (Array.isArray(raw)) {
      answers.set(
        number,
        raw.filter((item): item is string => typeof item === 'string')
      );
    } else if (isRecord(raw)) {
      const subMap: Record<string, string> = {};
      for (const [subKey, subVal] of Object.entries(raw)) {
        if (typeof subVal === 'string') {
          subMap[subKey] = subVal;
        }
      }
      answers.set(number, subMap);
    }
  }
  return answers;
}

/** File answer key is authoritative when present; otherwise fall back to AI. */
function correctAnswerOf(question: Question): string | string[] {
  const fileAnswer = question.file_answer;
  const hasFileAnswer = Array.isArray(fileAnswer)
    ? fileAnswer.length > 0
    : typeof fileAnswer === 'string' && fileAnswer.trim().length > 0;
  return hasFileAnswer && fileAnswer !== null ? fileAnswer : question.ai_answer;
}

function toLetterSet(value: UserAnswer | null | undefined): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(list.map((item) => item.trim().toUpperCase()).filter(Boolean))].sort();
}

function firstString(value: UserAnswer | null | undefined): string {
  if (Array.isArray(value)) return (value[0] ?? '').trim();
  if (typeof value === 'string') return value.trim();
  return '';
}

function asSubAnswerRecord(
  value: UserAnswer | null | undefined
): Record<string, string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value;
  }
  return {};
}

function looseNormalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\$/g, '')
    .replace(/\\,|\\;|\\!/g, '')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
}

const SHORT_ANSWER_AI_TIMEOUT_MS = 20_000;

function isExactNormalizedMatch(
  userAnswer: string,
  referenceAnswers: string[]
): boolean {
  const user = looseNormalize(userAnswer);
  if (user.length === 0) return false;
  return referenceAnswers.some((ref) => looseNormalize(ref) === user);
}

async function gradeShortAnswersWithAI(
  items: ShortAnswerItem[]
): Promise<Map<string, boolean>> {
  const results = new Map<string, boolean>();
  if (items.length === 0) return results;

  // Fast-path: mark exact normalized matches immediately without calling Gemini.
  const pendingForAI: ShortAnswerItem[] = [];
  for (const item of items) {
    if (isExactNormalizedMatch(item.userAnswer, item.referenceAnswers)) {
      results.set(item.id, true);
    } else {
      pendingForAI.push(item);
    }
  }

  if (pendingForAI.length === 0) return results;

  try {
    const ai = getGeminiClient();
    const response = await Promise.race([
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            role: 'user',
            parts: [{ text: JSON.stringify(pendingForAI) }],
          },
        ],
        config: {
          systemInstruction: SHORT_ANSWER_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: SHORT_ANSWER_SCHEMA,
          temperature: 0,
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('Short-answer AI grading timeout')),
          SHORT_ANSWER_AI_TIMEOUT_MS
        )
      ),
    ]);

    const parsed: unknown = JSON.parse(response.text ?? '[]');
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (
          isRecord(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.isCorrect === 'boolean'
        ) {
          results.set(entry.id, entry.isCorrect);
        }
      }
    }
  } catch (error) {
    console.error('[grade] Gemini short-answer grading failed, using fallback:', error);
  }

  // Fallback for anything the AI did not return: strict normalized comparison.
  for (const item of pendingForAI) {
    if (!results.has(item.id)) {
      results.set(
        item.id,
        isExactNormalizedMatch(item.userAnswer, item.referenceAnswers)
      );
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Route
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonError('Sesi tidak valid. Silakan login kembali.', 401);
  }

  const rl = await checkRateLimit(`tryout:grade:${user.id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(rl);
  }

  const body = await readJsonBody(request);
  if (!isRecord(body)) {
    return jsonError('Body request tidak valid.', 400);
  }
  const { tryoutId, mode, durationSeconds: rawDurationSeconds } = body;
  if (typeof tryoutId !== 'string' || !UUID_REGEX.test(tryoutId)) {
    return jsonError('tryoutId tidak valid.', 400);
  }
  const gradingMode: 'exam' | 'practice' =
    mode === 'practice' ? 'practice' : 'exam';
  const durationSeconds =
    typeof rawDurationSeconds === 'number' &&
    Number.isFinite(rawDurationSeconds) &&
    rawDurationSeconds >= 0
      ? Math.min(86_400, Math.round(rawDurationSeconds))
      : null;
  const userAnswers = parseUserAnswers(body.userAnswers);

  const admin = createAdminClient();

  // Fetch profile check, tryout questions, and share access in ONE parallel round-trip
  const [, { data: tryout, error: tryoutError }, { data: share }] =
    await Promise.all([
      ensureUserProfile(admin, user),
      admin
        .from('tryouts')
        .select('id, user_id, questions')
        .eq('id', tryoutId)
        .maybeSingle<{ id: string; user_id: string; questions: Question[] }>(),
      admin
        .from('tryout_shares')
        .select('id')
        .eq('tryout_id', tryoutId)
        .eq('user_id', user.id)
        .maybeSingle<{ id: string }>(),
    ]);

  if (tryoutError) {
    console.error('[grade] fetch tryout failed:', tryoutError);
    return jsonError('Gagal memuat tryout.', 500);
  }
  if (!tryout) {
    return jsonError('Tryout tidak ditemukan.', 404);
  }

  if (tryout.user_id !== user.id && !share) {
    return jsonError('Anda tidak memiliki akses ke tryout ini.', 403);
  }

  const rawQuestions = Array.isArray(tryout.questions) ? tryout.questions : [];
  let questions: Question[] = rawQuestions;
  try {
    const solved = await ensureQuestionsSolvedAndCached(
      admin,
      tryout.id,
      rawQuestions
    );
    questions = solved.questions;
  } catch (error) {
    logError('api/tryout/grade', 'Stage 2 solver failed', error, { tryoutId });
    return jsonError(
      'AI gagal menyiapkan kunci jawaban & pembahasan. Silakan kirim ulang.',
      502
    );
  }

  const details = new Map<number, GradedDetail>();
  const shortAnswerItems: ShortAnswerItem[] = [];

  for (const question of questions) {
    const userAnswer = userAnswers.get(question.number) ?? null;
    const correctAnswer = correctAnswerOf(question);
    let isCorrect = false;

    if (question.type === 'single_choice') {
      const given = firstString(userAnswer).toUpperCase();
      const expected = firstString(correctAnswer).toUpperCase();
      isCorrect = given.length > 0 && given === expected;
    } else if (question.type === 'multiple_choice') {
      const given = toLetterSet(userAnswer);
      const expected = toLetterSet(correctAnswer);
      isCorrect =
        given.length > 0 &&
        given.length === expected.length &&
        given.every((letter, i) => letter === expected[i]);
    } else if (
      Array.isArray(question.sub_questions) &&
      question.sub_questions.length > 0
    ) {
      const subRecord = asSubAnswerRecord(userAnswer);
      const subDetails: SubGradedDetail[] = [];

      for (const sub of question.sub_questions) {
        const given = (subRecord[sub.label] ?? '').trim();
        const subCorrectAnswer =
          sub.file_answer && sub.file_answer.trim().length > 0
            ? sub.file_answer
            : sub.ai_answer;

        if (given.length > 0) {
          const references = [sub.file_answer, sub.ai_answer]
            .filter((ref): ref is string => typeof ref === 'string' && ref.trim().length > 0)
            .map((ref) => ref.trim());
          shortAnswerItems.push({
            id: `${question.number}:${sub.label}`,
            question: `${question.question_text}\n\nBagian ${sub.label}: ${sub.prompt}`,
            referenceAnswers: [...new Set(references)],
            userAnswer: given.slice(0, 2000),
          });
        }

        subDetails.push({
          label: sub.label,
          isCorrect: false,
          userAnswer: given.length > 0 ? given : null,
          correctAnswer: subCorrectAnswer,
        });
      }

      details.set(question.number, {
        number: question.number,
        type: question.type,
        isCorrect: false,
        userAnswer: Object.keys(subRecord).length > 0 ? subRecord : null,
        correctAnswer,
        subDetails,
      });
      continue;
    } else {
      const given = firstString(userAnswer);
      if (given.length > 0) {
        const references = [question.file_answer, question.ai_answer]
          .flatMap((ref) => (Array.isArray(ref) ? ref : ref ? [ref] : []))
          .map((ref) => ref.trim())
          .filter(Boolean);
        shortAnswerItems.push({
          id: String(question.number),
          question: question.question_text,
          referenceAnswers: [...new Set(references)],
          userAnswer: given.slice(0, 2000),
        });
      }
      // Empty short answers stay `false`.
    }

    details.set(question.number, {
      number: question.number,
      type: question.type,
      isCorrect,
      userAnswer,
      correctAnswer,
    });
  }

  // Batch all non-empty short answers (including every subquestion) into ONE Gemini call
  const shortResults = await gradeShortAnswersWithAI(shortAnswerItems);
  for (const [id, isCorrect] of shortResults) {
    if (id.includes(':')) {
      const [numStr, subLabel] = id.split(':');
      const detail = details.get(Number(numStr));
      const subDetail = detail?.subDetails?.find((s) => s.label === subLabel);
      if (subDetail) subDetail.isCorrect = isCorrect;
    } else {
      const detail = details.get(Number(id));
      if (detail) detail.isCorrect = isCorrect;
    }
  }

  // Finalize per-subquestion scoring: each subquestion counts as 1 graded item
  const gradedDetails = [...details.values()].sort((a, b) => a.number - b.number);
  let totalQuestions = 0;
  let correctCount = 0;

  for (const detail of gradedDetails) {
    if (detail.subDetails && detail.subDetails.length > 0) {
      const subCorrect = detail.subDetails.filter((s) => s.isCorrect).length;
      detail.isCorrect = subCorrect === detail.subDetails.length;
      totalQuestions += detail.subDetails.length;
      correctCount += subCorrect;
    } else {
      totalQuestions += 1;
      if (detail.isCorrect) correctCount += 1;
    }
  }

  const scorePercentage =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  // Persist BOTH exam and practice attempts (with automatic fallback if DB hasn't added mode/duration_seconds yet)
  let attemptId: string | null = null;
  const baseAttemptPayload = {
    tryout_id: tryout.id,
    user_id: user.id,
    score_percentage: scorePercentage,
    correct_count: correctCount,
    total_questions: totalQuestions,
  };

  let { data: attempt, error: attemptError } = await admin
    .from('attempts')
    .insert({
      ...baseAttemptPayload,
      mode: gradingMode,
      duration_seconds: durationSeconds,
    })
    .select('id')
    .single<{ id: string }>();

  const isMissingHistoryColumns =
    attemptError &&
    (attemptError.code === '42703' ||
      attemptError.code === 'PGRST204' ||
      /mode|duration_seconds/i.test(attemptError.message || ''));

  if (isMissingHistoryColumns) {
    const fallback = await admin
      .from('attempts')
      .insert(baseAttemptPayload)
      .select('id')
      .single<{ id: string }>();
    attempt = fallback.data;
    attemptError = fallback.error;
  }

  if (attemptError || !attempt) {
    console.error('[grade] insert attempt failed:', attemptError);
    if (gradingMode === 'exam') {
      return jsonError('Gagal menyimpan hasil ujian.', 500);
    }
  } else {
    attemptId = attempt.id;
  }

  return NextResponse.json({
    scorePercentage,
    correctCount,
    totalQuestions,
    durationSeconds,
    attemptId,
    gradedDetails,
    questions,
  });
}
