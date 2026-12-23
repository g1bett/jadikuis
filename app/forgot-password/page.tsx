'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { Logo } from '@/components/Logo';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback?next=/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });

      if (error) {
        if (error.message.toLowerCase().includes('rate limit')) {
          setErrorMsg(
            'Terlalu banyak permintaan reset password. Tunggu beberapa menit lalu coba lagi.'
          );
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      setSent(true);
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
          Kembali ke Masuk
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 pb-16">
        <div className="w-full max-w-[420px] jk-card p-6 sm:p-8 space-y-5 jk-fade-in">
          <div className="space-y-1.5">
            <h1 className="jk-display text-[28px] leading-tight text-[var(--jk-ink)]">
              Lupa password?
            </h1>
            <p className="text-[13.5px] text-[var(--jk-muted)]">
              Masukkan email akunmu dan kami akan mengirimkan tautan untuk mengatur ulang password.
            </p>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-red)]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {sent ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-green-soft)] border border-[var(--jk-green)]/25 px-4 py-3.5 text-[13px] text-[var(--jk-green)] leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Jika email <strong>{email.trim()}</strong> terdaftar di JadiKuis,
                  tautan reset password telah dikirim. Periksa kotak masuk atau folder spam.
                </span>
              </div>

              <Link href="/login" className="jk-btn jk-btn-primary w-full">
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Halaman Masuk</span>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="jk-label">
                  Email terdaftar
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--jk-faint)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="nama@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="jk-input !pl-10"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="jk-btn jk-btn-primary w-full"
              >
                {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isLoading ? 'Mengirim...' : 'Kirim Tautan Reset'}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
