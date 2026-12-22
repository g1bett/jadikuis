import { redirect } from 'next/navigation';
import { loadAccessibleTryout } from '@/lib/server/tryout-loader';
import { CbtEngine } from '@/components/cbt/CbtEngine';
import { TryoutNotFound } from '@/components/cbt/TryoutNotFound';

interface PracticePageProps {
  params: Promise<{ id: string }>;
}

export default async function TryoutPracticePage({
  params,
}: PracticePageProps) {
  const { id } = await params;
  const { userId, data } = await loadAccessibleTryout(id);

  if (!userId) {
    redirect(`/login?next=/tryout/${id}/practice`);
  }

  if (!data) {
    return <TryoutNotFound />;
  }

  return (
    <CbtEngine
      tryout={data.tryout}
      mode="practice"
      isOwner={data.isOwner}
      userId={userId}
    />
  );
}
