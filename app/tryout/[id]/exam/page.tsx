import { redirect } from 'next/navigation';
import type { Question, Tryout } from '@/types/examify';
import { loadAccessibleTryout } from '@/lib/server/tryout-loader';
import { needsAiSolution } from '@/lib/server/tryout-ai';
import { CbtEngine } from '@/components/cbt/CbtEngine';
import { TryoutNotFound } from '@/components/cbt/TryoutNotFound';

interface ExamPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ duration?: string | string[] }>;
}

function parseDuration(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return 15;
  return Math.min(240, Math.round(parsed));
}

/**
 * Strips all answer keys (`file_answer`, `ai_answer`, `ai_explanation`) before
 * serializing the tryout into the RSC payload for Exam Mode, so participants
 * cannot inspect Page Source / DevTools to see answers while taking the exam.
 */
function redactTryoutForExam(tryout: Tryout): {
  redactedTryout: Tryout;
  initialSolvedNumbers: number[];
} {
  const rawQuestions = Array.isArray(tryout.questions) ? tryout.questions : [];
  const initialSolvedNumbers = rawQuestions
    .filter((q) => !needsAiSolution(q))
    .map((q) => q.number);

  const redactedQuestions: Question[] = rawQuestions.map((q) => ({
    ...q,
    file_answer: null,
    ai_answer: q.type === 'multiple_choice' ? [] : '',
    ai_explanation: '',
    ...(Array.isArray(q.sub_questions) && q.sub_questions.length > 0
      ? {
          sub_questions: q.sub_questions.map((sub) => ({
            label: sub.label,
            prompt: sub.prompt,
            file_answer: null,
            ai_answer: '',
            ai_explanation: '',
          })),
        }
      : {}),
  }));

  return {
    redactedTryout: {
      ...tryout,
      questions: redactedQuestions,
    },
    initialSolvedNumbers,
  };
}

export default async function TryoutExamPage({
  params,
  searchParams,
}: ExamPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const durationMinutes = parseDuration(query.duration);

  const { userId, data } = await loadAccessibleTryout(id);

  if (!userId) {
    redirect(`/login?next=/tryout/${id}/exam?duration=${durationMinutes}`);
  }

  if (!data) {
    return <TryoutNotFound />;
  }

  const { redactedTryout, initialSolvedNumbers } = redactTryoutForExam(
    data.tryout
  );

  return (
    <CbtEngine
      tryout={redactedTryout}
      mode="exam"
      durationMinutes={durationMinutes}
      isOwner={data.isOwner}
      userId={userId}
      initialSolvedNumbers={initialSolvedNumbers}
    />
  );
}
