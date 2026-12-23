import { redirect } from 'next/navigation';
import { getCachedUser } from '@/lib/server/auth';
import { fetchUserAttemptHistory } from '@/lib/server/tryout-summary';
import { HistoryClient } from '@/components/dashboard/HistoryClient';

export default async function HistoryPage() {
  const user = await getCachedUser();

  if (!user) {
    redirect('/login');
  }

  const attempts = await fetchUserAttemptHistory(user.id);

  return <HistoryClient initialHistory={attempts} />;
}
