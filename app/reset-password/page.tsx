'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { Logo } from '@/components/Logo';

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (password.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok.');
      return;
    }

    setIsLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMsg(
          error.message ||
            'Tautan reset password sudah kedaluwarsa. Silakan minta tautan baru.'
        );
        return;
      }

      setSuccess(true);
      setTimeout(() => {
        router.push('/dashboard/home');
        router.refresh();
      }, 1500);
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
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-[420px] jk-card p-6 sm:p-8 space-y-5 jk-fade-in">
          <div className="space-y-1.5">
            <h1 className="jk-display text-[28px] leading-tight text-[var(--jk-ink)]">
              Atur password baru
            </h1>
            <p className="text-[13.5px] text-[var(--jk-muted)]">
              Masukkan password baru yang kuat untuk mengamankan akun JadiKuis milikmu.
            </p>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {success ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-green-soft)] border border-[var(--jk-green)]/25 px-4 py-3.5 text-[13px] text-[var(--jk-green)]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Password berhasil diperbarui! Mengalihkanmu ke dashboard...
              </span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="new-password" className="jk-label">
                  Password baru
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--jk-faint)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="new-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    placeholder="Minimal 6 karakter"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="jk-input !pl-10"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="confirm-password" className="jk-label">
                  Konfirmasi password baru
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Ulangi password baru"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="jk-input"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="jk-btn jk-btn-primary w-full"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isLoading ? 'Menyimpan...' : 'Simpan Password Baru'}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
