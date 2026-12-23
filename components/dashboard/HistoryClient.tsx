'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clock, RotateCcw, Search } from 'lucide-react';
import type { AttemptHistoryItem } from '@/types/examify';
import { formatDateTimeId, formatDurationId } from '@/lib/format';
import { Segmented } from '@/components/ui/Primitives';
import { EnteringTryoutSkeleton } from '@/components/cbt/EnteringTryoutSkeleton';

interface HistoryClientProps {
  initialHistory: AttemptHistoryItem[];
}

export function HistoryClient({ initialHistory }: HistoryClientProps) {
  const router = useRouter();
  const [modeFilter, setModeFilter] = useState<'all' | 'exam' | 'practice'>(
    'all'
  );
  const [query, setQuery] = useState('');
  const [entering, setEntering] = useState<{
    mode: 'practice' | 'exam';
    title: string;
  } | null>(null);

  if (entering) {
    return (
      <EnteringTryoutSkeleton mode={entering.mode} title={entering.title} />
    );
  }

  const examCount = initialHistory.filter((h) => h.mode === 'exam').length;
  const practiceCount = initialHistory.filter(
    (h) => h.mode === 'practice'
  ).length;

  const filtered = initialHistory.filter((item) => {
    if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      if (
        !item.tryout_title.toLowerCase().includes(q) &&
        !item.share_code.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  const handleLaunch = (
    tryoutId: string,
    title: string,
    mode: 'practice' | 'exam'
  ) => {
    setEntering({ mode, title });
    router.push(
      mode === 'exam'
        ? `/tryout/${tryoutId}/exam?duration=15`
        : `/tryout/${tryoutId}/practice`
    );
  };

  return (
    <div className="space-y-6 jk-fade-in">
      <h1 className="jk-display text-[30px] sm:text-[34px] leading-tight text-[var(--jk-ink)]">
        Riwayat Pengerjaan
      </h1>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Segmented
          size="sm"
          value={modeFilter}
          onChange={setModeFilter}
          options={[
            { value: 'all', label: `Semua (${initialHistory.length})` },
            { value: 'exam', label: `Ujian (${examCount})` },
            { value: 'practice', label: `Latihan (${practiceCount})` },
          ]}
          ariaLabel="Filter mode riwayat"
        />

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-[var(--jk-faint)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul kuis..."
            className="jk-input !h-9 !pl-9 !text-[13px]"
          />
        </div>
      </div>

      {/* History List */}
      {filtered.length === 0 ? (
        <div className="jk-card p-10 text-center space-y-3 max-w-md mx-auto">
          <p className="text-[15px] font-semibold text-[var(--jk-ink)]">
            {initialHistory.length === 0
              ? 'Belum ada riwayat pengerjaan'
              : 'Tidak ada riwayat yang cocok'}
          </p>
          <p className="text-[13px] text-[var(--jk-muted)]">
            {initialHistory.length === 0
              ? 'Selesaikan satu sesi latihan atau ujian agar skor dan waktumu tercatat di sini.'
              : 'Coba ubah filter atau kata kunci pencarian.'}
          </p>
          {initialHistory.length === 0 && (
            <Link
              href="/dashboard/my-tryout"
              className="jk-btn jk-btn-primary jk-btn-sm mt-1"
            >
              Ke My Kuis
            </Link>
          )}
        </div>
      ) : (
        <div className="jk-card overflow-hidden divide-y divide-[var(--jk-line)]">
          {filtered.map((item) => {
            const scoreTone =
              item.score_percentage >= 70
                ? 'text-[var(--jk-green)]'
                : item.score_percentage >= 50
                  ? 'text-[#947100]'
                  : 'text-[var(--jk-red)]';

            const isExam = item.mode === 'exam';

            return (
              <div
                key={item.id}
                className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[var(--jk-sunken)]/60 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <h2 className="text-[14.5px] font-semibold text-[var(--jk-ink)] truncate">
                    {item.tryout_title}
                  </h2>

                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--jk-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--jk-ink-2)]">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isExam
                            ? 'bg-[var(--jk-brand)]'
                            : 'bg-[var(--jk-green)]'
                        }`}
                      />
                      {isExam ? 'Ujian' : 'Latihan'}
                    </span>
                    <span className="text-[var(--jk-faint)]">·</span>
                    <span>{formatDateTimeId(item.created_at)}</span>
                    {item.duration_seconds !== null && (
                      <>
                        <span className="text-[var(--jk-faint)]">·</span>
                        <span className="inline-flex items-center gap-1 jk-mono text-[11.5px]">
                          <Clock className="w-3 h-3 text-[var(--jk-faint)]" />
                          {formatDurationId(item.duration_seconds)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 sm:gap-5 shrink-0">
                  <div className="text-right">
                    <div
                      className={`jk-mono text-[15px] font-bold leading-tight ${scoreTone}`}
                    >
                      {item.score_percentage}%
                    </div>
                    <div className="text-[11.5px] text-[var(--jk-faint)] mt-0.5">
                      {item.correct_count}/{item.total_questions} benar
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleLaunch(item.tryout_id, item.tryout_title, item.mode)
                    }
                    className="jk-btn jk-btn-ghost jk-btn-sm !text-[var(--jk-muted)] hover:!text-[var(--jk-ink)]"
                    title={`Ulangi ${isExam ? 'ujian' : 'latihan'}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Ulangi</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
