'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[AppErrorBoundary]', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[var(--jk-paper)] flex items-center justify-center p-6">
      <div className="max-w-md w-full jk-card p-7 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--jk-red-soft)] text-[var(--jk-red)] flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div>
          <h1 className="jk-display text-[22px] text-[var(--jk-ink)]">
            Terjadi kesalahan tak terduga
          </h1>
          <p className="text-[13.5px] text-[var(--jk-muted)] mt-1.5 leading-relaxed">
            Maaf, halaman ini mengalami kendala sementara. Kamu bisa mencoba
            memuat ulang halaman atau kembali ke beranda.
          </p>
          {error.digest && (
            <p className="text-[11.5px] jk-mono text-[var(--jk-faint)] mt-2">
              Kode Referensi: {error.digest}
            </p>
          )}
        </div>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="jk-btn jk-btn-primary jk-btn-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Coba Lagi</span>
          </button>
          <Link href="/" className="jk-btn jk-btn-outline jk-btn-sm">
            <Home className="w-3.5 h-3.5" />
            <span>Beranda</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
