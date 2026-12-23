'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { isDisposableEmail } from '@/lib/disposable-emails';
import { Logo } from '@/components/Logo';
import { GoogleAuthButton } from '@/components/auth/GoogleAuthButton';

export default function RegisterPage() {
  const router = useRouter();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (isDisposableEmail(cleanEmail)) {
      setErrorMsg(
        'Email sementara (temp-mail) tidak diizinkan. Gunakan email pribadi atau institusi aktif.'
      );
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password minimal 6 karakter.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: cleanEmail,
          password,
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setErrorMsg(data?.error || 'Pendaftaran gagal. Silakan coba lagi.');
        return;
      }

      if (data?.hasSession) {
        router.push('/dashboard/home');
        router.refresh();
      } else {
        setSuccessMsg(
          'Pendaftaran berhasil! Silakan cek email Anda untuk mengonfirmasi akun, lalu masuk untuk mulai menggunakan JadiKuis.'
        );
      }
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
        <Link href="/login" className="jk-btn jk-btn-ghost jk-btn-sm">
          Sudah punya akun? Masuk
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-[420px] jk-card p-6 sm:p-8 space-y-5 jk-fade-in">
          <div className="space-y-1.5">
            <h1 className="jk-display text-[28px] leading-tight text-[var(--jk-ink)]">
              Buat akun baru
            </h1>
            <p className="text-[13.5px] text-[var(--jk-muted)]">
              Daftar sekarang dan langsung dapatkan 2 kuota tryout gratis.
            </p>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-green-soft)] border border-[var(--jk-green)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-green)]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <GoogleAuthButton
            label="Daftar dengan Google"
            mode="signup"
            disabled={isLoading}
            onError={(msg) => {
              setSuccessMsg(null);
              setErrorMsg(msg);
            }}
          />

          <div className="flex items-center gap-3 text-[12px] text-[var(--jk-faint)]">
            <span className="flex-1 h-px bg-[var(--jk-line)]" />
            <span>atau daftar dengan email</span>
            <span className="flex-1 h-px bg-[var(--jk-line)]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="fullName" className="jk-label">
                Nama lengkap
              </label>
              <input
                id="fullName"
                type="text"
                required
                autoComplete="name"
                placeholder="Contoh: Raka Pradipta"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="jk-input"
              />
            </div>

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
              <label htmlFor="password" className="jk-label">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Minimal 6 karakter"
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
                  <span>Daftar &amp; Klaim 2 Kuota</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <p className="text-center text-[12.5px] text-[var(--jk-muted)]">
            Sudah punya akun?{' '}
            <Link href="/login" className="font-semibold jk-link">
              Masuk
            </Link>
          </p>

          <p className="pt-4 border-t border-[var(--jk-line)] text-center text-[11.5px] text-[var(--jk-faint)]">
            Dengan mendaftar, kamu menyetujui{' '}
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
