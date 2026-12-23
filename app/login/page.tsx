'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, AlertCircle } from 'lucide-react';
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
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-sm p-7">
        <div className="flex flex-col items-center text-center mb-6">
          <Link href="/" aria-label="JadiKuis Beranda" className="mb-4">
            <Logo orientation="stacked" iconSize={52} textClassName="text-2xl" />
          </Link>

          <h1 className="text-xl font-semibold text-[#0F172A] mb-1">
            Masuk ke JadiKuis
          </h1>
          <p className="text-xs text-slate-500">
            Ubah foto &amp; dokumen soal menjadi simulasi tryout AI.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
            <span>{errorMsg}</span>
          </div>
        )}

        <GoogleAuthButton
          label="Lanjutkan dengan Google"
          nextPath={nextPath}
          disabled={isLoading}
          onError={setErrorMsg}
        />

        <div className="relative my-5">
          <div className="absolute inset-0 flex items-center" aria-hidden="true">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-[11px]">
            <span className="bg-white px-3 text-slate-400">
              atau masuk dengan email
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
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
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="password"
                className="block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-[11px] font-medium text-[#1D63FF] hover:underline"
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
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isLoading ? 'Memproses...' : 'Masuk'}</span>
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Belum punya akun?{' '}
          <Link
            href="/register"
            className="text-[#1D63FF] font-semibold hover:underline"
          >
            Daftar gratis
          </Link>
        </p>

        <p className="mt-4 pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400">
          Dengan masuk, kamu menyetujui{' '}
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

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#1D63FF] animate-spin" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
