'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

interface ExitingDashboardSkeletonProps {
  isOwner: boolean;
}

export function ExitingDashboardSkeleton({
  isOwner,
}: ExitingDashboardSkeletonProps) {
  const destinationLabel = isOwner ? 'My Kuis' : 'Kode Share';
  const activeNavIndex = isOwner ? 1 : 2;

  return (
    <div
      className="min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink)] flex flex-col md:flex-row relative"
      role="status"
      aria-live="polite"
      aria-label={`Kembali ke ${destinationLabel}`}
    >
      <div className="fixed top-0 left-0 right-0 h-1 bg-[var(--jk-brand-soft)] z-50 overflow-hidden">
        <div className="h-full w-2/5 bg-[var(--jk-brand)] rounded-r-full jk-indeterminate" />
      </div>

      <header className="md:hidden sticky top-0 z-30 h-14 px-4 bg-[var(--jk-sidebar)] border-b border-[var(--jk-line)] flex items-center justify-between animate-pulse">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--jk-nav-active)]" />
          <div className="h-4 w-24 rounded-md bg-[var(--jk-nav-active)]" />
        </div>
        <div className="h-6 w-20 rounded-full bg-[var(--jk-marker-soft)]" />
      </header>

      <aside className="hidden md:flex md:flex-col w-[240px] bg-[var(--jk-sidebar)] border-r border-[var(--jk-line)] shrink-0 sticky top-0 h-screen animate-pulse">
        <div className="flex flex-col justify-between h-full">
          <div className="p-5">
            <div className="flex items-center gap-2.5 px-2 mb-8">
              <div className="w-7 h-7 rounded-lg bg-[var(--jk-brand-soft)]" />
              <div className="h-5 w-24 rounded-md bg-[var(--jk-nav-active)]" />
            </div>

            <div className="space-y-1.5">
              {Array.from({ length: 5 }).map((_, idx) => {
                const isTarget = idx === activeNavIndex;
                return (
                  <div
                    key={idx}
                    className={`w-full flex items-center gap-3 px-3.5 h-10 rounded-xl ${
                      isTarget ? 'bg-[var(--jk-nav-active)]' : ''
                    }`}
                  >
                    <div className="w-4 h-4 rounded bg-[var(--jk-line-strong)]/60" />
                    <div className="h-3.5 w-24 rounded-md bg-[var(--jk-line-strong)]/50" />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-4 border-t border-[var(--jk-line)]">
            <div className="rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-surface)] p-3.5 h-16" />
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 px-5 sm:px-9 py-7 sm:py-10 max-w-5xl w-full mx-auto space-y-6">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--jk-surface)] border border-[var(--jk-line)] text-[12.5px] font-medium text-[var(--jk-ink-2)]">
          <Loader2 className="w-3.5 h-3.5 text-[var(--jk-brand)] animate-spin" />
          <span>Kembali ke {destinationLabel}...</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="jk-card p-5 min-h-[164px] flex flex-col justify-between"
            >
              <div className="space-y-2.5">
                <div className="h-3 w-16 rounded bg-[var(--jk-paper-2)]" />
                <div className="h-4 w-3/4 rounded-md bg-[var(--jk-paper-2)]" />
              </div>
              <div className="h-1 w-full rounded-full bg-[var(--jk-paper-2)]" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
