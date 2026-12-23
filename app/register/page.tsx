'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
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
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-sm p-7">
        <div className="flex flex-col items-center text-center mb-6">
          <Link href="/" aria-label="JadiKuis Beranda" className="mb-3">
            <Logo orientation="stacked" iconSize={52} textClassName="text-2xl" />
          </Link>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80 mb-3">
            +2 Kuota Gratis
          </span>

          <h1 className="text-xl font-semibold text-[#0F172A] mb-1">
            Buat Akun Baru
          </h1>
          <p className="text-xs text-slate-500">
            Daftar sekarang dan langsung dapatkan 2 kuota tryout gratis.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3.5 py-2.5 text-xs text-emerald-700">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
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

        <div className="relative my-5">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-[11px]">
            <span className="bg-white px-3 text-slate-400">
              atau daftar dengan email
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="fullName"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Nama
            </label>
            <input
              id="fullName"
              type="text"
              required
              autoComplete="name"
              placeholder="Contoh: Sukindi Jagung"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <div>
            <label
              htmlFor="email"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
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
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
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
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {isLoading ? 'Mendaftarkan...' : 'Daftar & Klaim 2 Kuota'}
            </span>
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Sudah punya akun?{' '}
          <Link
            href="/login"
            className="text-[#1D63FF] font-semibold hover:underline"
          >
            Masuk
          </Link>
        </p>

        <p className="mt-4 pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400">
          Dengan mendaftar, kamu menyetujui{' '}
          <Link href="/terms" className="underline hover:text-slate-600">
            Syarat &amp; Ketentuan
          </Link>{' '}
          dan{' '}
          <Link href="/privacy" className="underline hover:text-slate-600">
            Kebijakan Privasi
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
