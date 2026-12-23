import { redirect } from 'next/navigation';
import { getCachedUser } from '@/lib/server/auth';
import { fetchOwnerTryoutsWithMeta } from '@/lib/server/tryout-summary';
import { MyTryoutClient } from '@/components/dashboard/MyTryoutClient';

interface MyTryoutPageProps {
  searchParams: Promise<{ add?: string | string[]; open?: string | string[] }>;
}

export default async function MyTryoutPage({ searchParams }: MyTryoutPageProps) {
  const [user, query] = await Promise.all([getCachedUser(), searchParams]);

  if (!user) {
    redirect('/login');
  }

  const hydratedTryouts = await fetchOwnerTryoutsWithMeta(user.id);
  const addParam = Array.isArray(query.add) ? query.add[0] : query.add;
  const openParam = Array.isArray(query.open) ? query.open[0] : query.open;

  return (
    <MyTryoutClient
      initialTryouts={hydratedTryouts}
      initialOpenAdd={addParam === '1'}
      initialOpenTryoutId={openParam ?? null}
    />
  );
}
