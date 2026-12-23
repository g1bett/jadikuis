'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudCheck,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  GradeResponse,
  Question,
  QuestionType,
  Tryout,
  UserAnswer,
} from '@/types/examify';
import { LatexText, hasEmbeddedTable } from '@/components/LatexText';
import {
  AnswerComparisonBox,
  formatAnswerDisplay,
} from './AnswerComparisonBox';
import { ExitingDashboardSkeleton } from './ExitingDashboardSkeleton';

interface CbtEngineProps {
  tryout: Tryout;
  mode: 'practice' | 'exam';
  durationMinutes?: number;
  isOwner: boolean;
  userId?: string;
  initialSolvedNumbers?: number[];
}

interface CbtDraft {
  userAnswers: Record<number, UserAnswer>;
  flaggedQuestions: Record<number, boolean>;
  currentQIndex: number;
  revealedSolutions?: Record<number, boolean>;
  durationMinutes?: number;
  expiresAt?: number | null;
  updatedAt: number;
}

type ReviewFilter = 'all' | 'correct' | 'wrong';

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E'] as const;
const BG_SOLVE_BATCH_SIZE = 6;
const SUBMIT_SOLVE_CHUNK_SIZE = 12;

function getDraftStorageKey(
  userId: string | undefined,
  tryoutId: string,
  mode: 'practice' | 'exam'
): string {
  return `examify:cbt-draft:v1:${userId ?? 'anon'}:${tryoutId}:${mode}`;
}

function sanitizeAnswersRecord(raw: unknown): Record<number, UserAnswer> {
  const out: Record<number, UserAnswer> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(k);
    if (!Number.isInteger(num) || num < 1) continue;
    if (typeof v === 'string') {
      out[num] = v;
    } else if (Array.isArray(v)) {
      out[num] = v.filter((item): item is string => typeof item === 'string');
    } else if (v && typeof v === 'object') {
      const sub: Record<string, string> = {};
      for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        if (typeof sv === 'string') sub[sk] = sv;
      }
      out[num] = sub;
    }
  }
  return out;
}

function sanitizeBoolRecord(raw: unknown): Record<number, boolean> {
  const out: Record<number, boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(k);
    if (Number.isInteger(num) && num >= 1 && typeof v === 'boolean') {
      out[num] = v;
    }
  }
  return out;
}

function readDraftFromStorage(key: string): CbtDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    return {
      userAnswers: sanitizeAnswersRecord(parsed.userAnswers),
      flaggedQuestions: sanitizeBoolRecord(parsed.flaggedQuestions),
      currentQIndex:
        typeof parsed.currentQIndex === 'number' &&
        Number.isInteger(parsed.currentQIndex) &&
        parsed.currentQIndex >= 0
          ? parsed.currentQIndex
          : 0,
      revealedSolutions: sanitizeBoolRecord(parsed.revealedSolutions),
      durationMinutes:
        typeof parsed.durationMinutes === 'number' &&
        Number.isFinite(parsed.durationMinutes)
          ? parsed.durationMinutes
          : undefined,
      expiresAt:
        typeof parsed.expiresAt === 'number' && Number.isFinite(parsed.expiresAt)
          ? parsed.expiresAt
          : null,
      updatedAt:
        typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeDraftToStorage(key: string, draft: CbtDraft): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function clearDraftFromStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(
      2,
      '0'
    )}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
    2,
    '0'
  )}`;
}

interface FetchRetryOptions {
  timeoutMs: number;
  maxRetries: number;
  signal?: AbortSignal;
  onRetry?: (attempt: number, maxRetries: number) => void;
}

interface FetchRetryResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string | null;
}

const RETRYABLE_HTTP_STATUS = new Set([408, 429, 500, 502, 503, 504]);

async function fetchJsonWithRetry<T>(
  url: string,
  payload: unknown,
  options: FetchRetryOptions
): Promise<FetchRetryResult<T>> {
  const { timeoutMs, maxRetries, signal, onRetry } = options;
  let lastStatus = 0;
  let lastError: string | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      return { ok: false, status: 0, data: null, errorMessage: 'Permintaan dibatalkan.' };
    }

    if (attempt > 0) {
      onRetry?.(attempt, maxRetries);
      await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
      if (signal?.aborted) {
        return { ok: false, status: 0, data: null, errorMessage: 'Permintaan dibatalkan.' };
      }
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => null)) as
        | (T & { error?: string })
        | null;
      lastStatus = res.status;

      if (res.ok) {
        return { ok: true, status: res.status, data, errorMessage: null };
      }

      lastError =
        (data && typeof data.error === 'string' && data.error) ||
        `Server merespons dengan status ${res.status}.`;

      if (!RETRYABLE_HTTP_STATUS.has(res.status)) {
        return { ok: false, status: res.status, data, errorMessage: lastError };
      }
    } catch {
      if (signal?.aborted && !timedOut) {
        return { ok: false, status: 0, data: null, errorMessage: 'Permintaan dibatalkan.' };
      }
      lastStatus = 0;
      lastError = timedOut
        ? 'Koneksi ke server terlalu lambat (timeout). Jawabanmu aman tersimpan, silakan coba kirim ulang.'
        : 'Koneksi jaringan terganggu saat mengirim jawaban. Jawabanmu aman tersimpan, silakan coba kirim ulang.';
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: null,
    errorMessage:
      lastError ||
      'Gagal menghubungi server. Jawabanmu tetap tersimpan, silakan coba kirim ulang.',
  };
}

interface ExamCountdownTimerProps {
  expiresAt: number | null;
  fallbackSeconds: number;
  paused: boolean;
  skipInitialExpire: boolean;
  onExpire: () => void;
}

const ExamCountdownTimer = React.memo(function ExamCountdownTimer({
  expiresAt,
  fallbackSeconds,
  paused,
  skipInitialExpire,
  onExpire,
}: ExamCountdownTimerProps) {
  const computeRemaining = useCallback(() => {
    if (expiresAt === null) return fallbackSeconds;
    return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
  }, [expiresAt, fallbackSeconds]);

  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number>(fallbackSeconds);
  const onExpireRef = useRef(onExpire);
  const hasTriggeredExpireRef = useRef(false);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    hasTriggeredExpireRef.current = skipInitialExpire;
    setTimeLeftSeconds(computeRemaining());
  }, [computeRemaining, expiresAt, skipInitialExpire]);

  useEffect(() => {
    if (paused || expiresAt === null) return;

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setTimeLeftSeconds(remaining);
      if (remaining <= 0 && !hasTriggeredExpireRef.current) {
        hasTriggeredExpireRef.current = true;
        onExpireRef.current();
      }
    };

    tick();
    const timer = setInterval(tick, 500);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [expiresAt, paused]);

  const isLow = timeLeftSeconds < 60;

  return (
    <div
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold font-mono border ${
        isLow
          ? 'bg-red-50 text-red-600 border-red-200 animate-pulse'
          : 'bg-slate-50 text-slate-700 border-slate-200/80'
      }`}
      aria-label="Sisa waktu ujian"
    >
      <Clock
        className={`w-3.5 h-3.5 ${isLow ? 'text-red-600' : 'text-[#1D63FF]'}`}
      />
      <span>{formatTimer(timeLeftSeconds)}</span>
    </div>
  );
});

function getQuestionTypeBadge(type: QuestionType): string {
  if (type === 'single_choice') return 'Pilihan Ganda';
  if (type === 'multiple_choice') return 'Pilih Lebih dari 1';
  return 'Isian Singkat';
}

function isQuestionAnswered(answer: UserAnswer | undefined): boolean {
  if (!answer) return false;
  if (Array.isArray(answer)) return answer.length > 0;
  if (typeof answer === 'object') {
    return Object.values(answer).some((v) => v.trim().length > 0);
  }
  return answer.trim().length > 0;
}

function questionNeedsSolution(q: Question): boolean {
  if (Array.isArray(q.sub_questions) && q.sub_questions.length > 0) {
    return q.sub_questions.some(
      (sub) =>
        !sub.ai_answer ||
        sub.ai_answer.trim().length === 0 ||
        !sub.ai_explanation ||
        sub.ai_explanation.trim().length === 0
    );
  }
  const hasExplanation =
    typeof q.ai_explanation === 'string' &&
    q.ai_explanation.trim().length > 0 &&
    q.ai_explanation.trim() !== 'Pembahasan tidak tersedia.';
  const hasAnswer = Array.isArray(q.ai_answer)
    ? q.ai_answer.some((v) => v.trim().length > 0)
    : typeof q.ai_answer === 'string' && q.ai_answer.trim().length > 0;
  return !hasExplanation || !hasAnswer;
}

export function CbtEngine({
  tryout,
  mode,
  durationMinutes = 15,
  isOwner,
  userId,
  initialSolvedNumbers,
}: CbtEngineProps) {
  const router = useRouter();
  const backHref = isOwner ? '/dashboard/my-tryout' : '/dashboard/shared';

  const [questions, setQuestions] = useState<Question[]>(() =>
    Array.isArray(tryout.questions) ? tryout.questions : []
  );

  const safeDuration = Math.max(
    1,
    Math.min(240, Number.isFinite(durationMinutes) ? Math.round(durationMinutes) : 15)
  );
  const draftStorageKey = useMemo(
    () => getDraftStorageKey(userId, tryout.id, mode),
    [userId, tryout.id, mode]
  );

  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<number, UserAnswer>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<
    Record<number, boolean>
  >({});
  const [revealedSolutions, setRevealedSolutions] = useState<
    Record<number, boolean>
  >({});
  const [solvingQuestions, setSolvingQuestions] = useState<
    Record<number, boolean>
  >({});
  const [solveErrors, setSolveErrors] = useState<
    Record<number, string | null>
  >({});
  const inFlightSolveRef = useRef<Set<number>>(new Set());

  const [examExpiresAt, setExamExpiresAt] = useState<number | null>(null);
  const [isExamExpiredOnLoad, setIsExamExpiredOnLoad] = useState(false);
  const [draftRestoredNotice, setDraftRestoredNotice] = useState(false);

  const [showConfirmFinish, setShowConfirmFinish] = useState(false);
  const [isGrading, setIsGrading] = useState(false);
  const [gradingStatus, setGradingStatus] = useState(
    'AI sedang mengevaluasi jawabanmu...'
  );
  const [isExiting, setIsExiting] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [examResult, setExamResult] = useState<GradeResponse | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  // Refs for fresh state access inside async submit & unload handlers
  const draftHydratedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const examResultRef = useRef<GradeResponse | null>(null);
  const questionsRef = useRef<Question[]>(questions);
  const userAnswersRef = useRef<Record<number, UserAnswer>>(userAnswers);
  const latestDraftRef = useRef<CbtDraft>({
    userAnswers: {},
    flaggedQuestions: {},
    currentQIndex: 0,
    revealedSolutions: {},
    durationMinutes: safeDuration,
    expiresAt: null,
    updatedAt: 0,
  });
  const bgSolveAbortRef = useRef<AbortController | null>(null);
  const solvedNumbersRef = useRef<Set<number>>(
    new Set([
      ...(initialSolvedNumbers ?? []),
      ...(Array.isArray(tryout.questions) ? tryout.questions : [])
        .filter((q) => !questionNeedsSolution(q))
        .map((q) => q.number),
    ])
  );
  const submitSessionRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    questionsRef.current = questions;
    for (const q of questions) {
      if (!questionNeedsSolution(q)) {
        solvedNumbersRef.current.add(q.number);
      }
    }
  }, [questions]);

  useEffect(() => {
    userAnswersRef.current = userAnswers;
  }, [userAnswers]);

  useEffect(() => {
    examResultRef.current = examResult;
  }, [examResult]);

  // 1. Hydrate draft from localStorage on mount (refresh / tab-switch safe)
  useEffect(() => {
    draftHydratedRef.current = false;
    const saved = readDraftFromStorage(draftStorageKey);
    const maxIndex = Math.max(0, questionsRef.current.length - 1);

    if (saved) {
      const clampedIndex = Math.min(saved.currentQIndex, maxIndex);
      const hasAnySavedAnswers = Object.values(saved.userAnswers).some((ans) =>
        isQuestionAnswered(ans)
      );
      const hasAnySavedFlags = Object.values(saved.flaggedQuestions).some(Boolean);

      setUserAnswers(saved.userAnswers);
      userAnswersRef.current = saved.userAnswers;
      setFlaggedQuestions(saved.flaggedQuestions);
      setCurrentQIndex(clampedIndex);
      if (mode === 'practice' && saved.revealedSolutions) {
        setRevealedSolutions(saved.revealedSolutions);
      }
      if (hasAnySavedAnswers || hasAnySavedFlags) {
        setDraftRestoredNotice(true);
      }

      if (mode === 'exam') {
        if (
          typeof saved.expiresAt === 'number' &&
          saved.durationMinutes === safeDuration
        ) {
          setExamExpiresAt(saved.expiresAt);
          setIsExamExpiredOnLoad(saved.expiresAt <= Date.now());
          latestDraftRef.current = {
            ...saved,
            currentQIndex: clampedIndex,
            durationMinutes: safeDuration,
          };
        } else {
          const freshExpiresAt = Date.now() + safeDuration * 60 * 1000;
          setExamExpiresAt(freshExpiresAt);
          setIsExamExpiredOnLoad(false);
          latestDraftRef.current = {
            ...saved,
            currentQIndex: clampedIndex,
            durationMinutes: safeDuration,
            expiresAt: freshExpiresAt,
            updatedAt: Date.now(),
          };
        }
      } else {
        latestDraftRef.current = {
          ...saved,
          currentQIndex: clampedIndex,
        };
      }
    } else if (mode === 'exam') {
      const freshExpiresAt = Date.now() + safeDuration * 60 * 1000;
      setExamExpiresAt(freshExpiresAt);
      setIsExamExpiredOnLoad(false);
      latestDraftRef.current = {
        userAnswers: {},
        flaggedQuestions: {},
        currentQIndex: 0,
        durationMinutes: safeDuration,
        expiresAt: freshExpiresAt,
        updatedAt: Date.now(),
      };
    }

    draftHydratedRef.current = true;
  }, [draftStorageKey, mode, safeDuration]);

  // 2. Persist every state update to localStorage immediately
  useEffect(() => {
    if (!draftHydratedRef.current || examResult) return;

    const draft: CbtDraft = {
      userAnswers,
      flaggedQuestions,
      currentQIndex,
      ...(mode === 'practice' ? { revealedSolutions } : {}),
      ...(mode === 'exam'
        ? { durationMinutes: safeDuration, expiresAt: examExpiresAt }
        : {}),
      updatedAt: Date.now(),
    };
    latestDraftRef.current = draft;
    writeDraftToStorage(draftStorageKey, draft);
  }, [
    currentQIndex,
    draftStorageKey,
    examExpiresAt,
    examResult,
    flaggedQuestions,
    mode,
    revealedSolutions,
    safeDuration,
    userAnswers,
  ]);

  // 3. Flush draft on tab switch, pagehide, and beforeunload
  useEffect(() => {
    const flushDraft = () => {
      if (!draftHydratedRef.current || examResultRef.current) return;
      writeDraftToStorage(draftStorageKey, {
        ...latestDraftRef.current,
        updatedAt: Date.now(),
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushDraft();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushDraft);
    window.addEventListener('beforeunload', flushDraft);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushDraft);
      window.removeEventListener('beforeunload', flushDraft);
    };
  }, [draftStorageKey]);

  // 4. Silent background pre-solving so Submit is near-instant!
  useEffect(() => {
    if (examResult || isGrading || isExiting || questionsRef.current.length === 0) {
      return;
    }

    const controller = new AbortController();
    bgSolveAbortRef.current = controller;

    const runBackgroundPreSolve = async () => {
      // Wait briefly so initial paint & interactions have full priority
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (controller.signal.aborted) return;

      while (!controller.signal.aborted) {
        if (document.visibilityState === 'hidden') {
          await new Promise<void>((resolve) => {
            const onVisible = () => {
              if (document.visibilityState === 'visible') {
                document.removeEventListener('visibilitychange', onVisible);
                controller.signal.removeEventListener('abort', onAbort);
                resolve();
              }
            };
            const onAbort = () => {
              document.removeEventListener('visibilitychange', onVisible);
              resolve();
            };
            document.addEventListener('visibilitychange', onVisible);
            controller.signal.addEventListener('abort', onAbort, { once: true });
          });
          if (controller.signal.aborted) return;
        }

        const pendingNumbers = questionsRef.current
          .filter((q) => !solvedNumbersRef.current.has(q.number))
          .map((q) => q.number)
          .slice(0, BG_SOLVE_BATCH_SIZE);

        if (pendingNumbers.length === 0) return;

        const res = await fetchJsonWithRetry<{
          questions?: Question[];
          solvedNumbers?: number[];
        }>(
          '/api/tryout/solve',
          {
            tryoutId: tryout.id,
            questionNumbers: pendingNumbers,
            metaOnly: mode === 'exam',
          },
          {
            timeoutMs: 40_000,
            maxRetries: 0,
            signal: controller.signal,
          }
        );

        if (!res.ok || controller.signal.aborted) {
          // Stop quietly on any background failure; submit will handle remaining items
          return;
        }

        if (Array.isArray(res.data?.solvedNumbers)) {
          for (const num of res.data.solvedNumbers) {
            solvedNumbersRef.current.add(num);
          }
        } else if (Array.isArray(res.data?.questions)) {
          const updatedMap = new Map<number, Question>(
            res.data.questions.map((q) => [q.number, q])
          );
          for (const q of res.data.questions) {
            if (!questionNeedsSolution(q)) {
              solvedNumbersRef.current.add(q.number);
            }
          }
          setQuestions((prev) =>
            prev.map((q) => updatedMap.get(q.number) ?? q)
          );
        } else {
          for (const num of pendingNumbers) {
            solvedNumbersRef.current.add(num);
          }
        }

        // Small breathing pause between background batches
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    };

    void runBackgroundPreSolve();

    return () => {
      controller.abort();
      if (bgSolveAbortRef.current === controller) {
        bgSolveAbortRef.current = null;
      }
    };
  }, [examResult, isExiting, isGrading, mode, tryout.id]);

  const fetchSolutionForQuestion = useCallback(
    async (questionNumber: number) => {
      if (inFlightSolveRef.current.has(questionNumber)) return;
      inFlightSolveRef.current.add(questionNumber);
      setSolvingQuestions((prev) => ({ ...prev, [questionNumber]: true }));
      setSolveErrors((prev) => ({ ...prev, [questionNumber]: null }));

      try {
        const res = await fetchJsonWithRetry<{ questions?: Question[] }>(
          '/api/tryout/solve',
          {
            tryoutId: tryout.id,
            questionNumbers: [questionNumber],
          },
          {
            timeoutMs: 35_000,
            maxRetries: 1,
          }
        );

        if (!res.ok || !Array.isArray(res.data?.questions)) {
          setSolveErrors((prev) => ({
            ...prev,
            [questionNumber]:
              res.errorMessage ||
              'Gagal memuat pembahasan AI. Silakan coba lagi.',
          }));
          return;
        }

        const updatedMap = new Map<number, Question>(
          res.data.questions.map((q) => [q.number, q])
        );
        for (const q of res.data.questions) {
          if (!questionNeedsSolution(q)) {
            solvedNumbersRef.current.add(q.number);
          }
        }
        setQuestions((prev) =>
          prev.map((q) => updatedMap.get(q.number) ?? q)
        );
      } finally {
        inFlightSolveRef.current.delete(questionNumber);
        setSolvingQuestions((prev) => ({ ...prev, [questionNumber]: false }));
      }
    },
    [tryout.id]
  );

  // 5. Optimized, chunked, auto-retrying submit for BOTH exam & practice modes
  const handleSubmitSession = useCallback(async () => {
    if (isSubmittingRef.current) return;

    // Immediately flush latest answers to localStorage before network work
    if (draftHydratedRef.current) {
      writeDraftToStorage(draftStorageKey, {
        ...latestDraftRef.current,
        userAnswers: userAnswersRef.current,
        updatedAt: Date.now(),
      });
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setShowConfirmFinish(false);
      setGradeError(
        'Kamu sedang offline. Jawabanmu aman tersimpan — sambungkan kembali internet lalu klik "Coba Kirim Ulang".'
      );
      return;
    }

    isSubmittingRef.current = true;
    bgSolveAbortRef.current?.abort();
    setShowConfirmFinish(false);
    setGradeError(null);
    setIsGrading(true);

    try {
      // Step A: Prepare any remaining unsolved questions in small fast chunks
      // so submit never hits long single-request timeouts on laggy connections.
      const remainingUnsolved = questionsRef.current
        .filter((q) => !solvedNumbersRef.current.has(q.number))
        .map((q) => q.number);

      if (remainingUnsolved.length > 0) {
        let preparedCount = 0;
        for (
          let i = 0;
          i < remainingUnsolved.length;
          i += SUBMIT_SOLVE_CHUNK_SIZE
        ) {
          const chunk = remainingUnsolved.slice(i, i + SUBMIT_SOLVE_CHUNK_SIZE);
          setGradingStatus(
            `Menyiapkan kunci jawaban & pembahasan (${preparedCount}/${remainingUnsolved.length} soal)...`
          );

          const solveRes = await fetchJsonWithRetry<{
            questions?: Question[];
            solvedNumbers?: number[];
          }>(
            '/api/tryout/solve',
            {
              tryoutId: tryout.id,
              questionNumbers: chunk,
              metaOnly: mode === 'exam',
            },
            {
              timeoutMs: 45_000,
              maxRetries: 2,
              onRetry: (attempt, maxRetries) => {
                setGradingStatus(
                  `Koneksi agak lambat, mencoba ulang menyiapkan soal (${attempt}/${maxRetries})...`
                );
              },
            }
          );

          if (!solveRes.ok) {
            setGradeError(
              solveRes.errorMessage ||
                'AI gagal menyiapkan kunci jawaban. Jawabanmu tetap tersimpan, silakan klik Coba Kirim Ulang.'
            );
            return;
          }

          if (Array.isArray(solveRes.data?.solvedNumbers)) {
            for (const num of solveRes.data.solvedNumbers) {
              solvedNumbersRef.current.add(num);
            }
          } else {
            for (const num of chunk) {
              solvedNumbersRef.current.add(num);
            }
          }

          if (Array.isArray(solveRes.data?.questions)) {
            const updatedMap = new Map<number, Question>(
              solveRes.data.questions.map((q) => [q.number, q])
            );
            setQuestions((prev) =>
              prev.map((q) => updatedMap.get(q.number) ?? q)
            );
          }

          preparedCount += chunk.length;
        }
      }

      // Step B: Grade answers (now super fast because solutions are already cached!)
      setGradingStatus(
        mode === 'exam'
          ? 'Mengoreksi jawaban & menyimpan skor akhir...'
          : 'Mengoreksi jawaban & menyiapkan review pembahasan...'
      );

      const gradeRes = await fetchJsonWithRetry<GradeResponse>(
        '/api/tryout/grade',
        {
          tryoutId: tryout.id,
          userAnswers: userAnswersRef.current,
          mode,
        },
        {
          timeoutMs: 40_000,
          maxRetries: 2,
          onRetry: (attempt, maxRetries) => {
            setGradingStatus(
              `Koneksi sedang padat, mencoba mengirim ulang (${attempt}/${maxRetries})...`
            );
          },
        }
      );

      if (
        !gradeRes.ok ||
        !gradeRes.data ||
        typeof gradeRes.data.scorePercentage !== 'number'
      ) {
        setGradeError(
          gradeRes.errorMessage ||
            'Gagal mengevaluasi jawaban. Jawabanmu tetap tersimpan, silakan coba kirim ulang.'
        );
        return;
      }

      const gradeData = gradeRes.data;
      if (Array.isArray(gradeData.questions) && gradeData.questions.length > 0) {
        setQuestions(gradeData.questions);
      }

      clearDraftFromStorage(draftStorageKey);
      setDraftRestoredNotice(false);
      setIsExamExpiredOnLoad(false);
      setReviewFilter('all');
      setExamResult(gradeData);

      if (mode === 'exam') {
        router.refresh();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      isSubmittingRef.current = false;
      setIsGrading(false);
    }
  }, [draftStorageKey, mode, router, tryout.id]);

  useEffect(() => {
    submitSessionRef.current = handleSubmitSession;
  }, [handleSubmitSession]);

  const handleTriggerExpire = useCallback(() => {
    void submitSessionRef.current();
  }, []);

  const handleAnswerChange = (question: Question, value: string) => {
    if (question.type === 'multiple_choice') {
      setUserAnswers((prev) => {
        const current = prev[question.number];
        const currentArr = Array.isArray(current) ? current : [];
        const updated = currentArr.includes(value)
          ? currentArr.filter((v) => v !== value)
          : [...currentArr, value].sort();
        const next = { ...prev, [question.number]: updated };
        userAnswersRef.current = next;
        return next;
      });
    } else if (question.type === 'single_choice') {
      setUserAnswers((prev) => {
        if (prev[question.number] === value) {
          const next = { ...prev };
          delete next[question.number];
          userAnswersRef.current = next;
          return next;
        }
        const next = { ...prev, [question.number]: value };
        userAnswersRef.current = next;
        return next;
      });
    } else {
      setUserAnswers((prev) => {
        const next = { ...prev, [question.number]: value };
        userAnswersRef.current = next;
        return next;
      });
    }
  };

  const handleSubAnswerChange = (
    questionNumber: number,
    subLabel: string,
    value: string
  ) => {
    setUserAnswers((prev) => {
      const existing = prev[questionNumber];
      const currentRecord =
        existing && typeof existing === 'object' && !Array.isArray(existing)
          ? existing
          : {};
      const next = {
        ...prev,
        [questionNumber]: {
          ...currentRecord,
          [subLabel]: value,
        },
      };
      userAnswersRef.current = next;
      return next;
    });
  };

  const handleRetakeSession = () => {
    isSubmittingRef.current = false;
    clearDraftFromStorage(draftStorageKey);
    setExamResult(null);
    setGradeError(null);
    setDraftRestoredNotice(false);
    setReviewFilter('all');
    setUserAnswers({});
    userAnswersRef.current = {};
    setFlaggedQuestions({});
    setRevealedSolutions({});
    setSolveErrors({});
    setCurrentQIndex(0);
    setIsExamExpiredOnLoad(false);
    if (mode === 'exam') {
      setExamExpiresAt(Date.now() + safeDuration * 60 * 1000);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackToDashboard = () => {
    if (isExiting) return;
    bgSolveAbortRef.current?.abort();
    setIsExiting(true);
    setShowConfirmFinish(false);
    router.push(backHref);
  };

  if (isExiting) {
    return <ExitingDashboardSkeleton isOwner={isOwner} />;
  }

  const answeredCount = questions.filter((q) =>
    isQuestionAnswered(userAnswers[q.number])
  ).length;
  const flaggedCount = questions.filter((q) => flaggedQuestions[q.number]).length;
  const currentQ = questions[currentQIndex];

  if (questions.length === 0) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-8 max-w-md w-full text-center space-y-4">
          <h1 className="text-base font-semibold text-slate-900">
            Paket tryout ini belum memiliki soal
          </h1>
          <button
            type="button"
            onClick={handleBackToDashboard}
            className="px-4 py-2 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl transition cursor-pointer"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    );
  }

  const questionByNumber = new Map<number, Question>(
    questions.map((q) => [q.number, q])
  );

  // Derived result metrics (for both exam & practice modes)
  const correctCount = examResult?.correctCount ?? 0;
  const totalGradedItems = examResult?.totalQuestions ?? 0;
  const wrongCount = Math.max(0, totalGradedItems - correctCount);
  const correctPercentage = examResult?.scorePercentage ?? 0;
  const wrongPercentage =
    totalGradedItems > 0 ? Math.max(0, 100 - correctPercentage) : 0;

  const correctQuestionCardsCount = examResult
    ? examResult.gradedDetails.filter((d) => d.isCorrect).length
    : 0;
  const wrongQuestionCardsCount = examResult
    ? examResult.gradedDetails.length - correctQuestionCardsCount
    : 0;

  const filteredGradedDetails = examResult
    ? examResult.gradedDetails.filter((d) => {
        if (reviewFilter === 'correct') return d.isCorrect;
        if (reviewFilter === 'wrong') return !d.isCorrect;
        return true;
      })
    : [];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col">
      {/* Top CBT Header */}
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleBackToDashboard}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition shrink-0 cursor-pointer"
            title="Kembali ke Dashboard"
            aria-label="Kembali ke Dashboard"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate">
              {tryout.title}
            </h1>
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                mode === 'exam'
                  ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                  : 'bg-blue-50 text-[#1D63FF] border border-blue-200/70'
              }`}
            >
              {mode === 'exam' ? 'Mode Ujian' : 'Mode Latihan'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {mode === 'exam' && !examResult && (
            <ExamCountdownTimer
              expiresAt={examExpiresAt}
              fallbackSeconds={safeDuration * 60}
              paused={isGrading || isExiting || questions.length === 0}
              skipInitialExpire={isExamExpiredOnLoad}
              onExpire={handleTriggerExpire}
            />
          )}

          {!examResult ? (
            <button
              type="button"
              onClick={() => setShowConfirmFinish(true)}
              disabled={isGrading}
              className="px-4 py-1.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-50 cursor-pointer"
            >
              {isGrading
                ? 'Mengoreksi...'
                : mode === 'exam'
                  ? 'Selesai Ujian'
                  : 'Selesai Latihan'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleBackToDashboard}
              className="px-4 py-1.5 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition cursor-pointer"
            >
              {isOwner ? 'Kembali ke My Tryout' : 'Kembali ke Shared Tryout'}
            </button>
          )}
        </div>
      </header>

      {/* Grading Loading State */}
      {isGrading && (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <Loader2 className="w-9 h-9 text-[#1D63FF] animate-spin mb-3" />
          <p className="text-sm font-semibold text-slate-800">{gradingStatus}</p>
          <p className="text-xs text-slate-400 mt-1">
            Jawabanmu sudah tersimpan aman. Mohon tunggu sebentar...
          </p>
        </div>
      )}

      {/* Unified Result & Answer Review Screen (Both Mode Ujian & Mode Latihan) */}
      {!isGrading && examResult && (
        <main className="max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                    mode === 'exam'
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200/70'
                      : 'text-[#1D63FF] bg-blue-50 border-blue-200/70'
                  }`}
                >
                  {mode === 'exam'
                    ? 'Tersimpan ke Riwayat Nilai'
                    : 'Hasil Mode Latihan'}
                </span>
                <h2 className="text-xl font-bold text-slate-900 mt-2">
                  {tryout.title}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Kamu menjawab benar{' '}
                  <strong className="text-emerald-700">{correctCount}</strong>{' '}
                  dan salah{' '}
                  <strong className="text-red-600">{wrongCount}</strong> dari{' '}
                  <strong className="text-slate-800">{totalGradedItems}</strong>{' '}
                  soal.
                </p>
              </div>

              <div className="text-center bg-blue-50/80 border border-blue-100 px-6 py-4 rounded-2xl shrink-0">
                <div className="text-3xl font-bold text-[#1D63FF]">
                  {correctPercentage}%
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-0.5">
                  Skor Akhir
                </div>
              </div>
            </div>

            {/* Correct vs Wrong Percentage Breakdown */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="w-full h-2.5 rounded-full bg-red-100 overflow-hidden flex">
                <div
                  className="bg-emerald-500 h-full transition-all duration-500"
                  style={{ width: `${correctPercentage}%` }}
                  aria-label={`Benar ${correctPercentage}%`}
                />
                <div
                  className="bg-red-400 h-full transition-all duration-500"
                  style={{ width: `${wrongPercentage}%` }}
                  aria-label={`Salah ${wrongPercentage}%`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Benar</span>
                  </div>
                  <div className="text-xs font-bold text-emerald-700">
                    {correctPercentage}%{' '}
                    <span className="font-medium text-emerald-600">
                      ({correctCount}/{totalGradedItems})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-red-50/70 border border-red-200/70">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-700">
                    <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                    <span>Salah / Kosong</span>
                  </div>
                  <div className="text-xs font-bold text-red-600">
                    {wrongPercentage}%{' '}
                    <span className="font-medium text-red-500">
                      ({wrongCount}/{totalGradedItems})
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleRetakeSession}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {mode === 'exam' ? 'Ulangi Ujian' : 'Ulangi Latihan'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleBackToDashboard}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white transition cursor-pointer"
              >
                <span>Kembali ke Dashboard</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                Tinjauan Jawaban &amp; Pembahasan
              </h3>

              <div className="inline-flex items-center gap-1 bg-white border border-slate-200/80 p-1 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setReviewFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                    reviewFilter === 'all'
                      ? 'bg-[#1D63FF] text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Semua ({examResult.gradedDetails.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter('correct')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                    reviewFilter === 'correct'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Benar ({correctQuestionCardsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter('wrong')}
                  className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                    reviewFilter === 'wrong'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Salah ({wrongQuestionCardsCount})
                </button>
              </div>
            </div>

            {filteredGradedDetails.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/70 p-6 text-center text-xs text-slate-500">
                Tidak ada soal pada filter ini.
              </div>
            ) : (
              filteredGradedDetails.map((detail) => {
                const question = questionByNumber.get(detail.number);
                if (!question) return null;
                const userAnsDisplay = formatAnswerDisplay(detail.userAnswer);
                const hasSubDetails =
                  Array.isArray(detail.subDetails) &&
                  detail.subDetails.length > 0;
                const subCorrectCount = hasSubDetails
                  ? detail.subDetails!.filter((s) => s.isCorrect).length
                  : 0;
                const subTotalCount = hasSubDetails
                  ? detail.subDetails!.length
                  : 0;

                return (
                  <div
                    key={question.number}
                    className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5"
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold bg-slate-100 text-slate-700 px-2.5 py-0.5 rounded-lg">
                          Soal {question.number}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {getQuestionTypeBadge(question.type)}
                        </span>
                      </div>
                      {hasSubDetails ? (
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            subCorrectCount === subTotalCount
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                              : subCorrectCount > 0
                                ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                                : 'bg-red-50 text-red-600 border border-red-200/70'
                          }`}
                        >
                          {subCorrectCount}/{subTotalCount} Subsoal Benar
                        </span>
                      ) : (
                        <span
                          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                            detail.isCorrect
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                              : 'bg-red-50 text-red-600 border border-red-200/70'
                          }`}
                        >
                          {detail.isCorrect ? 'Benar' : 'Kurang Tepat'}
                        </span>
                      )}
                    </div>

                    <div className="text-sm text-slate-800 leading-relaxed mb-3 whitespace-pre-line">
                      <LatexText text={question.question_text} />
                    </div>

                    {question.image_url &&
                      !hasEmbeddedTable(question.question_text) && (
                        <div className="mb-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={question.image_url}
                            alt={`Ilustrasi Soal ${question.number}`}
                            className="max-h-72 w-auto max-w-full rounded-xl border border-slate-200/80 bg-white p-2 object-contain"
                          />
                        </div>
                      )}

                    {hasSubDetails ? (
                      <div className="space-y-2 mb-3">
                        {detail.subDetails!.map((sub) => (
                          <div
                            key={sub.label}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/60"
                          >
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-bold uppercase text-[#1D63FF] shrink-0">
                                {sub.label}.
                              </span>
                              <span className="text-slate-500 shrink-0">
                                Jawabanmu:
                              </span>
                              <span className="font-semibold text-slate-900 break-words">
                                {sub.userAnswer ? (
                                  <LatexText text={sub.userAnswer} />
                                ) : (
                                  'Tidak dijawab'
                                )}
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                sub.isCorrect
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                  : 'bg-red-50 text-red-600 border border-red-200/70'
                              }`}
                            >
                              {sub.isCorrect ? 'Benar' : 'Kurang Tepat'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/60 inline-block">
                        <span className="text-slate-500">Jawabanmu: </span>
                        <span className="font-semibold text-slate-900">
                          {userAnsDisplay ? (
                            <LatexText text={userAnsDisplay} />
                          ) : (
                            'Tidak dijawab'
                          )}
                        </span>
                      </div>
                    )}

                    <AnswerComparisonBox question={question} />
                  </div>
                );
              })
            )}
          </div>
        </main>
      )}

      {/* Active CBT Session */}
      {!isGrading && !examResult && currentQ && (
        <main className="max-w-5xl w-full mx-auto p-4 sm:p-6 flex-1 space-y-4">
          {isExamExpiredOnLoad && mode === 'exam' && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Waktu ujian telah habis, tetapi seluruh jawabanmu masih
                  tersimpan. Klik tombol di samping untuk mengumpulkan dan
                  melihat hasil.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition shrink-0 cursor-pointer"
              >
                Kumpulkan Sekarang
              </button>
            </div>
          )}

          {draftRestoredNotice && !gradeError && (
            <div className="p-3 rounded-xl bg-blue-50/80 border border-blue-200/70 text-[#1D63FF] text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CloudCheck className="w-4 h-4 shrink-0" />
                <span>
                  Jawaban sebelumnya otomatis dipulihkan. Progresmu tersimpan
                  aman meski halaman di-refresh atau pindah tab.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDraftRestoredNotice(false)}
                className="text-[11px] font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {gradeError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200/80 text-red-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{gradeError}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="px-3 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg transition shrink-0 cursor-pointer"
              >
                Coba Kirim Ulang
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Main Left Question Panel */}
            <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold bg-blue-50 text-[#1D63FF] px-3 py-1 rounded-lg">
                    Soal No. {currentQ.number}
                  </span>
                  <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                    {getQuestionTypeBadge(currentQ.type)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setFlaggedQuestions((prev) => ({
                      ...prev,
                      [currentQ.number]: !prev[currentQ.number],
                    }))
                  }
                  className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                    flaggedQuestions[currentQ.number]
                      ? 'bg-amber-50 text-amber-700 border-amber-300'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Ragu-ragu</span>
                </button>
              </div>

              {/* Question Text */}
              <div className="text-sm sm:text-[15px] text-slate-800 leading-relaxed mb-5 whitespace-pre-line">
                <LatexText text={currentQ.question_text} />
              </div>

              {/* Question Diagram / Image (hidden when question already renders a table) */}
              {currentQ.image_url && !hasEmbeddedTable(currentQ.question_text) && (
                <div className="mb-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={currentQ.image_url}
                    alt={`Gambar Soal ${currentQ.number}`}
                    className="max-h-80 w-auto max-w-full rounded-xl border border-slate-200/80 bg-white p-2 object-contain"
                  />
                </div>
              )}

              {/* Type 1: Single Choice */}
              {currentQ.type === 'single_choice' && currentQ.options && (
                <div className="space-y-2.5">
                  {OPTION_KEYS.map((key) => {
                    const label = currentQ.options?.[key];
                    const optionImageUrl = currentQ.option_images?.[key];
                    if (!label && !optionImageUrl) return null;
                    const isSelected = userAnswers[currentQ.number] === key;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleAnswerChange(currentQ, key)}
                        className={`w-full text-left p-3.5 rounded-xl border text-sm flex items-start gap-3 transition cursor-pointer ${
                          isSelected
                            ? 'border-[#1D63FF] bg-blue-50/50 text-slate-900 font-medium'
                            : 'border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                            isSelected
                              ? 'bg-[#1D63FF] text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {key}
                        </span>
                        <div className="pt-0.5 leading-relaxed space-y-2 min-w-0 flex-1">
                          {label && (
                            <div>
                              <LatexText text={label} />
                            </div>
                          )}
                          {optionImageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={optionImageUrl}
                              alt={`Gambar Pilihan ${key}`}
                              className="max-h-48 w-auto max-w-full rounded-lg border border-slate-200/80 bg-white p-1.5 object-contain"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 2: Multiple Choice */}
              {currentQ.type === 'multiple_choice' && currentQ.options && (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-400 mb-2">
                    *Kamu dapat memilih lebih dari satu jawaban yang benar
                  </p>
                  {OPTION_KEYS.map((key) => {
                    const label = currentQ.options?.[key];
                    const optionImageUrl = currentQ.option_images?.[key];
                    if (!label && !optionImageUrl) return null;
                    const rawSelected = userAnswers[currentQ.number];
                    const selectedList = Array.isArray(rawSelected)
                      ? rawSelected
                      : [];
                    const isChecked = selectedList.includes(key);

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleAnswerChange(currentQ, key)}
                        className={`w-full text-left p-3.5 rounded-xl border text-sm flex items-start gap-3 transition cursor-pointer ${
                          isChecked
                            ? 'border-[#1D63FF] bg-blue-50/50 text-slate-900 font-medium'
                            : 'border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/70 text-slate-700'
                        }`}
                      >
                        <div className="pt-0.5 text-[#1D63FF] shrink-0">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <span className="font-semibold text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded shrink-0">
                          {key}
                        </span>
                        <div className="pt-0.5 leading-relaxed space-y-2 min-w-0 flex-1">
                          {label && (
                            <div>
                              <LatexText text={label} />
                            </div>
                          )}
                          {optionImageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={optionImageUrl}
                              alt={`Gambar Pilihan ${key}`}
                              className="max-h-48 w-auto max-w-full rounded-lg border border-slate-200/80 bg-white p-1.5 object-contain"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 3: Short Answer (with optional multi-part sub-questions a, b, c...) */}
              {currentQ.type === 'short_answer' &&
                (Array.isArray(currentQ.sub_questions) &&
                currentQ.sub_questions.length > 0 ? (
                  <div className="space-y-4">
                    {currentQ.sub_questions.map((sub) => {
                      const existing = userAnswers[currentQ.number];
                      const subValue =
                        existing &&
                        typeof existing === 'object' &&
                        !Array.isArray(existing)
                          ? existing[sub.label] ?? ''
                          : '';

                      return (
                        <div
                          key={sub.label}
                          className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-2.5"
                        >
                          <label
                            htmlFor={`sub-answer-${currentQ.number}-${sub.label}`}
                            className="flex items-start gap-2.5 text-sm text-slate-800 leading-relaxed"
                          >
                            <span className="w-6 h-6 rounded-lg bg-blue-50 text-[#1D63FF] font-bold text-xs flex items-center justify-center shrink-0 uppercase mt-0.5">
                              {sub.label}
                            </span>
                            <span className="whitespace-pre-line">
                              <LatexText text={sub.prompt} />
                            </span>
                          </label>
                          <input
                            id={`sub-answer-${currentQ.number}-${sub.label}`}
                            type="text"
                            placeholder={`Tulis jawaban bagian ${sub.label}...`}
                            value={subValue}
                            onChange={(e) =>
                              handleSubAnswerChange(
                                currentQ.number,
                                sub.label,
                                e.target.value
                              )
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor={`short-answer-${currentQ.number}`}
                      className="block text-xs font-medium text-slate-500 mb-2"
                    >
                      Ketik jawaban singkatmu di bawah ini:
                    </label>
                    <input
                      id={`short-answer-${currentQ.number}`}
                      type="text"
                      placeholder="Tulis jawaban..."
                      value={
                        typeof userAnswers[currentQ.number] === 'string'
                          ? (userAnswers[currentQ.number] as string)
                          : ''
                      }
                      onChange={(e) => handleAnswerChange(currentQ, e.target.value)}
                      className="w-full px-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                ))}

              {/* Mode Latihan: Toggle Solution */}
              {mode === 'practice' && (
                <div className="mt-6 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      const nextRevealed = !revealedSolutions[currentQ.number];
                      setRevealedSolutions((prev) => ({
                        ...prev,
                        [currentQ.number]: nextRevealed,
                      }));
                      if (nextRevealed && questionNeedsSolution(currentQ)) {
                        void fetchSolutionForQuestion(currentQ.number);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-700 transition cursor-pointer"
                  >
                    {revealedSolutions[currentQ.number] ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Sembunyikan Solusi</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 text-[#1D63FF]" />
                        <span>Lihat Solusi</span>
                      </>
                    )}
                  </button>

                  {revealedSolutions[currentQ.number] && (
                    <AnswerComparisonBox
                      question={currentQ}
                      isLoading={Boolean(solvingQuestions[currentQ.number])}
                      error={solveErrors[currentQ.number] ?? null}
                      onRetry={() => void fetchSolutionForQuestion(currentQ.number)}
                    />
                  )}
                </div>
              )}

              {/* Prev / Next Navigation */}
              <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={currentQIndex === 0}
                  onClick={() => setCurrentQIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                {currentQIndex === questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setShowConfirmFinish(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white shadow-sm transition cursor-pointer"
                  >
                    <span>
                      {mode === 'exam' ? 'Selesai Ujian' : 'Selesai Latihan'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentQIndex((i) =>
                        Math.min(questions.length - 1, i + 1)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Right Sidebar: Question Navigator */}
            <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5 lg:sticky lg:top-20">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                  Navigasi Soal
                </h3>
                <span className="text-[11px] font-medium text-slate-500">
                  {answeredCount}/{questions.length} terjawab
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2">
                {questions.map((q, idx) => {
                  const isAnswered = isQuestionAnswered(userAnswers[q.number]);
                  const isFlagged = Boolean(flaggedQuestions[q.number]);
                  const isCurrent = idx === currentQIndex;

                  let btnStyle =
                    'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100';
                  if (isFlagged) {
                    btnStyle = 'bg-amber-50 text-amber-700 border-amber-300';
                  } else if (isAnswered) {
                    btnStyle = 'bg-[#1D63FF] text-white border-[#1D63FF]';
                  }

                  return (
                    <button
                      key={q.number}
                      type="button"
                      onClick={() => setCurrentQIndex(idx)}
                      className={`h-9 rounded-xl text-xs font-semibold border transition cursor-pointer ${btnStyle} ${
                        isCurrent ? 'ring-2 ring-blue-300 ring-offset-1' : ''
                      }`}
                    >
                      {q.number}
                    </button>
                  );
                })}
              </div>

              {/* Status Legend */}
              <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-500">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-[#1D63FF] inline-block" />
                  <span>Terjawab</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-amber-100 border border-amber-300 inline-block" />
                  <span>Ragu-ragu</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-slate-100 border border-slate-200 inline-block" />
                  <span>Belum</span>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-emerald-700">
                <CloudCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Jawaban tersimpan otomatis di perangkat ini</span>
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* Finish Confirmation Modal (Both Mode Ujian & Mode Latihan) */}
      {showConfirmFinish && !examResult && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setShowConfirmFinish(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200/80 shadow-xl w-full max-w-sm p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {mode === 'exam'
                  ? 'Kumpulkan Jawaban Ujian?'
                  : 'Selesaikan Sesi Latihan?'}
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {mode === 'exam'
                  ? 'Jawabanmu akan langsung dikoreksi dan skor akhir akan disimpan ke riwayat nilai.'
                  : 'Jawabanmu akan dikoreksi untuk menampilkan persentase benar/salah serta pembahasan lengkap seluruh soal.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/70 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Soal terjawab</span>
                <span className="font-semibold text-slate-800">
                  {answeredCount} / {questions.length}
                </span>
              </div>
              {questions.length - answeredCount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Belum dijawab</span>
                  <span className="font-semibold text-red-600">
                    {questions.length - answeredCount} soal
                  </span>
                </div>
              )}
              {flaggedCount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Ditandai Ragu-ragu</span>
                  <span className="font-semibold text-amber-600">
                    {flaggedCount} soal
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConfirmFinish(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="px-4 py-2 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition cursor-pointer"
              >
                {mode === 'exam' ? 'Ya, Kumpulkan' : 'Ya, Selesai & Koreksi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
