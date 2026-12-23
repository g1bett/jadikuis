'use client';

import React from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-[#faf9f6] text-[#1b1e26] flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl border border-[#e7e3da] shadow-sm p-7 text-center space-y-4">
          <h1 className="text-lg font-bold text-[#1b1e26]">
            Aplikasi Sedang Mengalami Gangguan
          </h1>
          <p className="text-xs text-[#6c7282] leading-relaxed">
            Mohon maaf atas ketidaknyamanannya. Silakan muat ulang halaman untuk
            melanjutkan.
          </p>
          {error.digest && (
            <p className="text-[11px] font-mono text-[#989dab]">
              Ref: {error.digest}
            </p>
          )}
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 text-xs font-semibold bg-[#2558d9] hover:bg-[#1d46b2] text-white rounded-xl transition cursor-pointer"
          >
            Muat Ulang Aplikasi
          </button>
        </div>
      </body>
    </html>
  );
}
