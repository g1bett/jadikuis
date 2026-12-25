'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CreditCard, Loader2, X } from 'lucide-react';
import { QUOTA_PACKAGES, type QuotaPackageType } from '@/types/examify';
import { useDashboard } from './DashboardContext';

interface TopUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPaymentSuccess?: () => void;
}

declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        callbacks?: {
          onSuccess?: () => void;
          onPending?: () => void;
          onError?: () => void;
          onClose?: () => void;
        }
      ) => void;
    };
  }
}

const SNAP_SCRIPT_ID = 'midtrans-snap-script';

function getSnapScriptUrl(): string {
  const isProd = process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION?.trim() === 'true';
  return isProd
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js';
}

function loadMidtransSnapScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.snap) return Promise.resolve(true);

  const clientKey = process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY?.trim();
  if (!clientKey) return Promise.resolve(false);

  const existing = document.getElementById(
    SNAP_SCRIPT_ID
  ) as HTMLScriptElement | null;

  if (existing) {
    return new Promise((resolve) => {
      if (window.snap) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(Boolean(window.snap)), {
        once: true,
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
    });
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.id = SNAP_SCRIPT_ID;
    script.src = getSnapScriptUrl();
    script.async = true;
    script.setAttribute('data-client-key', clientKey);
    script.onload = () => resolve(Boolean(window.snap));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;
}

export function TopUpModal({
  isOpen,
  onClose,
  onPaymentSuccess,
}: TopUpModalProps) {
  const { showToast } = useDashboard();
  const [selectedPkg, setSelectedPkg] = useState<QuotaPackageType>('10_quota');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      setIsLoading(false);
      return;
    }
    void loadMidtransSnapScript();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const chosenPkg =
    QUOTA_PACKAGES.find((p) => p.id === selectedPkg) ?? QUOTA_PACKAGES[1];

  const syncOrderStatus = async (orderId: string | undefined) => {
    if (orderId) {
      try {
        await fetch('/api/payment/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId }),
        });
      } catch {
        // Webhook & manual status check in Profile remain as fallback
      }
    }
    onPaymentSuccess?.();
    setTimeout(() => {
      onPaymentSuccess?.();
    }, 2500);
  };

  const handleCheckout = async () => {
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const [res, snapReady] = await Promise.all([
        fetch('/api/payment/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packageType: selectedPkg }),
        }),
        loadMidtransSnapScript(),
      ]);

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        setErrorMsg(data?.error || 'Gagal membuat transaksi pembayaran.');
        return;
      }

      const orderId =
        typeof data.orderId === 'string' ? data.orderId : undefined;

      if (snapReady && window.snap) {
        window.snap.pay(data.token as string, {
          onSuccess: () => {
            showToast(
              'Pembayaran berhasil! Kuota akan segera ditambahkan ke akunmu.',
              'success'
            );
            void syncOrderStatus(orderId);
            onClose();
          },
          onPending: () => {
            showToast(
              'Menunggu pembayaran. Kamu juga bisa cek statusnya kapan saja di halaman Profil.',
              'info'
            );
            void syncOrderStatus(orderId);
            onClose();
          },
          onError: () => {
            setErrorMsg('Pembayaran gagal diproses. Silakan coba lagi.');
          },
          onClose: () => {
            setIsLoading(false);
          },
        });
      } else if (typeof data.redirectUrl === 'string' && data.redirectUrl) {
        window.open(data.redirectUrl, '_blank', 'noopener,noreferrer');
        showToast('Halaman pembayaran Midtrans dibuka di tab baru.', 'info');
        onClose();
      } else {
        setErrorMsg(
          'Midtrans Snap belum termuat. Pastikan NEXT_PUBLIC_MIDTRANS_CLIENT_KEY sudah dikonfigurasi.'
        );
      }
    } catch {
      setErrorMsg('Terjadi kesalahan jaringan saat memulai pembayaran.');
    } finally {
      setIsLoading(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6 jk-backdrop"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md bg-[var(--jk-surface)] rounded-t-2xl sm:rounded-2xl border border-[var(--jk-line)] shadow-[var(--jk-shadow-lg)] p-6 space-y-5 jk-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="jk-display text-[24px] leading-tight text-[var(--jk-ink)]">
              Tambah Kuota
            </h2>
            <p className="text-[13px] text-[var(--jk-muted)] mt-1">
              1 kuota = 1 tryout AI baru atau +10 kapasitas share.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="jk-icon-btn"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 px-3.5 py-2.5 text-[13px] text-[var(--jk-red)]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-2.5">
          {QUOTA_PACKAGES.map((pkg) => {
            const isSelected = selectedPkg === pkg.id;
            return (
              <button
                key={pkg.id}
                type="button"
                onClick={() => setSelectedPkg(pkg.id)}
                className={`w-full text-left p-4 rounded-2xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                  isSelected
                    ? 'border-[var(--jk-brand)] bg-[var(--jk-brand-soft)]/50 shadow-[0_0_0_2px_rgba(37,88,217,0.12)]'
                    : 'border-[var(--jk-line)] hover:border-[var(--jk-line-strong)] bg-[var(--jk-surface)]'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold text-[var(--jk-ink)]">
                      {pkg.label}
                    </span>
                    {pkg.popular && (
                      <span className="jk-chip jk-chip-marker">Populer</span>
                    )}
                  </div>
                  <p className="text-[12.5px] text-[var(--jk-muted)] mt-0.5">
                    {pkg.description}
                  </p>
                </div>
                <div className="jk-mono text-[15px] font-bold text-[var(--jk-ink)] shrink-0">
                  {formatRupiah(pkg.amount)}
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleCheckout()}
          disabled={isLoading}
          className="jk-btn jk-btn-primary w-full"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CreditCard className="w-4 h-4" />
          )}
          <span>
            {isLoading
              ? 'Memproses...'
              : `Bayar ${formatRupiah(chosenPkg.amount)}`}
          </span>
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}
