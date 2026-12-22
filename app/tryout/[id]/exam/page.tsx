import { redirect } from 'next/navigation';
import { loadAccessibleTryout } from '@/lib/server/tryout-loader';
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

  return (
    <CbtEngine
      tryout={data.tryout}
      mode="exam"
      durationMinutes={durationMinutes}
      isOwner={data.isOwner}
      userId={userId}
    />
  );
}
