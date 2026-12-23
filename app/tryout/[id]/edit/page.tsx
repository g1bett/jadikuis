import { redirect } from 'next/navigation';
import { loadAccessibleTryout } from '@/lib/server/tryout-loader';
import { TryoutNotFound } from '@/components/cbt/TryoutNotFound';
import { TryoutEditorClient } from '@/components/tryout/TryoutEditorClient';

interface EditTryoutPageProps {
  params: Promise<{ id: string }>;
}

export default async function EditTryoutPage({ params }: EditTryoutPageProps) {
  const { id } = await params;
  const { userId, data } = await loadAccessibleTryout(id);

  if (!userId) {
    redirect(`/login?next=/tryout/${id}/edit`);
  }

  if (!data || !data.isOwner) {
    return <TryoutNotFound />;
  }

  return <TryoutEditorClient tryout={data.tryout} />;
}
