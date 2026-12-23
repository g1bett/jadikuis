'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { formatDateId } from '@/lib/format';
import type { Tryout, TryoutWithMeta } from '@/types/examify';
import { ScoreBar, Segmented } from '@/components/ui/Primitives';
import { useDashboard } from './DashboardContext';

const AddTryoutModal = dynamic(
  () => import('./AddTryoutModal').then((mod) => mod.AddTryoutModal),
  { ssr: false }
);

const TryoutDetailModal = dynamic(
  () => import('./TryoutDetailModal').then((mod) => mod.TryoutDetailModal),
  { ssr: false }
);

interface MyTryoutClientProps {
  initialTryouts: TryoutWithMeta[];
  initialOpenAdd?: boolean;
  initialOpenTryoutId?: string | null;
}

export function MyTryoutClient({
  initialTryouts,
  initialOpenAdd = false,
  initialOpenTryoutId = null,
}: MyTryoutClientProps) {
  const router = useRouter();
  const { credits, setCredits, refreshCredits, openTopUpModal, showToast } =
    useDashboard();

  const [tryouts, setTryouts] = useState<TryoutWithMeta[]>(initialTryouts);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'attempted' | 'new'>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(
    () => initialOpenAdd && credits >= 1
  );
  const [selectedTryoutId, setSelectedTryoutId] = useState<string | null>(() =>
    initialOpenTryoutId &&
    initialTryouts.some((t) => t.id === initialOpenTryoutId)
      ? initialOpenTryoutId
      : null
  );

  useEffect(() => {
    setTryouts(initialTryouts);
  }, [initialTryouts]);

  useEffect(() => {
    if (initialOpenAdd && credits < 1) {
      showToast(
        'Kuota kamu habis. Silakan beli kuota terlebih dahulu.',
        'error'
      );
      openTopUpModal();
    }
  }, [credits, initialOpenAdd, openTopUpModal, showToast]);

  const selectedTryout =
    tryouts.find((t) => t.id === selectedTryoutId) ?? null;

  const filteredTryouts = tryouts.filter((t) => {
    const q = query.trim().toLowerCase();
    if (q && !t.title.toLowerCase().includes(q)) {
      return false;
    }
    if (filter === 'attempted') return t.attempts.length > 0;
    if (filter === 'new') return t.attempts.length === 0;
    return true;
  });

  const handleOpenAddModal = () => {
    if (credits < 1) {
      showToast(
        'Kuota kamu habis. Silakan beli kuota terlebih dahulu.',
        'error'
      );
      openTopUpModal();
      return;
    }
    setIsAddModalOpen(true);
  };

  const handleTryoutCreated = (
    tryout: Tryout,
    remainingCredits: number | null
  ) => {
    const { questions, ...rest } = tryout;
    const hydrated: TryoutWithMeta = {
      ...rest,
      questionCount: Array.isArray(questions) ? questions.length : 0,
      sharedCount: 0,
      attempts: [],
    };
    setTryouts((prev) => [hydrated, ...prev]);

    if (typeof remainingCredits === 'number') {
      setCredits(remainingCredits);
    } else {
      void refreshCredits();
    }

    showToast(`Tryout "${tryout.title}" berhasil dibuat! (-1 Kuota)`, 'success');
    setSelectedTryoutId(tryout.id);
    router.refresh();
  };

  const handleRenamed = (tryoutId: string, newTitle: string) => {
    setTryouts((prev) =>
      prev.map((t) => (t.id === tryoutId ? { ...t, title: newTitle } : t))
    );
    router.refresh();
  };

  const handleExpandedShare = (
    tryoutId: string,
    newMaxSharedUsers: number,
    remainingCredits: number
  ) => {
    setTryouts((prev) =>
      prev.map((t) =>
        t.id === tryoutId ? { ...t, max_shared_users: newMaxSharedUsers } : t
      )
    );
    setCredits(remainingCredits);
    router.refresh();
  };

  const handleDeleted = (tryoutId: string) => {
    setTryouts((prev) => prev.filter((t) => t.id !== tryoutId));
    setSelectedTryoutId(null);
    router.refresh();
  };

  return (
    <div className="space-y-6 jk-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="jk-display text-[30px] sm:text-[34px] leading-tight text-[var(--jk-ink)]">
            My Kuis
          </h1>
          <p className="text-[14px] text-[var(--jk-muted)] mt-1">
            {tryouts.length} paket tersimpan
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenAddModal}
          className="jk-btn jk-btn-primary self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Buat Kuis</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      {tryouts.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'Semua' },
              { value: 'attempted', label: 'Sudah dikerjakan' },
              { value: 'new', label: 'Belum dicoba' },
            ]}
            ariaLabel="Filter tryout"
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
      )}

      {filteredTryouts.length === 0 ? (
        <div className="jk-card p-12 text-center max-w-md mx-auto mt-8 space-y-3">
          <p className="text-[15px] font-semibold text-[var(--jk-ink)]">
            {tryouts.length === 0
              ? 'Belum ada tryout'
              : 'Tidak ada paket yang cocok'}
          </p>
          <p className="text-[13px] text-[var(--jk-muted)]">
            {tryouts.length === 0
              ? 'Unggah foto, PDF, Word, atau tempel teks soal pertamamu untuk mulai latihan.'
              : 'Coba ubah kata kunci pencarian atau filter.'}
          </p>
          {tryouts.length === 0 && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="jk-btn jk-btn-primary jk-btn-sm mt-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Kuis Sekarang</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTryouts.map((item) => {
            const latestScore = item.attempts[0]?.score_percentage ?? null;
            const shareFull = item.sharedCount >= item.max_shared_users;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedTryoutId(item.id)}
                className="jk-card-interactive p-5 text-left flex flex-col justify-between min-h-[168px] cursor-pointer group"
              >
                <div className="space-y-2">
                  <h2 className="text-[15.5px] font-semibold text-[var(--jk-ink)] group-hover:text-[var(--jk-brand)] transition line-clamp-2 leading-snug">
                    {item.title}
                  </h2>
                  <div className="text-[12px] text-[var(--jk-faint)]">
                    {formatDateId(item.created_at)}
                  </div>
                </div>

                <div className="mt-5 space-y-2.5">
                  <div className="flex items-center justify-between text-[12.5px] text-[var(--jk-muted)]">
                    <span>
                      {item.questionCount} soal · Share{' '}
                      <span
                        className={
                          shareFull
                            ? 'text-[var(--jk-red)] font-semibold'
                            : ''
                        }
                      >
                        {item.sharedCount}/{item.max_shared_users}
                      </span>
                    </span>
                    {latestScore !== null ? (
                      <span className="jk-mono font-semibold text-[var(--jk-ink)]">
                        {latestScore}%
                      </span>
                    ) : (
                      <span className="text-[var(--jk-faint)]">Baru</span>
                    )}
                  </div>
                  <ScoreBar value={latestScore} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {isAddModalOpen && (
        <AddTryoutModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
          onCreated={handleTryoutCreated}
        />
      )}

      {selectedTryout && (
        <TryoutDetailModal
          tryout={selectedTryout}
          onClose={() => setSelectedTryoutId(null)}
          onRenamed={handleRenamed}
          onExpandedShare={handleExpandedShare}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}
