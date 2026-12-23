import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { verifyRequestUser } from '@/lib/server/auth';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Consistent JSON error response: `{ error, ...extra }`. */
export function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>
) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

/** Verifies the Supabase session from cookies (cryptographically validated via getClaims/getUser). */
export async function getAuthenticatedUser(): Promise<User | null> {
  return verifyRequestUser();
}

/** Parses a JSON body without throwing. Returns `null` for invalid JSON. */
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Protects cookie-authenticated state-changing Route Handlers (POST/PUT/PATCH/DELETE,
 * including `multipart/form-data`) against Cross-Site Request Forgery (CSRF).
 * Returns a `403 NextResponse` when cross-origin, or `null` when allowed.
 */
export function verifySameOrigin(request: Request): NextResponse | null {
  const secFetchSite = request.headers
    .get('sec-fetch-site')
    ?.trim()
    .toLowerCase();
  if (secFetchSite === 'cross-site') {
    return jsonError('Permintaan lintas situs (CSRF) ditolak.', 403);
  }

  const allowedOrigins = new Set<string>();

  const reqUrlOrigin = normalizeOrigin(request.url);
  if (reqUrlOrigin) allowedOrigins.add(reqUrlOrigin);

  const hostHeader = request.headers.get('host')?.trim().toLowerCase();
  if (hostHeader && !hostHeader.includes('/')) {
    allowedOrigins.add(`https://${hostHeader}`);
    allowedOrigins.add(`http://${hostHeader}`);
  }

  const configuredAppOrigin = normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (configuredAppOrigin) allowedOrigins.add(configuredAppOrigin);

  const originHeader = request.headers.get('origin');
  if (originHeader) {
    const parsedOrigin = normalizeOrigin(originHeader);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      return jsonError('Origin permintaan tidak diizinkan (CSRF).', 403);
    }
    return null;
  }

  const refererHeader = request.headers.get('referer');
  if (refererHeader) {
    const parsedReferer = normalizeOrigin(refererHeader);
    if (!parsedReferer || !allowedOrigins.has(parsedReferer)) {
      return jsonError('Referer permintaan tidak diizinkan (CSRF).', 403);
    }
  }

  return null;
}
