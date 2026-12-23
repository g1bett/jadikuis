'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { Transaction } from '@/types/examify';
import { createClient } from '@/utils/supabase/client';
import { formatDateId } from '@/lib/format';
import { useDashboard } from './DashboardContext';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;
}

export function ProfileClient() {
  const router = useRouter();
  const { profile, setProfile, setCredits, refreshCredits, showToast } =
    useDashboard();

  const [fullName, setFullName] = useState(profile.full_name ?? '');
  const [isSavingName, setIsSavingName] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoadingTx, setIsLoadingTx] = useState(true);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFullName(profile.full_name ?? '');
  }, [profile.full_name]);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [profile.avatar_url]);

  const loadTransactions = useCallback(async () => {
    setIsLoadingTx(true);
    try {
      const res = await fetch('/api/payment/status', { method: 'GET' });
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.transactions)) {
        setTransactions(data.transactions as Transaction[]);
      }
    } finally {
      setIsLoadingTx(false);
    }
  }, []);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  const handleCheckTransactionStatus = async (orderId: string) => {
    if (syncingOrderId) return;
    setSyncingOrderId(orderId);
    try {
      const res = await fetch('/api/payment/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal memeriksa status pembayaran.', 'error');
        return;
      }

      const nextStatus = data.status as Transaction['status'];
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.order_id === orderId ? { ...tx, status: nextStatus } : tx
        )
      );

      if (typeof data.remainingCredits === 'number') {
        setCredits(data.remainingCredits);
      }

      if (nextStatus === 'paid') {
        if (typeof data.credited === 'number' && data.credited > 0) {
          showToast(
            `Pembayaran terkonfirmasi! +${data.credited} kuota telah ditambahkan.`,
            'success'
          );
        } else {
          showToast(
            'Pembayaran sudah berhasil dan kuota telah masuk.',
            'success'
          );
        }
        await refreshCredits();
      } else if (nextStatus === 'failed') {
        showToast('Transaksi ini dibatalkan atau telah kedaluwarsa.', 'info');
      } else {
        showToast(
          data?.message ||
            'Pembayaran masih berstatus menunggu konfirmasi dari Midtrans.',
          'info'
        );
      }
    } catch {
      showToast('Terjadi kesalahan jaringan saat memeriksa status.', 'error');
    } finally {
      setSyncingOrderId(null);
    }
  };

  const displayName =
    profile.full_name?.trim() || profile.email.split('@')[0] || 'Pengguna';

  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'U';

  const trimmedCurrent = (profile.full_name ?? '').trim();
  const trimmedInput = fullName.trim();
  const isNameChanged = trimmedInput !== trimmedCurrent;

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedInput) {
      showToast('Nama tidak boleh kosong.', 'error');
      return;
    }
    if (!isNameChanged) return;

    setIsSavingName(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: trimmedInput }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal memperbarui nama.', 'error');
        return;
      }

      if (data?.profile) {
        setProfile((prev) => ({
          ...prev,
          full_name: data.profile.full_name,
        }));
      }
      showToast('Nama profil berhasil diperbarui.', 'success');
      router.refresh();
    } catch {
      showToast('Terjadi kesalahan jaringan. Silakan coba lagi.', 'error');
    } finally {
      setIsSavingName(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      showToast(
        'Format foto tidak didukung. Gunakan JPG, PNG, WEBP, atau GIF.',
        'error'
      );
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      showToast('Ukuran foto maksimal 2 MB.', 'error');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/profile/avatar', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal mengunggah foto profil.', 'error');
        return;
      }

      setProfile((prev) => ({
        ...prev,
        avatar_url: data.avatarUrl ?? null,
      }));
      showToast('Foto profil berhasil diperbarui.', 'success');
      router.refresh();
    } catch {
      showToast('Terjadi kesalahan jaringan saat mengunggah foto.', 'error');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!profile.avatar_url || isRemovingAvatar) return;

    setIsRemovingAvatar(true);
    try {
      const res = await fetch('/api/profile/avatar', {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal menghapus foto profil.', 'error');
        return;
      }

      setProfile((prev) => ({
        ...prev,
        avatar_url: null,
      }));
      showToast('Foto profil dihapus.', 'success');
      router.refresh();
    } catch {
      showToast('Terjadi kesalahan jaringan.', 'error');
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmInput.trim().toUpperCase() !== 'HAPUS') {
      showToast('Ketik HAPUS untuk mengonfirmasi penghapusan akun.', 'error');
      return;
    }

    setIsDeletingAccount(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmText: 'HAPUS' }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        showToast(data?.error || 'Gagal menghapus akun.', 'error');
        return;
      }

      const supabase = createClient();
      await supabase.auth.signOut().catch(() => {});
      router.push('/');
      router.refresh();
    } catch {
      showToast('Terjadi kesalahan jaringan. Silakan coba lagi.', 'error');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6 jk-fade-in">
      <div>
        <h1 className="jk-display text-[30px] sm:text-[34px] leading-tight text-[var(--jk-ink)]">
          Profil
        </h1>
        <p className="text-[14px] text-[var(--jk-muted)] mt-1">
          Kelola data akun dan riwayat pembelian kuota.
        </p>
      </div>

      {/* Account & Avatar Card */}
      <form onSubmit={handleSaveName} className="jk-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-[var(--jk-line)]">
          <div className="relative w-16 h-16 shrink-0">
            {profile.avatar_url && !avatarLoadFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarLoadFailed(true)}
                className="w-16 h-16 rounded-full object-cover border border-[var(--jk-line)]"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-[var(--jk-brand-soft)] text-[var(--jk-brand-ink)] border border-[var(--jk-brand-border)] flex items-center justify-center text-lg font-bold jk-mono">
                {initials}
              </div>
            )}

            {(isUploadingAvatar || isRemovingAvatar) && (
              <div className="absolute inset-0 rounded-full bg-[var(--jk-ink)]/45 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-white animate-spin" />
              </div>
            )}
          </div>

          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={isUploadingAvatar || isRemovingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="jk-btn jk-btn-outline jk-btn-sm"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {isUploadingAvatar
                    ? 'Mengunggah...'
                    : profile.avatar_url
                      ? 'Ganti Foto'
                      : 'Unggah Foto'}
                </span>
              </button>

              {profile.avatar_url && (
                <button
                  type="button"
                  disabled={isUploadingAvatar || isRemovingAvatar}
                  onClick={() => void handleRemoveAvatar()}
                  className="jk-btn jk-btn-ghost jk-btn-sm hover:!text-[var(--jk-red)] hover:!bg-[var(--jk-red-soft)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isRemovingAvatar ? 'Menghapus...' : 'Hapus'}</span>
                </button>
              )}
            </div>
            <p className="text-[12px] text-[var(--jk-faint)]">
              JPG, PNG, WEBP, atau GIF · Maks. 2 MB.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-full-name" className="jk-label">
              Nama lengkap
            </label>
            <input
              id="profile-full-name"
              type="text"
              required
              maxLength={80}
              placeholder="Masukkan nama lengkap"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="jk-input"
            />
          </div>

          <div>
            <label htmlFor="profile-email" className="jk-label">
              Email
            </label>
            <input
              id="profile-email"
              type="email"
              readOnly
              disabled
              value={profile.email}
              className="jk-input"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSavingName || !isNameChanged || !trimmedInput}
            className="jk-btn jk-btn-primary jk-btn-sm"
          >
            {isSavingName ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isSavingName ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </form>

      {/* Transaction History */}
      <div className="jk-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[var(--jk-ink)]">
            Riwayat Transaksi Kuota
          </h2>
          <button
            type="button"
            onClick={() => void loadTransactions()}
            disabled={isLoadingTx}
            className="jk-btn jk-btn-ghost jk-btn-sm !h-8"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingTx ? 'animate-spin' : ''}`}
            />
            <span>Muat Ulang</span>
          </button>
        </div>

        {isLoadingTx ? (
          <div className="py-6 flex items-center justify-center gap-2 text-[13px] text-[var(--jk-faint)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat riwayat transaksi...</span>
          </div>
        ) : transactions.length === 0 ? (
          <p className="text-[13px] text-[var(--jk-faint)] py-1">
            Belum ada riwayat pembelian kuota.
          </p>
        ) : (
          <div className="space-y-2.5">
            {transactions.map((tx) => {
              const isSyncing = syncingOrderId === tx.order_id;
              return (
                <div
                  key={tx.id}
                  className="p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                      <span className="font-semibold text-[var(--jk-ink)]">
                        +{tx.quota_amount} kuota
                      </span>
                      <span className="jk-mono font-semibold text-[var(--jk-brand-ink)]">
                        {formatRupiah(tx.gross_amount)}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--jk-muted)] truncate">
                      <span className="jk-mono">{tx.order_id}</span> ·{' '}
                      {formatDateId(tx.created_at)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {tx.status === 'paid' ? (
                      <span className="jk-chip jk-chip-green">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Berhasil</span>
                      </span>
                    ) : tx.status === 'failed' ? (
                      <span className="jk-chip jk-chip-red">
                        <XCircle className="w-3 h-3" />
                        <span>Gagal</span>
                      </span>
                    ) : (
                      <>
                        <span className="jk-chip jk-chip-marker">
                          <Clock className="w-3 h-3" />
                          <span>Menunggu</span>
                        </span>
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() =>
                            void handleCheckTransactionStatus(tx.order_id)
                          }
                          className="jk-btn jk-btn-outline jk-btn-sm !h-7 !text-[12px]"
                        >
                          {isSyncing ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>Cek Status</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[12px] text-[var(--jk-faint)]">
          Sudah membayar tetapi kuota belum masuk? Klik{' '}
          <strong className="text-[var(--jk-muted)]">Cek Status</strong> pada
          transaksi berstatus Menunggu untuk menyinkronkan langsung dengan
          Midtrans.
        </p>
      </div>

      {/* Danger Zone */}
      <div className="jk-card p-6 border-[var(--jk-red)]/30 space-y-3">
        <div className="flex items-center gap-2 text-[var(--jk-red)] text-[14.5px] font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Hapus Akun</span>
        </div>
        <p className="text-[13px] text-[var(--jk-muted)] leading-relaxed">
          Menghapus akun akan menghapus permanen seluruh paket tryout, riwayat
          pengerjaan, sisa kuota, dan foto profilmu. Tindakan ini tidak dapat
          dibatalkan.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="jk-btn jk-btn-outline jk-btn-sm !text-[var(--jk-red)] !border-[var(--jk-red)]/35 hover:!bg-[var(--jk-red-soft)]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Akun Permanen</span>
          </button>
        ) : (
          <div className="p-4 rounded-xl bg-[var(--jk-red-soft)]/70 border border-[var(--jk-red)]/25 space-y-3">
            <label
              htmlFor="delete-account-confirm"
              className="block text-[12.5px] font-medium text-[var(--jk-red)]"
            >
              Ketik <strong>HAPUS</strong> untuk mengonfirmasi penghapusan akun:
            </label>
            <input
              id="delete-account-confirm"
              type="text"
              value={deleteConfirmInput}
              onChange={(e) => setDeleteConfirmInput(e.target.value)}
              placeholder="Ketik HAPUS"
              disabled={isDeletingAccount}
              className="jk-input !h-9"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmInput('');
                }}
                className="jk-btn jk-btn-ghost jk-btn-sm"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isDeletingAccount ||
                  deleteConfirmInput.trim().toUpperCase() !== 'HAPUS'
                }
                onClick={() => void handleDeleteAccount()}
                className="jk-btn jk-btn-danger jk-btn-sm"
              >
                {isDeletingAccount && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {isDeletingAccount
                    ? 'Menghapus Akun...'
                    : 'Konfirmasi Hapus Akun'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
