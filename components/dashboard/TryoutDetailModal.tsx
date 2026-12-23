'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileEdit,
  History,
  Loader2,
  Play,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { formatDateId, formatDurationId } from '@/lib/format';
import type { TryoutWithMeta } from '@/types/examify';
import { EnteringTryoutSkeleton } from '@/components/cbt/EnteringTryoutSkeleton';
import { useDashboard } from './DashboardContext';

interface TryoutDetailModalProps {
  tryout: TryoutWithMeta | null;
  onClose: () => void;
  onRenamed: (tryoutId: string, newTitle: string) => void;
  onExpandedShare: (
    tryoutId: string,
    newMaxSharedUsers: number,
    remainingCredits: number
  ) => void;
  onDeleted: (tryoutId: string) => void;
}

export function TryoutDetailModal({
  tryout,
  onClose,
  onRenamed,
  onExpandedShare,
  onDeleted,
}: TryoutDetailModalProps) {
  const router = useRouter();
  const { credits, openTopUpModal, showToast } = useDashboard();

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(tryout?.title ?? '');
  const [isSavingRename, setIsSavingRename] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);

  const [showDurationPicker, setShowDurationPicker] = useState(false);
  const [examDurationInput, setExamDurationInput] = useState(15);
  const [showHistory, setShowHistory] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [enteringMode, setEnteringMode] = useState<'practice' | 'exam' | null>(
    null
  );

  useEffect(() => {
    if (tryout) {
      setRenameValue(tryout.title);
      setIsRenaming(false);
      setCopiedCode(false);
      setShowDurationPicker(false);
      setExamDurationInput(15);
      setShowHistory(false);
      setConfirmDelete(false);
      setEnteringMode(null);
      router.prefetch(`/tryout/${tryout.id}/practice`);
    }
  }, [tryout, router]);

  useEffect(() => {
    if (!tryout) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [tryout, onClose]);

  if (!tryout) return null;

  if (enteringMode) {
    return (
      <EnteringTryoutSkeleton mode={enteringMode} title={tryout.title} />
    );
  }

  const isShareFull = tryout.sharedCount >= tryout.max_shared_users;
  const questionCount = tryout.questionCount;

  const handleSaveRename = async () => {
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === tryout.title) {
      setIsRenaming(false);
      setRenameValue(tryout.title);
      return;
    }

    setIsSavingRename(true);
    try {
      const res = await fetch(`/api/tryout/${tryout.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal memperbarui nama tryout.', 'error');
        return;
      }

      onRenamed(tryout.id, trimmed);
      setIsRenaming(false);
      showToast('Nama tryout berhasil diperbarui.', 'success');
    } catch {
      showToast('Terjadi kesalahan jaringan. Silakan coba lagi.', 'error');
    } finally {
      setIsSavingRename(false);
    }
  };

  const handleCopyShareCode = async () => {
    try {
      await navigator.clipboard.writeText(tryout.share_code);
      setCopiedCode(true);
      showToast(`Kode ${tryout.share_code} disalin ke clipboard!`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('Gagal menyalin kode. Salin secara manual.', 'error');
    }
  };

  const handleExpandShareCapacity = async () => {
    if (credits < 1) {
      showToast(
        'Kuota kamu habis. Silakan beli kuota untuk menambah kapasitas share.',
        'error'
      );
      onClose();
      openTopUpModal();
      return;
    }

    setIsExpanding(true);
    try {
      const res = await fetch('/api/tryout/expand-share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tryoutId: tryout.id }),
      });

      const data = await res.json().catch(() => null);

      if (res.status === 402) {
        showToast(
          data?.error || 'Kuota kamu habis. Silakan beli kuota terlebih dahulu.',
          'error'
        );
        onClose();
        openTopUpModal();
        return;
      }

      if (!res.ok || typeof data?.maxSharedUsers !== 'number') {
        showToast(data?.error || 'Gagal menambah kapasitas share.', 'error');
        return;
      }

      onExpandedShare(
        tryout.id,
        data.maxSharedUsers,
        typeof data.remainingCredits === 'number'
          ? data.remainingCredits
          : Math.max(0, credits - 1)
      );
      showToast(
        `Kapasitas share diperluas menjadi ${data.maxSharedUsers} orang! (-1 Kuota)`,
        'success'
      );
    } catch {
      showToast('Terjadi kesalahan jaringan. Silakan coba lagi.', 'error');
    } finally {
      setIsExpanding(false);
    }
  };

  const handleStartPractice = () => {
    if (enteringMode) return;
    setEnteringMode('practice');
    router.push(`/tryout/${tryout.id}/practice`);
  };

  const handleStartExam = () => {
    if (enteringMode) return;
    const safeDuration = Math.max(
      1,
      Math.min(
        240,
        Number.isFinite(examDurationInput) ? Math.round(examDurationInput) : 15
      )
    );
    setEnteringMode('exam');
    router.push(`/tryout/${tryout.id}/exam?duration=${safeDuration}`);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/tryout/${tryout.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal menghapus tryout.', 'error');
        return;
      }

      onDeleted(tryout.id);
      onClose();
      showToast('Paket tryout & gambar terkait dihapus.', 'info');
    } catch {
      showToast('Terjadi kesalahan jaringan. Silakan coba lagi.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 jk-backdrop"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md bg-[var(--jk-surface)] rounded-2xl border border-[var(--jk-line)] shadow-[var(--jk-shadow-lg)] p-6 max-h-[90vh] overflow-y-auto jk-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header & Inline Rename */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex-1 min-w-0">
            {isRenaming ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveRename();
                    } else if (e.key === 'Escape') {
                      setIsRenaming(false);
                      setRenameValue(tryout.title);
                    }
                  }}
                  maxLength={120}
                  disabled={isSavingRename}
                  className="jk-input !h-9 !text-[14px] font-semibold"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => void handleSaveRename()}
                  disabled={isSavingRename}
                  className="jk-btn jk-btn-primary jk-btn-sm"
                >
                  {isSavingRename ? '...' : 'Simpan'}
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <h2 className="text-[16.5px] font-semibold text-[var(--jk-ink)] leading-snug">
                  {tryout.title}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsRenaming(true)}
                  className="jk-icon-btn !w-7 !h-7 shrink-0 -mt-0.5"
                  title="Rename Tryout"
                  aria-label="Rename Tryout"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <p className="text-[12.5px] text-[var(--jk-muted)] mt-1">
              {questionCount} Soal · Dibuat {formatDateId(tryout.created_at)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="jk-icon-btn !w-8 !h-8 shrink-0"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Share Code & Capacity Control (top card, matching clean classic layout) */}
        <div className="rounded-2xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] p-3.5 mb-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11.5px] font-medium text-[var(--jk-muted)] flex items-center gap-1.5">
                <Share2 className="w-3 h-3 text-[var(--jk-brand)]" />
                <span>Kode Share 6 Digit</span>
              </div>
              <div className="text-[15px] jk-mono font-bold tracking-[0.14em] text-[var(--jk-ink)] mt-0.5">
                {tryout.share_code}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyShareCode()}
              className="jk-btn jk-btn-outline jk-btn-sm !h-8 !text-[12px]"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--jk-green)]" />
                  <span className="text-[var(--jk-green)]">Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Kode</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-2.5 border-t border-[var(--jk-line)] flex items-center justify-between gap-2">
            <div className="text-[12px] text-[var(--jk-muted)]">
              Kapasitas Share:{' '}
              <strong
                className={
                  isShareFull ? 'text-[var(--jk-red)]' : 'text-[var(--jk-ink)]'
                }
              >
                {tryout.sharedCount} / {tryout.max_shared_users} orang
              </strong>
            </div>
            <button
              type="button"
              onClick={() => void handleExpandShareCapacity()}
              disabled={isExpanding}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-lg bg-[var(--jk-marker-soft)] hover:bg-[var(--jk-marker)]/70 text-[#7c5c00] border border-[var(--jk-marker-edge)]/40 transition disabled:opacity-60 cursor-pointer"
            >
              {isExpanding ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <UserPlus className="w-3 h-3" />
              )}
              <span>+10 Orang (1 Kuota)</span>
            </button>
          </div>
        </div>

        {/* Mode Selection */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleStartPractice}
            className="w-full flex items-center justify-between px-4 py-3 rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-surface)] hover:border-[var(--jk-brand)] hover:bg-[var(--jk-brand-soft)]/35 transition text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--jk-brand-soft)] text-[var(--jk-brand)] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="text-[14.5px] font-semibold text-[var(--jk-ink)] group-hover:text-[var(--jk-brand)] transition">
                Mode Latihan
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--jk-faint)] shrink-0" />
          </button>

          {!showDurationPicker ? (
            <button
              type="button"
              onClick={() => setShowDurationPicker(true)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-[var(--jk-brand)] hover:bg-[var(--jk-brand-ink)] text-white transition text-left shadow-[0_6px_18px_-8px_rgba(37,88,217,0.48)] cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Play className="w-4 h-4" />
                </div>
                <div className="text-[14.5px] font-semibold">Mode Ujian</div>
              </div>
              <ChevronRight className="w-4 h-4 text-white/75 shrink-0" />
            </button>
          ) : (
            <div className="p-3.5 rounded-2xl border border-[var(--jk-brand-border)] bg-[var(--jk-brand-soft)]/45 space-y-3 jk-fade-in">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="exam-duration-input"
                  className="text-[12.5px] font-semibold text-[var(--jk-ink)]"
                >
                  Set Waktu Ujian (Menit)
                </label>
                <div className="flex items-center gap-1.5">
                  {[15, 30, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setExamDurationInput(m)}
                      className={`px-2 h-7 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                        examDurationInput === m
                          ? 'bg-[var(--jk-brand)] text-white'
                          : 'bg-white text-[var(--jk-ink-2)] border border-[var(--jk-line)]'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="exam-duration-input"
                  type="number"
                  min={1}
                  max={240}
                  value={examDurationInput}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    setExamDurationInput(Number.isNaN(parsed) ? 1 : parsed);
                  }}
                  className="jk-input !w-20 !h-9 text-center jk-mono font-semibold"
                />
                <button
                  type="button"
                  onClick={handleStartExam}
                  className="jk-btn jk-btn-primary !h-9 flex-1 text-[13px]"
                >
                  Mulai Ujian ({Math.max(1, Math.min(240, examDurationInput || 1))}{' '}
                  Menit)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Riwayat Pengerjaan */}
        <div className="mt-5 pt-4 border-t border-[var(--jk-line)]">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            aria-expanded={showHistory}
            className="w-full flex items-center justify-between gap-2 text-[12.5px] font-semibold text-[var(--jk-ink-2)] hover:text-[var(--jk-ink)] transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <ChevronDown
                className={`w-4 h-4 text-[var(--jk-muted)] transition-transform duration-200 ${
                  showHistory ? 'rotate-0' : '-rotate-90'
                }`}
              />
              <History className="w-3.5 h-3.5 text-[var(--jk-brand)]" />
              <span>Riwayat Pengerjaan</span>
            </span>
            <span className="jk-mono text-[11.5px] font-medium text-[var(--jk-faint)]">
              {tryout.attempts.length}
            </span>
          </button>

          {showHistory && (
            <div className="mt-2.5 jk-fade-in">
              {tryout.attempts.length > 0 ? (
                <div className="space-y-1.5">
                  {tryout.attempts.slice(0, 5).map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 text-[12.5px] bg-[var(--jk-sunken)] px-3 py-2 rounded-xl border border-[var(--jk-line)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[var(--jk-muted)] truncate">
                          {formatDateId(att.created_at)}
                        </span>
                        <span
                          className={`jk-chip !h-5 !px-2 !text-[10.5px] ${
                            att.mode === 'practice'
                              ? 'jk-chip-green'
                              : 'jk-chip-brand'
                          }`}
                        >
                          {att.mode === 'practice' ? 'Latihan' : 'Ujian'}
                        </span>
                      </div>
                      <span className="font-semibold text-[var(--jk-ink)] shrink-0">
                        {att.score_percentage}% ({att.correct_count}/
                        {att.total_questions} benar)
                        {typeof att.duration_seconds === 'number' && (
                          <span className="font-normal text-[var(--jk-faint)]">
                            {' '}
                            · {formatDurationId(att.duration_seconds)}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[12.5px] text-[var(--jk-faint)] pl-5">
                  Belum ada riwayat pengerjaan untuk paket ini.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-5 pt-3.5 border-t border-[var(--jk-line)] flex justify-between items-center gap-2">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => setIsRenaming(true)}
              className="text-[12.5px] text-[var(--jk-muted)] hover:text-[var(--jk-ink)] transition cursor-pointer"
            >
              Rename
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                router.push(`/tryout/${tryout.id}/edit`);
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[var(--jk-brand-ink)] hover:text-[var(--jk-brand)] transition cursor-pointer"
            >
              <FileEdit className="w-3.5 h-3.5" />
              <span>Edit Soal &amp; Kunci</span>
            </button>
          </div>

          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={isDeleting}
                className="text-[12.5px] text-[var(--jk-muted)] hover:text-[var(--jk-ink)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
                className="jk-btn jk-btn-danger jk-btn-sm !h-7 !text-[12px]"
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 text-[12.5px] text-[var(--jk-faint)] hover:text-[var(--jk-red)] transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}
