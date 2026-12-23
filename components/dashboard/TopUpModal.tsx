'use client';

import React, { useEffect, useState } from 'react';
import { X, CreditCard, Sparkles, Loader2, AlertCircle } from 'lucide-react';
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
  const isProd = process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION === 'true';
  return isProd
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js';
}

function loadMidtransSnapScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.snap) return Promise.resolve(true);

  const clientKey = process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY;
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
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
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

  // Preload Midtrans Snap script as soon as the modal opens
  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      setIsLoading(false);
      return;
    }
    void loadMidtransSnapScript();
  }, [isOpen]);

  if (!isOpen) return null;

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
    // Follow-up refresh in case settlement propagates shortly after popup closes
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
              'Menunggu pembayaran. Kamu juga bisa cek statusnya kapan saja di halaman Profile.',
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
        showToast(
          'Halaman pembayaran Midtrans dibuka di tab baru.',
          'info'
        );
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

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200/70 shadow-xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 mb-1">
              <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>Top Up Kuota JadiKuis</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">Beli Kuota Tryout</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              1 kuota dapat digunakan untuk membuat 1 tryout AI atau menambah +10 kapasitas share.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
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
                className={`w-full text-left p-4 rounded-xl border transition flex items-center justify-between gap-3 cursor-pointer ${
                  isSelected
                    ? 'border-[#1D63FF] bg-blue-50/50 ring-2 ring-blue-100'
                    : 'border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/70'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {pkg.label}
                    </span>
                    {pkg.popular && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        Populer
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {pkg.description}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-[#1D63FF]">
                    {formatRupiah(pkg.amount)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleCheckout}
          disabled={isLoading}
          className="w-full py-2.5 px-4 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CreditCard className="w-4 h-4" />
          )}
          <span>{isLoading ? 'Memproses...' : 'Lanjut Pembayaran'}</span>
        </button>
      </div>
    </div>
  );
}
