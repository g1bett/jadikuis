'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Receipt,
  RefreshCw,
  Save,
  Trash2,
  User as UserIcon,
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
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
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

  // Transaction History & Midtrans Status Sync
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isLoadingTx, setIsLoadingTx] = useState(true);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);

  // Account deletion state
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
          showToast('Pembayaran sudah berhasil dan kuota telah masuk.', 'success');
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
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
          Profile
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Kelola nama tampilan, foto profil, riwayat transaksi, dan keamanan akunmu di JadiKuis.
        </p>
      </div>

      {/* Foto Profil Card */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6">
        <h2 className="text-sm font-semibold text-slate-800 mb-4">
          Foto Profil
        </h2>

        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="relative w-20 h-20 shrink-0">
            {profile.avatar_url && !avatarLoadFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarLoadFailed(true)}
                className="w-20 h-20 rounded-full object-cover border border-slate-200 bg-slate-50"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-blue-50 text-[#1D63FF] border border-blue-100 flex items-center justify-center text-xl font-bold">
                {initials}
              </div>
            )}

            {(isUploadingAvatar || isRemovingAvatar) && (
              <div className="absolute inset-0 rounded-full bg-slate-900/45 flex items-center justify-center">
                <Loader2 className="w-5 h-5 text-white animate-spin" />
              </div>
            )}
          </div>

          <div className="space-y-2.5 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 cursor-pointer"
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
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-50 hover:bg-red-50 text-slate-600 hover:text-red-600 border border-slate-200/80 hover:border-red-200 rounded-xl transition disabled:opacity-60 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isRemovingAvatar ? 'Menghapus...' : 'Hapus Foto'}</span>
                </button>
              )}
            </div>

            <p className="text-xs text-slate-400">
              Format JPG, PNG, WEBP, atau GIF. Ukuran maksimal 2 MB.
            </p>
          </div>
        </div>
      </div>

      {/* Informasi Akun Card */}
      <form
        onSubmit={handleSaveName}
        className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-5"
      >
        <h2 className="text-sm font-semibold text-slate-800">
          Informasi Akun
        </h2>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="profile-full-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Nama Lengkap
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profile-full-name"
                type="text"
                required
                maxLength={80}
                placeholder="Masukkan nama lengkap"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-email"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profile-email"
                type="email"
                readOnly
                disabled
                value={profile.email}
                className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200/80 bg-slate-50 text-slate-500 cursor-not-allowed"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5">
              Email ini digunakan untuk masuk ke akun JadiKuis milikmu.
            </p>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={isSavingName || !isNameChanged || !trimmedInput}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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

      {/* Riwayat Transaksi Kuota Card */}
      <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#1D63FF]" />
            <h2 className="text-sm font-semibold text-slate-800">
              Riwayat Transaksi Kuota
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void loadTransactions()}
            disabled={isLoadingTx}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingTx ? 'animate-spin' : ''}`}
            />
            <span>Muat Ulang</span>
          </button>
        </div>

        {isLoadingTx ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat riwayat transaksi...</span>
          </div>
        ) : transactions.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">
            Belum ada riwayat pembelian kuota.
          </p>
        ) : (
          <div className="space-y-2.5">
            {transactions.map((tx) => {
              const isSyncing = syncingOrderId === tx.order_id;
              return (
                <div
                  key={tx.id}
                  className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        +{tx.quota_amount} Kuota
                      </span>
                      <span className="text-xs font-semibold text-[#1D63FF]">
                        {formatRupiah(tx.gross_amount)}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {tx.order_id}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatDateId(tx.created_at)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {tx.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Berhasil</span>
                      </span>
                    ) : tx.status === 'failed' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-red-50 text-red-600 border border-red-200/70">
                        <XCircle className="w-3 h-3" />
                        <span>Gagal / Kedaluwarsa</span>
                      </span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/70">
                          <Clock className="w-3 h-3" />
                          <span>Menunggu</span>
                        </span>
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() =>
                            void handleCheckTransactionStatus(tx.order_id)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-white border border-slate-200 hover:border-[#1D63FF] hover:text-[#1D63FF] text-slate-700 transition cursor-pointer disabled:opacity-60"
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

        <p className="text-[11px] text-slate-400">
          Sudah membayar tetapi kuota belum masuk? Klik <strong>Cek Status</strong> pada transaksi berstatus Menunggu untuk menyinkronkan langsung dengan Midtrans.
        </p>
      </div>

      {/* Danger Zone: Delete Account */}
      <div className="bg-white rounded-2xl border border-red-200/70 shadow-sm p-6 space-y-3">
        <div className="flex items-center gap-2 text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <h2 className="text-sm font-semibold">Hapus Akun</h2>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          Menghapus akun akan menghapus permanen seluruh paket tryout, riwayat
          nilai, sisa kuota, dan foto profilmu. Tindakan ini tidak dapat dibatalkan.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Akun Permanen</span>
          </button>
        ) : (
          <div className="p-4 rounded-xl bg-red-50/70 border border-red-200 space-y-3">
            <label
              htmlFor="delete-account-confirm"
              className="block text-xs font-medium text-red-800"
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
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-red-200 bg-white focus:outline-none focus:border-red-500"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmInput('');
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-white rounded-xl transition cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-xl transition disabled:opacity-50 cursor-pointer"
              >
                {isDeletingAccount && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>
                  {isDeletingAccount ? 'Menghapus Akun...' : 'Konfirmasi Hapus Akun'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
