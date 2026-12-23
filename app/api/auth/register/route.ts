import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { isDisposableEmail } from '@/lib/disposable-emails';
import {
  isRecord,
  jsonError,
  readJsonBody,
  verifySameOrigin,
} from '@/lib/server/http';
import {
  checkRateLimit,
  getClientIp,
  rateLimitErrorResponse,
} from '@/lib/server/rate-limit';

export const runtime = 'nodejs';

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function verifyTurnstileToken(
  token: string,
  secretKey: string,
  clientIp: string
): Promise<boolean> {
  if (!token) return false;
  try {
    const form = new URLSearchParams();
    form.set('secret', secretKey);
    form.set('response', token);
    if (clientIp && clientIp !== 'unknown') {
      form.set('remoteip', clientIp);
    }

    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const clientIp = getClientIp(request);
  const rl = await checkRateLimit(`auth:register:ip:${clientIp}`, {
    limit: 5,
    windowMs: 30 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitErrorResponse(
      rl,
      'Terlalu banyak pendaftaran akun dari jaringan ini. Silakan coba lagi nanti.'
    );
  }

  const body = await readJsonBody(request);
  if (!isRecord(body)) {
    return jsonError('Format pendaftaran tidak valid.', 400);
  }

  const fullName =
    typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const captchaToken =
    typeof body.captchaToken === 'string' ? body.captchaToken.trim() : '';

  if (fullName.length < 1 || fullName.length > 80) {
    return jsonError('Nama lengkap wajib diisi (maksimal 80 karakter).', 400);
  }
  if (!BASIC_EMAIL_REGEX.test(email) || email.length > 254) {
    return jsonError('Format alamat email tidak valid.', 400);
  }
  if (isDisposableEmail(email)) {
    return jsonError(
      'Alamat email sementara (temp-mail) tidak diizinkan. Gunakan email pribadi atau institusi aktif.',
      400
    );
  }
  if (password.length < 6 || password.length > 128) {
    return jsonError('Password harus terdiri dari 6 hingga 128 karakter.', 400);
  }

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (turnstileSecret) {
    const validCaptcha = await verifyTurnstileToken(
      captchaToken,
      turnstileSecret,
      clientIp
    );
    if (!validCaptcha) {
      return jsonError(
        'Verifikasi keamanan CAPTCHA gagal. Silakan muat ulang halaman dan coba lagi.',
        400
      );
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
      },
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes('already registered')) {
      return jsonError(
        'Email ini sudah terdaftar. Silakan masuk ke akun Anda.',
        409
      );
    }
    return jsonError(error.message, 400);
  }

  return NextResponse.json({
    hasSession: Boolean(data.session),
  });
}
