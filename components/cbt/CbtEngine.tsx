'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudCheck,
  Eye,
  EyeOff,
  Flag,
  History,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  GradeResponse,
  Question,
  QuestionType,
  Tryout,
  UserAnswer,
} from '@/types/examify';
import { formatDurationId } from '@/lib/format';
import { LatexText, hasEmbeddedTable } from '@/components/LatexText';
import { Segmented } from '@/components/ui/Primitives';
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
  startedAt?: number;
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
      startedAt:
        typeof parsed.startedAt === 'number' && Number.isFinite(parsed.startedAt)
          ? parsed.startedAt
          : undefined,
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
      return {
        ok: false,
        status: 0,
        data: null,
        errorMessage: 'Permintaan dibatalkan.',
      };
    }

    if (attempt > 0) {
      onRetry?.(attempt, maxRetries);
      await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
      if (signal?.aborted) {
        return {
          ok: false,
          status: 0,
          data: null,
          errorMessage: 'Permintaan dibatalkan.',
        };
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
        return {
          ok: false,
          status: 0,
          data: null,
          errorMessage: 'Permintaan dibatalkan.',
        };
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

  const [timeLeftSeconds, setTimeLeftSeconds] =
    useState<number>(fallbackSeconds);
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
      if (document.visibilityState === 'visible') tick();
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
      className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-[13px] font-semibold jk-mono border ${
        isLow
          ? 'bg-[var(--jk-red-soft)] text-[var(--jk-red)] border-[var(--jk-red)]/35 animate-pulse'
          : 'bg-[var(--jk-sunken)] text-[var(--jk-ink)] border-[var(--jk-line)]'
      }`}
      aria-label="Sisa waktu ujian"
    >
      <Clock
        className={`w-3.5 h-3.5 ${
          isLow ? 'text-[var(--jk-red)]' : 'text-[var(--jk-brand)]'
        }`}
      />
      <span>{formatTimer(timeLeftSeconds)}</span>
    </div>
  );
});

const PracticeElapsedTimer = React.memo(function PracticeElapsedTimer({
  startedAt,
  paused,
}: {
  startedAt: number | null;
  paused: boolean;
}) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (paused || startedAt === null) return;
    const tick = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [paused, startedAt]);

  return (
    <div
      className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-[13px] font-semibold jk-mono border border-[var(--jk-line)] bg-[var(--jk-sunken)] text-[var(--jk-ink-2)]"
      title="Waktu berjalan"
      aria-label="Waktu berjalan"
    >
      <Clock className="w-3.5 h-3.5 text-[var(--jk-muted)]" />
      <span>{formatTimer(elapsed)}</span>
    </div>
  );
});

function getQuestionTypeBadge(type: QuestionType): string {
  if (type === 'single_choice') return 'Pilihan ganda';
  if (type === 'multiple_choice') return 'Pilih lebih dari satu';
  return 'Isian singkat';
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
    Math.min(
      240,
      Number.isFinite(durationMinutes) ? Math.round(durationMinutes) : 15
    )
  );
  const draftStorageKey = useMemo(
    () => getDraftStorageKey(userId, tryout.id, mode),
    [userId, tryout.id, mode]
  );

  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<number, UserAnswer>>(
    {}
  );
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

  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);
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
  const [completedDurationSeconds, setCompletedDurationSeconds] = useState<
    number | null
  >(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  const draftHydratedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const sessionStartedAtRef = useRef<number>(0);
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
    startedAt: 0,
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

  // 1. Hydrate draft from localStorage on mount
  useEffect(() => {
    draftHydratedRef.current = false;
    const saved = readDraftFromStorage(draftStorageKey);
    const maxIndex = Math.max(0, questionsRef.current.length - 1);
    const now = Date.now();

    if (saved) {
      const clampedIndex = Math.min(saved.currentQIndex, maxIndex);
      const hasAnySavedAnswers = Object.values(saved.userAnswers).some((ans) =>
        isQuestionAnswered(ans)
      );
      const hasAnySavedFlags = Object.values(saved.flaggedQuestions).some(
        Boolean
      );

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
          const restoredStart =
            saved.startedAt ?? saved.expiresAt - safeDuration * 60 * 1000;
          sessionStartedAtRef.current = restoredStart;
          setSessionStartedAt(restoredStart);
          setExamExpiresAt(saved.expiresAt);
          setIsExamExpiredOnLoad(saved.expiresAt <= now);
          latestDraftRef.current = {
            ...saved,
            currentQIndex: clampedIndex,
            durationMinutes: safeDuration,
            startedAt: restoredStart,
          };
        } else {
          const freshExpiresAt = now + safeDuration * 60 * 1000;
          sessionStartedAtRef.current = now;
          setSessionStartedAt(now);
          setExamExpiresAt(freshExpiresAt);
          setIsExamExpiredOnLoad(false);
          latestDraftRef.current = {
            ...saved,
            currentQIndex: clampedIndex,
            durationMinutes: safeDuration,
            expiresAt: freshExpiresAt,
            startedAt: now,
            updatedAt: now,
          };
        }
      } else {
        const restoredStart = saved.startedAt ?? now;
        sessionStartedAtRef.current = restoredStart;
        setSessionStartedAt(restoredStart);
        latestDraftRef.current = {
          ...saved,
          currentQIndex: clampedIndex,
          startedAt: restoredStart,
        };
      }
    } else {
      sessionStartedAtRef.current = now;
      setSessionStartedAt(now);
      if (mode === 'exam') {
        const freshExpiresAt = now + safeDuration * 60 * 1000;
        setExamExpiresAt(freshExpiresAt);
        setIsExamExpiredOnLoad(false);
        latestDraftRef.current = {
          userAnswers: {},
          flaggedQuestions: {},
          currentQIndex: 0,
          durationMinutes: safeDuration,
          expiresAt: freshExpiresAt,
          startedAt: now,
          updatedAt: now,
        };
      } else {
        latestDraftRef.current = {
          userAnswers: {},
          flaggedQuestions: {},
          currentQIndex: 0,
          revealedSolutions: {},
          startedAt: now,
          updatedAt: now,
        };
      }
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
      startedAt: sessionStartedAtRef.current,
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
      if (document.visibilityState === 'hidden') flushDraft();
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

  // 4. Silent background pre-solving so Submit is near-instant
  useEffect(() => {
    if (
      examResult ||
      isGrading ||
      isExiting ||
      questionsRef.current.length === 0
    ) {
      return;
    }

    const controller = new AbortController();
    bgSolveAbortRef.current = controller;

    const runBackgroundPreSolve = async () => {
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
            controller.signal.addEventListener('abort', onAbort, {
              once: true,
            });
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

        if (!res.ok || controller.signal.aborted) return;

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

  // 5. Chunked, auto-retrying submit for BOTH exam & practice modes (saving elapsed duration!)
  const handleSubmitSession = useCallback(async () => {
    if (isSubmittingRef.current) return;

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

    const startedAt = sessionStartedAtRef.current || Date.now();
    const rawElapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const computedDurationSeconds =
      mode === 'exam' ? Math.min(safeDuration * 60, rawElapsed) : rawElapsed;

    isSubmittingRef.current = true;
    bgSolveAbortRef.current?.abort();
    setShowConfirmFinish(false);
    setGradeError(null);
    setIsGrading(true);

    try {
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

      setGradingStatus(
        mode === 'exam'
          ? 'Mengoreksi jawaban & menyimpan skor akhir...'
          : 'Mengoreksi jawaban & menyimpan riwayat latihan...'
      );

      const gradeRes = await fetchJsonWithRetry<GradeResponse>(
        '/api/tryout/grade',
        {
          tryoutId: tryout.id,
          userAnswers: userAnswersRef.current,
          mode,
          durationSeconds: computedDurationSeconds,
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
      setCompletedDurationSeconds(
        typeof gradeData.durationSeconds === 'number'
          ? gradeData.durationSeconds
          : computedDurationSeconds
      );
      setExamResult(gradeData);

      router.refresh();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      isSubmittingRef.current = false;
      setIsGrading(false);
    }
  }, [draftStorageKey, mode, router, safeDuration, tryout.id]);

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
    const now = Date.now();
    isSubmittingRef.current = false;
    clearDraftFromStorage(draftStorageKey);
    setExamResult(null);
    setCompletedDurationSeconds(null);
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
    sessionStartedAtRef.current = now;
    setSessionStartedAt(now);
    if (mode === 'exam') {
      setExamExpiresAt(now + safeDuration * 60 * 1000);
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
  const flaggedCount = questions.filter(
    (q) => flaggedQuestions[q.number]
  ).length;
  const currentQ = questions[currentQIndex];

  if (questions.length === 0) {
    return (
      <div className="min-h-screen bg-[var(--jk-paper)] flex items-center justify-center p-6">
        <div className="jk-card p-8 max-w-md w-full text-center space-y-4">
          <h1 className="jk-display text-[22px] text-[var(--jk-ink)]">
            Paket tryout ini belum memiliki soal
          </h1>
          <button
            type="button"
            onClick={handleBackToDashboard}
            className="jk-btn jk-btn-primary jk-btn-sm"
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

  const correctCount = examResult?.correctCount ?? 0;
  const totalGradedItems = examResult?.totalQuestions ?? 0;
  const wrongCount = Math.max(0, totalGradedItems - correctCount);
  const correctPercentage = examResult?.scorePercentage ?? 0;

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
    <div className="min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink)] flex flex-col">
      {/* Focused CBT Header */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[var(--jk-surface)]/95 backdrop-blur border-b border-[var(--jk-line)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleBackToDashboard}
            className="jk-icon-btn shrink-0"
            title="Kembali ke Dashboard"
            aria-label="Kembali ke Dashboard"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[14.5px] font-semibold text-[var(--jk-ink)] truncate">
              {tryout.title}
            </h1>
            <div className="flex items-center gap-2 text-[12px] text-[var(--jk-muted)]">
              <span>{mode === 'exam' ? 'Mode Ujian' : 'Mode Latihan'}</span>
              <span>·</span>
              <span>
                {answeredCount}/{questions.length} terjawab
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {!examResult &&
            (mode === 'exam' ? (
              <ExamCountdownTimer
                expiresAt={examExpiresAt}
                fallbackSeconds={safeDuration * 60}
                paused={isGrading || isExiting || questions.length === 0}
                skipInitialExpire={isExamExpiredOnLoad}
                onExpire={handleTriggerExpire}
              />
            ) : (
              <PracticeElapsedTimer
                startedAt={sessionStartedAt}
                paused={isGrading || isExiting || questions.length === 0}
              />
            ))}

          {!examResult ? (
            <button
              type="button"
              onClick={() => setShowConfirmFinish(true)}
              disabled={isGrading}
              className="jk-btn jk-btn-primary jk-btn-sm"
            >
              {isGrading
                ? 'Mengoreksi...'
                : mode === 'exam'
                  ? 'Kumpulkan'
                  : 'Selesai'}
            </button>
          ) : (
            <Link
              href="/dashboard/history"
              className="jk-btn jk-btn-soft jk-btn-sm"
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat</span>
            </Link>
          )}
        </div>
      </header>

      {/* Grading Loading State */}
      {isGrading && (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[var(--jk-brand-soft)] text-[var(--jk-brand)] flex items-center justify-center mb-4">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
          <p className="text-[15px] font-semibold text-[var(--jk-ink)]">
            {gradingStatus}
          </p>
          <p className="text-[13px] text-[var(--jk-muted)] mt-1">
            Jawabanmu sudah tersimpan aman. Mohon tunggu sebentar...
          </p>
        </div>
      )}

      {/* Unified Result & Answer Review Screen */}
      {!isGrading && examResult && (
        <main className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-7 space-y-6 jk-fade-in">
          <div className="jk-card p-6 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <span
                  className={`jk-chip ${
                    mode === 'exam' ? 'jk-chip-brand' : 'jk-chip-green'
                  }`}
                >
                  Tersimpan ke Riwayat ({mode === 'exam' ? 'Ujian' : 'Latihan'})
                </span>
                <h2 className="jk-display text-[26px] leading-snug text-[var(--jk-ink)]">
                  {tryout.title}
                </h2>
                <p className="text-[13.5px] text-[var(--jk-muted)]">
                  Benar{' '}
                  <strong className="text-[var(--jk-green)]">
                    {correctCount}
                  </strong>{' '}
                  dan salah/kosong{' '}
                  <strong className="text-[var(--jk-red)]">{wrongCount}</strong>{' '}
                  dari{' '}
                  <strong className="text-[var(--jk-ink)]">
                    {totalGradedItems}
                  </strong>{' '}
                  soal.
                </p>
              </div>

              <div className="flex items-stretch gap-2.5 shrink-0">
                <div className="px-5 py-3.5 rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] text-center">
                  <div className="jk-display text-[36px] leading-none text-[var(--jk-ink)]">
                    {correctPercentage}%
                  </div>
                  <div className="text-[11.5px] text-[var(--jk-muted)] mt-1">
                    Benar
                  </div>
                </div>

                {completedDurationSeconds !== null && (
                  <div className="px-4 py-3.5 rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] text-center flex flex-col justify-center">
                    <div className="jk-mono text-[17px] font-bold text-[var(--jk-ink)]">
                      {formatDurationId(completedDurationSeconds)}
                    </div>
                    <div className="text-[11.5px] text-[var(--jk-muted)] mt-1">
                      Waktu terpakai
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="h-2.5 rounded-full bg-[var(--jk-red-soft)] overflow-hidden flex">
              <div
                className="bg-[var(--jk-green)] h-full transition-all duration-500"
                style={{ width: `${correctPercentage}%` }}
                aria-label={`Benar ${correctPercentage}%`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleRetakeSession}
                className="jk-btn jk-btn-outline jk-btn-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {mode === 'exam' ? 'Ulangi Ujian' : 'Ulangi Latihan'}
                </span>
              </button>
              <Link
                href="/dashboard/history"
                className="jk-btn jk-btn-soft jk-btn-sm"
              >
                <History className="w-3.5 h-3.5" />
                <span>Lihat di Riwayat</span>
              </Link>
              <button
                type="button"
                onClick={handleBackToDashboard}
                className="jk-btn jk-btn-primary jk-btn-sm"
              >
                Kembali ke Dashboard
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-[15px] font-semibold text-[var(--jk-ink)]">
                Tinjauan Jawaban &amp; Pembahasan
              </h3>

              <Segmented
                size="sm"
                value={reviewFilter}
                onChange={setReviewFilter}
                options={[
                  {
                    value: 'all',
                    label: `Semua (${examResult.gradedDetails.length})`,
                  },
                  {
                    value: 'correct',
                    label: `Benar (${correctQuestionCardsCount})`,
                  },
                  {
                    value: 'wrong',
                    label: `Salah (${wrongQuestionCardsCount})`,
                  },
                ]}
                ariaLabel="Filter pembahasan"
              />
            </div>

            {filteredGradedDetails.length === 0 ? (
              <div className="jk-card p-6 text-center text-[13px] text-[var(--jk-muted)]">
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
                    className="jk-card p-5 sm:p-6 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="jk-mono text-[12px] font-semibold px-2.5 py-0.5 rounded-lg bg-[var(--jk-sunken)] text-[var(--jk-ink)]">
                          No. {question.number}
                        </span>
                        <span className="text-[12px] text-[var(--jk-muted)]">
                          {getQuestionTypeBadge(question.type)}
                        </span>
                      </div>

                      {hasSubDetails ? (
                        <span
                          className={`jk-chip ${
                            subCorrectCount === subTotalCount
                              ? 'jk-chip-green'
                              : subCorrectCount > 0
                                ? 'jk-chip-marker'
                                : 'jk-chip-red'
                          }`}
                        >
                          {subCorrectCount}/{subTotalCount} Subsoal Benar
                        </span>
                      ) : detail.isCorrect ? (
                        <span className="jk-chip jk-chip-green">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Benar</span>
                        </span>
                      ) : (
                        <span className="jk-chip jk-chip-red">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Kurang tepat</span>
                        </span>
                      )}
                    </div>

                    <div className="text-[14.5px] text-[var(--jk-ink)] leading-relaxed whitespace-pre-line">
                      <LatexText text={question.question_text} />
                    </div>

                    {question.image_url &&
                      !hasEmbeddedTable(question.question_text) && (
                        <div>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={question.image_url}
                            alt={`Ilustrasi Soal ${question.number}`}
                            className="max-h-72 w-auto max-w-full rounded-xl border border-[var(--jk-line)] bg-white p-2 object-contain"
                          />
                        </div>
                      )}

                    {hasSubDetails ? (
                      <div className="space-y-2">
                        {detail.subDetails!.map((sub) => (
                          <div
                            key={sub.label}
                            className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] bg-[var(--jk-sunken)] px-3.5 py-2.5 rounded-xl border border-[var(--jk-line)]"
                          >
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="jk-mono font-bold uppercase text-[var(--jk-brand)] shrink-0">
                                {sub.label}.
                              </span>
                              <span className="text-[var(--jk-muted)] shrink-0">
                                Jawabanmu:
                              </span>
                              <span className="font-semibold text-[var(--jk-ink)] break-words">
                                {sub.userAnswer ? (
                                  <LatexText text={sub.userAnswer} />
                                ) : (
                                  'Kosong'
                                )}
                              </span>
                            </div>
                            <span
                              className={`jk-chip !h-5 !text-[11px] ${
                                sub.isCorrect ? 'jk-chip-green' : 'jk-chip-red'
                              }`}
                            >
                              {sub.isCorrect ? 'Benar' : 'Kurang tepat'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[13px] bg-[var(--jk-sunken)] px-3.5 py-2 rounded-xl border border-[var(--jk-line)] inline-block">
                        <span className="text-[var(--jk-muted)]">
                          Jawabanmu:{' '}
                        </span>
                        <strong className="text-[var(--jk-ink)]">
                          {userAnsDisplay ? (
                            <LatexText text={userAnsDisplay} />
                          ) : (
                            'Tidak dijawab'
                          )}
                        </strong>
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
        <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex-1 space-y-4">
          {isExamExpiredOnLoad && mode === 'exam' && (
            <div className="p-3.5 rounded-2xl bg-[var(--jk-marker-soft)] border border-[var(--jk-marker-edge)]/40 text-[#7c5c00] text-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Waktu ujian telah habis, tetapi seluruh jawabanmu masih
                  tersimpan. Klik tombol di samping untuk mengumpulkan.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="jk-btn jk-btn-primary jk-btn-sm shrink-0"
              >
                Kumpulkan Sekarang
              </button>
            </div>
          )}

          {draftRestoredNotice && !gradeError && (
            <div className="p-3 rounded-2xl bg-[var(--jk-brand-soft)] border border-[var(--jk-brand-border)] text-[var(--jk-brand-ink)] text-[12.5px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CloudCheck className="w-4 h-4 shrink-0" />
                <span>
                  Jawaban sebelumnya otomatis dipulihkan dan tersimpan aman.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDraftRestoredNotice(false)}
                className="text-[12px] font-semibold hover:underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          {gradeError && (
            <div className="p-3.5 rounded-2xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/30 text-[var(--jk-red)] text-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{gradeError}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="jk-btn jk-btn-danger jk-btn-sm shrink-0"
              >
                Coba Kirim Ulang
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Main Question Panel */}
            <section className="lg:col-span-8 jk-card p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-[var(--jk-line)]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="jk-mono text-[13px] font-bold px-3 py-1 rounded-lg bg-[var(--jk-brand-soft)] text-[var(--jk-brand-ink)]">
                    Soal {String(currentQ.number).padStart(2, '0')}
                  </span>
                  <span className="text-[13px] text-[var(--jk-muted)]">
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
                  className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-[12.5px] font-semibold border transition cursor-pointer ${
                    flaggedQuestions[currentQ.number]
                      ? 'bg-[var(--jk-marker)] border-[var(--jk-marker-edge)] text-[var(--jk-ink)]'
                      : 'bg-[var(--jk-surface)] border-[var(--jk-line)] text-[var(--jk-muted)] hover:text-[var(--jk-ink)]'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Ragu-ragu</span>
                </button>
              </div>

              {/* Question Text */}
              <div className="text-[15.5px] sm:text-[16px] text-[var(--jk-ink)] leading-[1.75] whitespace-pre-line">
                <LatexText text={currentQ.question_text} />
              </div>

              {/* Question Diagram / Image */}
              {currentQ.image_url &&
                !hasEmbeddedTable(currentQ.question_text) && (
                  <div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={currentQ.image_url}
                      alt={`Gambar Soal ${currentQ.number}`}
                      className="max-h-80 w-auto max-w-full rounded-xl border border-[var(--jk-line)] bg-white p-2 object-contain"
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
                        className={`w-full text-left px-4 py-3.5 rounded-2xl border flex items-start gap-3.5 transition cursor-pointer ${
                          isSelected
                            ? 'border-[var(--jk-brand-border)] bg-[var(--jk-brand-soft)]/60 shadow-[var(--jk-shadow-sm)]'
                            : 'border-[var(--jk-line)] hover:border-[var(--jk-line-strong)] bg-[var(--jk-surface)]'
                        }`}
                      >
                        <span
                          className="jk-bubble mt-0.5"
                          data-state={isSelected ? 'filled' : undefined}
                        >
                          {key}
                        </span>
                        <div className="pt-1 leading-relaxed space-y-2 min-w-0 flex-1 text-[14.5px] text-[var(--jk-ink)]">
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
                              className="max-h-48 w-auto max-w-full rounded-lg border border-[var(--jk-line)] bg-white p-1.5 object-contain"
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
                  <p className="text-[12.5px] text-[var(--jk-muted)]">
                    Pilih semua jawaban yang benar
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
                        className={`w-full text-left px-4 py-3.5 rounded-2xl border flex items-start gap-3.5 transition cursor-pointer ${
                          isChecked
                            ? 'border-[var(--jk-brand-border)] bg-[var(--jk-brand-soft)]/60 shadow-[var(--jk-shadow-sm)]'
                            : 'border-[var(--jk-line)] hover:border-[var(--jk-line-strong)] bg-[var(--jk-surface)]'
                        }`}
                      >
                        <span
                          className="jk-bubble mt-0.5"
                          data-shape="square"
                          data-state={isChecked ? 'filled' : undefined}
                        >
                          {isChecked ? <Check className="w-4 h-4" /> : key}
                        </span>
                        <div className="pt-1 leading-relaxed space-y-2 min-w-0 flex-1 text-[14.5px] text-[var(--jk-ink)]">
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
                              className="max-h-48 w-auto max-w-full rounded-lg border border-[var(--jk-line)] bg-white p-1.5 object-contain"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Type 3: Short Answer */}
              {currentQ.type === 'short_answer' &&
                (Array.isArray(currentQ.sub_questions) &&
                currentQ.sub_questions.length > 0 ? (
                  <div className="space-y-3.5">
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
                          className="rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-sunken)] p-4 space-y-2.5"
                        >
                          <label
                            htmlFor={`sub-answer-${currentQ.number}-${sub.label}`}
                            className="flex items-start gap-2.5 text-[14px] text-[var(--jk-ink)] leading-relaxed"
                          >
                            <span className="jk-chip jk-chip-brand jk-mono uppercase shrink-0 mt-0.5">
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
                            className="jk-input"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor={`short-answer-${currentQ.number}`}
                      className="jk-label"
                    >
                      Jawabanmu
                    </label>
                    <input
                      id={`short-answer-${currentQ.number}`}
                      type="text"
                      placeholder="Ketik jawaban singkat..."
                      value={
                        typeof userAnswers[currentQ.number] === 'string'
                          ? (userAnswers[currentQ.number] as string)
                          : ''
                      }
                      onChange={(e) =>
                        handleAnswerChange(currentQ, e.target.value)
                      }
                      className="jk-input"
                    />
                  </div>
                ))}

              {/* Mode Latihan: Toggle Solution */}
              {mode === 'practice' && (
                <div className="pt-1">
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
                    className="jk-btn jk-btn-outline jk-btn-sm"
                  >
                    {revealedSolutions[currentQ.number] ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Sembunyikan Pembahasan</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5 text-[var(--jk-brand)]" />
                        <span>Lihat Pembahasan</span>
                      </>
                    )}
                  </button>

                  {revealedSolutions[currentQ.number] && (
                    <AnswerComparisonBox
                      question={currentQ}
                      isLoading={Boolean(solvingQuestions[currentQ.number])}
                      error={solveErrors[currentQ.number] ?? null}
                      onRetry={() =>
                        void fetchSolutionForQuestion(currentQ.number)
                      }
                    />
                  )}
                </div>
              )}

              {/* Prev / Next Navigation */}
              <div className="pt-5 border-t border-[var(--jk-line)] flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={currentQIndex === 0}
                  onClick={() => setCurrentQIndex((i) => Math.max(0, i - 1))}
                  className="jk-btn jk-btn-outline jk-btn-sm"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Sebelumnya</span>
                </button>

                {currentQIndex === questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setShowConfirmFinish(true)}
                    className="jk-btn jk-btn-primary jk-btn-sm"
                  >
                    {mode === 'exam' ? 'Kumpulkan Ujian' : 'Selesai Latihan'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentQIndex((i) =>
                        Math.min(questions.length - 1, i + 1)
                      )
                    }
                    className="jk-btn jk-btn-soft jk-btn-sm"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </section>

            {/* Right Sidebar: Tactile LJK Bubble Navigator */}
            <aside className="lg:col-span-4 jk-card p-5 space-y-4 lg:sticky lg:top-22">
              <div className="flex items-center justify-between">
                <h2 className="text-[13.5px] font-semibold text-[var(--jk-ink)]">
                  Lembar Jawaban
                </h2>
                <span className="jk-mono text-[12px] text-[var(--jk-muted)]">
                  {answeredCount}/{questions.length}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2.5 justify-items-center">
                {questions.map((q, idx) => {
                  const isAnswered = isQuestionAnswered(userAnswers[q.number]);
                  const isFlagged = Boolean(flaggedQuestions[q.number]);
                  const state = isFlagged
                    ? 'flagged'
                    : isAnswered
                      ? 'filled'
                      : undefined;

                  return (
                    <button
                      key={q.number}
                      type="button"
                      onClick={() => setCurrentQIndex(idx)}
                      className="jk-bubble !w-10 !h-10 cursor-pointer"
                      data-state={state}
                      data-current={idx === currentQIndex ? 'true' : undefined}
                      aria-label={`Soal nomor ${q.number}`}
                    >
                      {q.number}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3.5 border-t border-[var(--jk-line)] flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-[var(--jk-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--jk-brand)]" />
                  <span>Terjawab</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--jk-marker)] border border-[var(--jk-marker-edge)]" />
                  <span>Ragu</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--jk-surface)] border border-[var(--jk-line-strong)]" />
                  <span>Kosong</span>
                </span>
              </div>

              <div className="pt-3 border-t border-[var(--jk-line)] flex items-center gap-1.5 text-[12px] text-[var(--jk-green)]">
                <CloudCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Jawaban tersimpan otomatis</span>
              </div>
            </aside>
          </div>
        </main>
      )}

      {/* Finish Confirmation Modal */}
      {showConfirmFinish && !examResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 jk-backdrop"
          onClick={() => setShowConfirmFinish(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm jk-card p-6 space-y-4 jk-pop-in shadow-[var(--jk-shadow-lg)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h2 className="jk-display text-[22px] text-[var(--jk-ink)]">
                {mode === 'exam' ? 'Kumpulkan ujian?' : 'Selesaikan latihan?'}
              </h2>
              <p className="text-[13px] text-[var(--jk-muted)] leading-relaxed">
                Jawabanmu akan dikoreksi otomatis, lengkap dengan pembahasan dan
                tercatat ke Riwayat.
              </p>
            </div>

            <div className="rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] p-3.5 text-[13px] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--jk-muted)]">Terjawab</span>
                <strong className="jk-mono">
                  {answeredCount}/{questions.length}
                </strong>
              </div>
              {questions.length - answeredCount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[var(--jk-muted)]">Belum dijawab</span>
                  <strong className="jk-mono text-[var(--jk-red)]">
                    {questions.length - answeredCount} soal
                  </strong>
                </div>
              )}
              {flaggedCount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[var(--jk-muted)]">Ragu-ragu</span>
                  <strong className="jk-mono text-[#947100]">
                    {flaggedCount} soal
                  </strong>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowConfirmFinish(false)}
                className="jk-btn jk-btn-ghost jk-btn-sm"
              >
                Periksa lagi
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitSession()}
                className="jk-btn jk-btn-primary jk-btn-sm"
              >
                {mode === 'exam' ? 'Ya, Kumpulkan' : 'Ya, Selesai'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
