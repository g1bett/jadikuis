'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

interface EnteringTryoutSkeletonProps {
  mode: 'practice' | 'exam';
  title?: string;
}

export function EnteringTryoutSkeleton({
  mode,
  title,
}: EnteringTryoutSkeletonProps) {
  const isExam = mode === 'exam';

  return (
    <div
      className="fixed inset-0 z-50 min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink)] flex flex-col overflow-y-auto"
      role="status"
      aria-live="polite"
      aria-label={isExam ? 'Memuat Mode Ujian' : 'Memuat Mode Latihan'}
    >
      <div className="fixed top-0 left-0 right-0 h-1 bg-[var(--jk-brand-soft)] z-50 overflow-hidden">
        <div className="h-full w-2/5 bg-[var(--jk-brand)] rounded-r-full jk-indeterminate" />
      </div>

      <header className="bg-[var(--jk-surface)] border-b border-[var(--jk-line)] px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--jk-paper-2)] animate-pulse shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            {title ? (
              <span className="text-[14.5px] font-semibold text-[var(--jk-ink)] truncate">
                {title}
              </span>
            ) : (
              <div className="h-4 w-44 rounded-md bg-[var(--jk-paper-2)] animate-pulse" />
            )}
            <span
              className={`jk-chip ${isExam ? 'jk-chip-marker' : 'jk-chip-brand'}`}
            >
              {isExam ? 'Mode Ujian' : 'Mode Latihan'}
            </span>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--jk-brand-soft)] border border-[var(--jk-brand-border)] text-[12.5px] font-medium text-[var(--jk-brand-ink)] shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{isExam ? 'Menyiapkan Ujian...' : 'Menyiapkan Latihan...'}</span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start animate-pulse">
        <div className="lg:col-span-8 jk-card p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-[var(--jk-line)]">
            <div className="flex items-center gap-2">
              <div className="h-6 w-24 rounded-lg bg-[var(--jk-brand-soft)]" />
              <div className="h-5 w-28 rounded-lg bg-[var(--jk-paper-2)]" />
            </div>
            <div className="h-7 w-24 rounded-lg bg-[var(--jk-paper-2)]" />
          </div>

          <div className="space-y-2.5">
            <div className="h-4 w-full rounded bg-[var(--jk-paper-2)]" />
            <div className="h-4 w-5/6 rounded bg-[var(--jk-paper-2)]" />
            <div className="h-4 w-2/3 rounded bg-[var(--jk-paper-2)]/70" />
          </div>

          <div className="space-y-2.5 pt-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-14 w-full rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] flex items-center gap-3.5 px-4"
              >
                <div className="w-8 h-8 rounded-full bg-[var(--jk-paper-2)] shrink-0" />
                <div className="h-3.5 w-2/3 rounded bg-[var(--jk-paper-2)]" />
              </div>
            ))}
          </div>
        </div>

        <aside className="lg:col-span-4 jk-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-28 rounded bg-[var(--jk-paper-2)]" />
            <div className="h-3.5 w-12 rounded bg-[var(--jk-paper-2)]/70" />
          </div>
          <div className="grid grid-cols-5 gap-2.5 justify-items-center">
            {Array.from({ length: 15 }).map((_, idx) => (
              <div
                key={idx}
                className="w-10 h-10 rounded-full bg-[var(--jk-paper-2)]"
              />
            ))}
          </div>
        </aside>
      </main>
    </div>
  );
}
