'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { Logo } from '@/components/Logo';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');
  const oauthError = searchParams.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    oauthError === 'oauth_failed'
      ? 'Gagal masuk dengan Google. Silakan coba lagi.'
      : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          setErrorMsg('Email atau password salah. Silakan periksa kembali.');
        } else if (error.message.toLowerCase().includes('email not confirmed')) {
          setErrorMsg(
            'Email Anda belum dikonfirmasi. Silakan cek kotak masuk email Anda.'
          );
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      const destination =
        nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')
          ? nextPath
          : '/dashboard/home';

      router.push(destination);
      router.refresh();
    } catch {
      setErrorMsg('Terjadi kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen jk-hero-glow flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 h-20 flex items-center justify-between">
        <Link href="/" aria-label="JadiKuis Beranda">
          <Logo iconSize={28} textClassName="text-lg" />
        </Link>
        <Link href="/register" className="jk-btn jk-btn-ghost jk-btn-sm">
          Belum punya akun? Daftar
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-[420px] jk-card p-6 sm:p-8 space-y-5 jk-fade-in">
          <div>
            <h1 className="jk-display text-[28px] leading-tight text-[var(--jk-ink)]">
              Selamat datang kembali
            </h1>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <GoogleAuthButton
            label="Lanjutkan dengan Google"
            nextPath={nextPath}
            disabled={isLoading}
            onError={setErrorMsg}
          />

          <div className="flex items-center gap-3 text-[12px] text-[var(--jk-faint)]">
            <span className="flex-1 h-px bg-[var(--jk-line)]" />
            <span>atau masuk dengan email</span>
            <span className="flex-1 h-px bg-[var(--jk-line)]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="jk-label">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="jk-input"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="password" className="jk-label !mb-0">
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-[12px] font-medium text-[var(--jk-brand-ink)] hover:underline"
                >
                  Lupa password?
                </Link>
              </div>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="jk-input"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="jk-btn jk-btn-primary w-full"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Masuk</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[12.5px] text-[var(--jk-muted)]">
            Belum punya akun?{' '}
            <Link href="/register" className="font-semibold jk-link">
              Daftar gratis
            </Link>
          </p>

          <p className="pt-4 border-t border-[var(--jk-line)] text-center text-[11.5px] text-[var(--jk-faint)]">
            Dengan masuk, kamu menyetujui{' '}
            <Link href="/terms" className="underline hover:text-[var(--jk-ink-2)]">
              Syarat &amp; Ketentuan
            </Link>{' '}
            dan{' '}
            <Link href="/privacy" className="underline hover:text-[var(--jk-ink-2)]">
              Kebijakan Privasi
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--jk-paper)] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[var(--jk-brand)] animate-spin" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
