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
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-sm p-7">
        <div className="flex flex-col items-center text-center mb-6">
          <Link href="/" aria-label="JadiKuis Beranda" className="mb-4">
            <Logo orientation="stacked" iconSize={48} textClassName="text-2xl" />
          </Link>

          <h1 className="text-xl font-semibold text-[#0F172A] mb-1">
            Atur Password Baru
          </h1>
          <p className="text-xs text-slate-500">
            Masukkan password baru yang kuat untuk mengamankan akun JadiKuis milikmu.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {success ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200/80 px-4 py-3.5 text-xs text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>
              Password berhasil diperbarui! Mengalihkanmu ke dashboard...
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="new-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Password Baru
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="new-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Minimal 6 karakter"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Konfirmasi Password Baru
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
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{isLoading ? 'Menyimpan...' : 'Simpan Password Baru'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
