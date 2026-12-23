'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Check,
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
import { formatDateId } from '@/lib/format';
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
  const [renameValue, setRenameValue] = useState('');
  const [isSavingRename, setIsSavingRename] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);

  const [showDurationPicker, setShowDurationPicker] = useState(false);
  const [examDurationInput, setExamDurationInput] = useState(15);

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
      setConfirmDelete(false);
      setEnteringMode(null);
      router.prefetch(`/tryout/${tryout.id}/practice`);
    }
  }, [tryout, router]);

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
        showToast(
          data?.error || 'Gagal menambah kapasitas share.',
          'error'
        );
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
      Math.min(240, Number.isFinite(examDurationInput) ? Math.round(examDurationInput) : 15)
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

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/35 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200/80 shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto"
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
                      handleSaveRename();
                    } else if (e.key === 'Escape') {
                      setIsRenaming(false);
                      setRenameValue(tryout.title);
                    }
                  }}
                  maxLength={120}
                  disabled={isSavingRename}
                  className="flex-1 min-w-0 px-3 py-1.5 text-sm font-semibold rounded-xl border border-[#1D63FF] focus:outline-none focus:ring-2 focus:ring-blue-100"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleSaveRename}
                  disabled={isSavingRename}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl transition disabled:opacity-60"
                >
                  {isSavingRename ? '...' : 'Simpan'}
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <h2 className="text-base font-semibold text-slate-900 leading-snug">
                  {tryout.title}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsRenaming(true)}
                  className="p-1 text-slate-400 hover:text-[#1D63FF] rounded-lg transition shrink-0 mt-0.5"
                  title="Rename Tryout"
                  aria-label="Rename Tryout"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <p className="text-xs text-slate-500 mt-1">
              {questionCount} Soal • Dibuat {formatDateId(tryout.created_at)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition shrink-0"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Share Code & Capacity Control */}
        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 mb-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                <Share2 className="w-3 h-3 text-[#1D63FF]" />
                <span>Kode Share 6 Digit</span>
              </div>
              <div className="text-sm font-mono font-bold tracking-widest text-slate-900 mt-0.5">
                {tryout.share_code}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyShareCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl transition cursor-pointer"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600">Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Kode</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2">
            <div className="text-[11px] text-slate-600">
              Kapasitas Share:{' '}
              <strong className={isShareFull ? 'text-red-600' : 'text-slate-900'}>
                {tryout.sharedCount} / {tryout.max_shared_users} orang
              </strong>
            </div>
            <button
              type="button"
              onClick={handleExpandShareCapacity}
              disabled={isExpanding}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 transition disabled:opacity-60 cursor-pointer"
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
            className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-[#1D63FF] hover:bg-blue-50/40 transition text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1D63FF] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 group-hover:text-[#1D63FF]">
                  Mode Latihan
                </div>
                <div className="text-[11px] text-slate-500">
                  Tanpa batas waktu &amp; tersedia tombol solusi di setiap soal
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>

          {!showDurationPicker ? (
            <button
              type="button"
              onClick={() => setShowDurationPicker(true)}
              className="w-full flex items-center justify-between p-3.5 rounded-xl bg-[#1D63FF] hover:bg-blue-700 text-white transition text-left shadow-sm cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Play className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold">Mode Ujian</div>
                  <div className="text-[11px] text-blue-100">
                    Atur timer ujian &amp; evaluasi skor otomatis di akhir
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-blue-200 shrink-0" />
            </button>
          ) : (
            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="exam-duration-input"
                  className="text-xs font-semibold text-slate-800"
                >
                  Set Waktu Ujian (Menit)
                </label>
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
                  className="w-20 px-2.5 py-1 text-sm font-semibold text-center rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-[#1D63FF]"
                />
              </div>
              <button
                type="button"
                onClick={handleStartExam}
                className="w-full py-2 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl transition cursor-pointer"
              >
                Mulai Ujian ({Math.max(1, Math.min(240, examDurationInput || 1))} Menit)
              </button>
            </div>
          )}
        </div>

        {/* Riwayat Nilai Ujian */}
        <div className="mt-5 pt-4 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-2">
            <History className="w-3.5 h-3.5 text-[#1D63FF]" />
            <span>Riwayat Nilai Ujian</span>
          </div>
          {tryout.attempts.length > 0 ? (
            <div className="space-y-1.5">
              {tryout.attempts.slice(0, 5).map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-lg border border-slate-200/60"
                >
                  <span className="text-slate-500">
                    {formatDateId(att.created_at)}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {att.score_percentage}% ({att.correct_count}/{att.total_questions} benar)
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Belum ada riwayat ujian untuk paket ini.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-5 pt-3 border-t border-slate-100 flex justify-between items-center gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsRenaming(true)}
              className="text-xs text-slate-500 hover:text-slate-800 transition cursor-pointer"
            >
              Rename
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                router.push(`/tryout/${tryout.id}/edit`);
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1D63FF] hover:text-blue-700 transition cursor-pointer"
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
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="px-2.5 py-1 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg transition disabled:opacity-60"
              >
                {isDeleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
