import type { PostgrestError } from '@supabase/supabase-js';
import { createAdminClient } from '@/utils/supabase/admin';
import type {
  Attempt,
  AttemptHistoryItem,
  AttemptMode,
  TryoutWithMeta,
} from '@/types/examify';

const COLUMN_PROBE_TTL_MS = 5 * 60 * 1000; // Re-probe every 5 min if migration wasn't applied yet

let questionCountSupported: boolean | null = null;
let questionCountCheckedAt = 0;

let attemptHistoryColsSupported: boolean | null = null;
let attemptHistoryColsCheckedAt = 0;

function shouldTryQuestionCountColumn(): boolean {
  if (questionCountSupported === true) return true;
  if (questionCountSupported === false) {
    return Date.now() - questionCountCheckedAt >= COLUMN_PROBE_TTL_MS;
  }
  return true;
}

function shouldTryAttemptHistoryColumns(): boolean {
  if (attemptHistoryColsSupported === true) return true;
  if (attemptHistoryColsSupported === false) {
    return Date.now() - attemptHistoryColsCheckedAt >= COLUMN_PROBE_TTL_MS;
  }
  return true;
}

function isMissingColumnError(
  error: PostgrestError | null,
  pattern: RegExp
): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  return pattern.test(error.message || '');
}

interface EmbeddedOwnerTryoutRow {
  id: string;
  user_id: string;
  title: string;
  share_code: string;
  max_shared_users: number;
  created_at: string;
  question_count?: number | null;
  questions?: unknown[] | null;
  tryout_shares?: { count: number }[] | null;
  attempts?: Attempt[] | null;
}

function mapOwnerTryoutRow(row: EmbeddedOwnerTryoutRow): TryoutWithMeta {
  const questionCount =
    typeof row.question_count === 'number'
      ? row.question_count
      : Array.isArray(row.questions)
        ? row.questions.length
        : 0;

  const sharedCount =
    Array.isArray(row.tryout_shares) &&
    typeof row.tryout_shares[0]?.count === 'number'
      ? row.tryout_shares[0].count
      : 0;

  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    share_code: row.share_code,
    max_shared_users: row.max_shared_users,
    created_at: row.created_at,
    questionCount,
    sharedCount,
    attempts: Array.isArray(row.attempts) ? row.attempts : [],
  };
}

/**
 * Fetches all tryouts owned by `userId` together with share counts and the owner's
 * attempt history in a SINGLE PostgREST round-trip.
 */
export async function fetchOwnerTryoutsWithMeta(
  userId: string
): Promise<TryoutWithMeta[]> {
  const admin = createAdminClient();

  const runQuery = async (useCountCol: boolean, useHistoryCols: boolean) => {
    const countOrQuestionsField = useCountCol ? 'question_count' : 'questions';
    const attemptFields = useHistoryCols
      ? 'id, tryout_id, user_id, mode, duration_seconds, score_percentage, correct_count, total_questions, created_at'
      : 'id, tryout_id, user_id, score_percentage, correct_count, total_questions, created_at';
    return admin
      .from('tryouts')
      .select(
        `id, user_id, title, share_code, max_shared_users, ${countOrQuestionsField}, created_at, tryout_shares(count), attempts(${attemptFields})`
      )
      .eq('user_id', userId)
      .eq('attempts.user_id', userId)
      .order('created_at', { ascending: false })
      .order('created_at', { referencedTable: 'attempts', ascending: false });
  };

  let useCount = shouldTryQuestionCountColumn();
  let useHist = shouldTryAttemptHistoryColumns();
  let rows: EmbeddedOwnerTryoutRow[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await runQuery(useCount, useHist);
    if (!error && data) {
      if (useCount) {
        questionCountSupported = true;
        questionCountCheckedAt = Date.now();
      }
      if (useHist) {
        attemptHistoryColsSupported = true;
        attemptHistoryColsCheckedAt = Date.now();
      }
      rows = data as unknown as EmbeddedOwnerTryoutRow[];
      break;
    }

    let retried = false;
    if (useCount && isMissingColumnError(error, /question_count/i)) {
      questionCountSupported = false;
      questionCountCheckedAt = Date.now();
      useCount = false;
      retried = true;
    }
    if (useHist && isMissingColumnError(error, /mode|duration_seconds/i)) {
      attemptHistoryColsSupported = false;
      attemptHistoryColsCheckedAt = Date.now();
      useHist = false;
      retried = true;
    }
    if (!retried) {
      console.error('[tryout-summary] fetchOwnerTryoutsWithMeta failed:', error);
      break;
    }
  }

  return rows.map(mapOwnerTryoutRow);
}

/**
 * Fetches the user's most recently created tryout and total tryout count for Dashboard Home.
 */
export async function fetchOwnerHomeSummary(userId: string): Promise<{
  latestTryout: TryoutWithMeta | null;
  totalTryouts: number;
}> {
  const tryouts = await fetchOwnerTryoutsWithMeta(userId);
  return {
    latestTryout: tryouts[0] ?? null,
    totalTryouts: tryouts.length,
  };
}

interface EmbeddedHistoryTryout {
  id: string;
  user_id: string;
  title: string;
  share_code: string;
  question_count?: number | null;
  questions?: unknown[] | null;
}

interface EmbeddedAttemptHistoryRow {
  id: string;
  tryout_id: string;
  user_id: string;
  mode?: string | null;
  duration_seconds?: number | null;
  score_percentage: number;
  correct_count: number;
  total_questions: number;
  created_at: string;
  tryouts: EmbeddedHistoryTryout | EmbeddedHistoryTryout[] | null;
}

/**
 * Fetches all completed attempts (both Practice and Exam) for `userId` joined
 * with tryout metadata, ordered newest first.
 */
export async function fetchUserAttemptHistory(
  userId: string
): Promise<AttemptHistoryItem[]> {
  const admin = createAdminClient();

  const runQuery = async (useCountCol: boolean, useHistoryCols: boolean) => {
    const countOrQuestionsField = useCountCol ? 'question_count' : 'questions';
    const attemptCols = useHistoryCols
      ? 'id, tryout_id, user_id, mode, duration_seconds, score_percentage, correct_count, total_questions, created_at'
      : 'id, tryout_id, user_id, score_percentage, correct_count, total_questions, created_at';
    return admin
      .from('attempts')
      .select(
        `${attemptCols}, tryouts(id, user_id, title, share_code, ${countOrQuestionsField})`
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
  };

  let useCount = shouldTryQuestionCountColumn();
  let useHist = shouldTryAttemptHistoryColumns();
  let rows: EmbeddedAttemptHistoryRow[] = [];

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await runQuery(useCount, useHist);
    if (!error && data) {
      if (useCount) {
        questionCountSupported = true;
        questionCountCheckedAt = Date.now();
      }
      if (useHist) {
        attemptHistoryColsSupported = true;
        attemptHistoryColsCheckedAt = Date.now();
      }
      rows = data as unknown as EmbeddedAttemptHistoryRow[];
      break;
    }

    let retried = false;
    if (useCount && isMissingColumnError(error, /question_count/i)) {
      questionCountSupported = false;
      questionCountCheckedAt = Date.now();
      useCount = false;
      retried = true;
    }
    if (useHist && isMissingColumnError(error, /mode|duration_seconds/i)) {
      attemptHistoryColsSupported = false;
      attemptHistoryColsCheckedAt = Date.now();
      useHist = false;
      retried = true;
    }
    if (!retried) {
      console.error('[tryout-summary] fetchUserAttemptHistory failed:', error);
      break;
    }
  }

  const results: AttemptHistoryItem[] = [];
  for (const row of rows) {
    const tryout = Array.isArray(row.tryouts) ? row.tryouts[0] : row.tryouts;
    if (!tryout) continue;

    const questionCount =
      typeof tryout.question_count === 'number'
        ? tryout.question_count
        : Array.isArray(tryout.questions)
          ? tryout.questions.length
          : row.total_questions;

    const mode: AttemptMode = row.mode === 'practice' ? 'practice' : 'exam';
    const durationSeconds =
      typeof row.duration_seconds === 'number' &&
      Number.isFinite(row.duration_seconds) &&
      row.duration_seconds >= 0
        ? Math.round(row.duration_seconds)
        : null;

    results.push({
      id: row.id,
      tryout_id: row.tryout_id,
      tryout_title: tryout.title,
      share_code: tryout.share_code,
      question_count: questionCount,
      is_owner: tryout.user_id === userId,
      mode,
      duration_seconds: durationSeconds,
      score_percentage: row.score_percentage,
      correct_count: row.correct_count,
      total_questions: row.total_questions,
      created_at: row.created_at,
    });
  }

  return results;
}

export interface RecentSharedTryoutItem {
  id: string;
  title: string;
  share_code: string;
  questionCount: number;
  accessedAt: string;
}

interface EmbeddedTryoutMeta {
  id: string;
  title: string;
  share_code: string;
  question_count?: number | null;
  questions?: unknown[] | null;
}

interface EmbeddedRecentShareRow {
  tryout_id: string;
  created_at: string;
  tryouts: EmbeddedTryoutMeta | EmbeddedTryoutMeta[] | null;
}

/**
 * Fetches the 5 most recently accessed shared tryouts for `userId` in a SINGLE
 * joined PostgREST query.
 */
export async function fetchRecentSharedTryouts(
  userId: string
): Promise<RecentSharedTryoutItem[]> {
  const admin = createAdminClient();

  const runQuery = async (useCountCol: boolean) => {
    const countOrQuestionsField = useCountCol ? 'question_count' : 'questions';
    return admin
      .from('tryout_shares')
      .select(
        `tryout_id, created_at, tryouts(id, title, share_code, ${countOrQuestionsField})`
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5);
  };

  let rows: EmbeddedRecentShareRow[] = [];

  if (shouldTryQuestionCountColumn()) {
    const { data, error } = await runQuery(true);
    if (!error && data) {
      questionCountSupported = true;
      questionCountCheckedAt = Date.now();
      rows = data as unknown as EmbeddedRecentShareRow[];
    } else if (isMissingColumnError(error, /question_count/i)) {
      questionCountSupported = false;
      questionCountCheckedAt = Date.now();
      const fallback = await runQuery(false);
      rows = (fallback.data ?? []) as unknown as EmbeddedRecentShareRow[];
    } else {
      console.error('[tryout-summary] fetchRecentSharedTryouts failed:', error);
    }
  } else {
    const { data, error } = await runQuery(false);
    if (error) {
      console.error('[tryout-summary] fetchRecentSharedTryouts failed:', error);
    } else {
      rows = (data ?? []) as unknown as EmbeddedRecentShareRow[];
    }
  }

  const results: RecentSharedTryoutItem[] = [];
  for (const row of rows) {
    const tryout = Array.isArray(row.tryouts) ? row.tryouts[0] : row.tryouts;
    if (!tryout) continue;

    const questionCount =
      typeof tryout.question_count === 'number'
        ? tryout.question_count
        : Array.isArray(tryout.questions)
          ? tryout.questions.length
          : 0;

    results.push({
      id: tryout.id,
      title: tryout.title,
      share_code: tryout.share_code,
      questionCount,
      accessedAt: row.created_at,
    });
  }

  return results;
}

export interface ShareLookupTryoutMeta {
  id: string;
  user_id: string;
  title: string;
  share_code: string;
  max_shared_users: number;
  questionCount: number;
  created_at: string;
}

interface RawShareLookupRow {
  id: string;
  user_id: string;
  title: string;
  share_code: string;
  max_shared_users: number;
  question_count?: number | null;
  questions?: unknown[] | null;
  created_at: string;
}

/**
 * Looks up tryout metadata by 6-digit `share_code` without transferring full `questions` JSONB
 * when `question_count` is available.
 */
export async function fetchTryoutMetaByShareCode(
  shareCode: string
): Promise<{
  tryout: ShareLookupTryoutMeta | null;
  error: PostgrestError | null;
}> {
  const admin = createAdminClient();

  const runQuery = async (useCountCol: boolean) => {
    const countOrQuestionsField = useCountCol ? 'question_count' : 'questions';
    return admin
      .from('tryouts')
      .select(
        `id, user_id, title, share_code, max_shared_users, ${countOrQuestionsField}, created_at`
      )
      .eq('share_code', shareCode)
      .maybeSingle<RawShareLookupRow>();
  };

  let data: RawShareLookupRow | null = null;
  let error: PostgrestError | null = null;

  if (shouldTryQuestionCountColumn()) {
    const res = await runQuery(true);
    if (!res.error) {
      questionCountSupported = true;
      questionCountCheckedAt = Date.now();
      data = res.data;
    } else if (isMissingColumnError(res.error, /question_count/i)) {
      questionCountSupported = false;
      questionCountCheckedAt = Date.now();
      const fallback = await runQuery(false);
      data = fallback.data;
      error = fallback.error;
    } else {
      error = res.error;
    }
  } else {
    const res = await runQuery(false);
    data = res.data;
    error = res.error;
  }

  if (error || !data) {
    return { tryout: null, error };
  }

  const questionCount =
    typeof data.question_count === 'number'
      ? data.question_count
      : Array.isArray(data.questions)
        ? data.questions.length
        : 0;

  return {
    tryout: {
      id: data.id,
      user_id: data.user_id,
      title: data.title,
      share_code: data.share_code,
      max_shared_users: data.max_shared_users,
      questionCount,
      created_at: data.created_at,
    },
    error: null,
  };
}
