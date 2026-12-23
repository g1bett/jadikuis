import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/server';

function getSafeNextPath(rawNext: string | null): string {
  if (rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//')) {
    return rawNext;
  }
  return '/dashboard/home';
}

/**
 * Resolves the canonical redirect origin without trusting spoofable
 * `x-forwarded-host` headers (prevents Open Redirect / Host Header Injection).
 */
function getRedirectBaseUrl(origin: string): string {
  if (process.env.NODE_ENV === 'production') {
    const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
    if (configuredUrl) {
      try {
        return new URL(configuredUrl).origin;
      } catch {
        // Fall back to request URL origin if misconfigured
      }
    }
  }
  return origin;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const oauthError = searchParams.get('error');
  const nextPath = getSafeNextPath(searchParams.get('next'));
  const baseUrl = getRedirectBaseUrl(origin);

  if (oauthError || !code) {
    const loginUrl = new URL('/login', baseUrl);
    loginUrl.searchParams.set('error', 'oauth_failed');
    return NextResponse.redirect(loginUrl);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error('[auth/callback] exchangeCodeForSession failed:', error.message);
    const loginUrl = new URL('/login', baseUrl);
    loginUrl.searchParams.set('error', 'oauth_failed');
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.redirect(new URL(nextPath, baseUrl));
}
