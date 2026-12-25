import { createAdminClient } from '@/utils/supabase/admin';
import { getCachedUser } from '@/lib/server/auth';
import { UUID_REGEX } from '@/lib/server/http';
import type { Tryout } from '@/types/tryout';

export interface AccessibleTryoutResult {
  tryout: Tryout;
  isOwner: boolean;
}

interface EmbeddedAccessibleTryoutRow extends Tryout {
  tryout_shares?: { user_id: string }[] | null;
}

/**
 * Loads a tryout for the currently authenticated user in a single query.
 * Allowed strictly for the owner or any user who already has a `tryout_shares` row.
 */
export async function loadAccessibleTryout(
  tryoutId: string
): Promise<{ userId: string | null; data: AccessibleTryoutResult | null }> {
  const user = await getCachedUser();

  if (!user) {
    return { userId: null, data: null };
  }

  if (!UUID_REGEX.test(tryoutId)) {
    return { userId: user.id, data: null };
  }

  const admin = createAdminClient();

  const { data: row, error } = await admin
    .from('tryouts')
    .select(
      'id, user_id, title, share_code, max_shared_users, questions, created_at, tryout_shares(user_id)'
    )
    .eq('id', tryoutId)
    .eq('tryout_shares.user_id', user.id)
    .maybeSingle<EmbeddedAccessibleTryoutRow>();

  if (error || !row) {
    return { userId: user.id, data: null };
  }

  const isOwner = row.user_id === user.id;
  const hasShareAccess =
    Array.isArray(row.tryout_shares) && row.tryout_shares.length > 0;

  if (!isOwner && !hasShareAccess) {
    return { userId: user.id, data: null };
  }

  const { tryout_shares: _ignoredShares, ...tryout } = row;
  void _ignoredShares;

  return {
    userId: user.id,
    data: {
      tryout,
      isOwner,
    },
  };
}
