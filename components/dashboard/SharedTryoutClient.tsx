'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Loader2,
  Play,
  Search,
} from 'lucide-react';
import { formatDateId } from '@/lib/format';
import type { SharedTryoutPreview } from '@/types/examify';
import { EnteringTryoutSkeleton } from '@/components/cbt/EnteringTryoutSkeleton';

interface RecentlyAccessedTryout {
  id: string;
  title: string;
  share_code: string;
  questionCount: number;
  accessedAt: string;
}

interface SharedTryoutClientProps {
  recentShared: RecentlyAccessedTryout[];
}

export function SharedTryoutClient({ recentShared }: SharedTryoutClientProps) {
  const router = useRouter();

  const [shareCodeInput, setShareCodeInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<SharedTryoutPreview | null>(
    null
  );
  const [durationInput, setDurationInput] = useState(15);
  const [enteringMode, setEnteringMode] = useState<'practice' | 'exam' | null>(
    null
  );

  const runSearch = async (rawCode: string) => {
    const cleaned = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length !== 6) {
      setSearchError('Masukkan tepat 6 karakter kode unik tryout.');
      setSearchResult(null);
      return;
    }

    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await fetch('/api/tryout/shared', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shareCode: cleaned }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setSearchResult(null);
        setSearchError(
          data?.error ||
            'Kode tryout tidak ditemukan. Periksa kembali kode 6 digit.'
        );
        return;
      }

      const preview = data as SharedTryoutPreview;
      setSearchResult(preview);
      setSearchError(null);
      router.prefetch(`/tryout/${preview.id}/practice`);
      if (
        !preview.isOwner &&
        !recentShared.some((item) => item.id === preview.id)
      ) {
        router.refresh();
      }
    } catch {
      setSearchResult(null);
      setSearchError(
        'Terjadi kesalahan jaringan. Periksa koneksimu dan coba lagi.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(shareCodeInput);
  };

  const safeDuration = Math.max(
    1,
    Math.min(
      240,
      Number.isFinite(durationInput) ? Math.round(durationInput) : 15
    )
  );

  const handleStartPractice = () => {
    if (!searchResult || enteringMode) return;
    setEnteringMode('practice');
    router.push(`/tryout/${searchResult.id}/practice`);
  };

  const handleStartExam = () => {
    if (!searchResult || enteringMode) return;
    setEnteringMode('exam');
    router.push(`/tryout/${searchResult.id}/exam?duration=${safeDuration}`);
  };

  if (enteringMode) {
    return (
      <EnteringTryoutSkeleton
        mode={enteringMode}
        title={searchResult?.title}
      />
    );
  }

  return (
    <div className="max-w-xl space-y-7 jk-fade-in">
      <div>
        <h1 className="jk-display text-[30px] sm:text-[34px] leading-tight text-[var(--jk-ink)]">
          Kode Share
        </h1>
        <p className="text-[14px] text-[var(--jk-muted)] mt-1">
          Masukkan kode 6 digit dari temanmu untuk langsung mulai mengerjakan.
        </p>
      </div>

      <div className="jk-card p-6 space-y-5">
        <form onSubmit={handleSubmit} className="flex gap-2.5">
          <input
            type="text"
            maxLength={6}
            placeholder="UTBK26"
            value={shareCodeInput}
            onChange={(e) => {
              const cleaned = e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, 6);
              setShareCodeInput(cleaned);
              if (searchError) setSearchError(null);
            }}
            disabled={isSearching}
            className="jk-input jk-mono uppercase tracking-[0.22em] text-[16px] font-bold flex-1"
            aria-label="Kode share 6 digit"
          />
          <button
            type="submit"
            disabled={isSearching}
            className="jk-btn jk-btn-primary shrink-0"
          >
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>Cari</span>
          </button>
        </form>

        {searchError && (
          <div className="p-3.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 text-[var(--jk-red)] text-[13px] flex items-start gap-2.5 jk-fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{searchError}</span>
          </div>
        )}

        {searchResult && (
          <div className="p-4 sm:p-5 rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] space-y-4 jk-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="jk-chip jk-chip-brand jk-mono">
                {searchResult.share_code}
              </span>
              <span className="text-[12.5px] text-[var(--jk-muted)]">
                {searchResult.questionCount} soal · Slot{' '}
                {searchResult.sharedCount}/{searchResult.max_shared_users}
              </span>
            </div>

            <div>
              <h2 className="text-[16.5px] font-semibold text-[var(--jk-ink)]">
                {searchResult.title}
              </h2>
              <p className="text-[12.5px] text-[var(--jk-muted)] mt-0.5">
                Dibuat {formatDateId(searchResult.created_at)}
                {searchResult.isOwner ? ' · Milikmu sendiri' : ''}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleStartPractice}
                className="jk-btn jk-btn-outline"
              >
                <BookOpen className="w-4 h-4 text-[var(--jk-brand)]" />
                <span>Mode Latihan</span>
              </button>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={durationInput}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setDurationInput(Number.isNaN(parsed) ? 1 : parsed);
                  }}
                  className="jk-input !w-16 !h-[42px] !px-2 text-center jk-mono font-semibold"
                  title="Durasi ujian (menit)"
                  aria-label="Durasi ujian dalam menit"
                />
                <button
                  type="button"
                  onClick={handleStartExam}
                  className="jk-btn jk-btn-primary flex-1"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Ujian ({safeDuration}m)</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {recentShared.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--jk-ink-2)]">
            <Clock className="w-3.5 h-3.5 text-[var(--jk-muted)]" />
            <span>Pernah diakses</span>
          </div>
          <div className="space-y-2.5">
            {recentShared.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShareCodeInput(item.share_code);
                  void runSearch(item.share_code);
                }}
                className="w-full jk-card-interactive px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-[var(--jk-ink)] truncate">
                    {item.title}
                  </div>
                  <div className="text-[12px] text-[var(--jk-muted)] mt-0.5">
                    {item.questionCount} soal · Diakses{' '}
                    {formatDateId(item.accessedAt)}
                  </div>
                </div>
                <span className="jk-mono text-[12px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--jk-sunken)] text-[var(--jk-ink-2)] shrink-0">
                  {item.share_code}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
