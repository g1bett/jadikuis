'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { useDashboard } from './DashboardContext';

export function HomeGreeting() {
  const { profile } = useDashboard();
  const displayName =
    profile.full_name?.trim() || profile.email.split('@')[0] || 'Pelajar';
  const firstName = displayName.split(/\s+/)[0];

  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div>
        <h1 className="jk-display text-[30px] sm:text-[36px] leading-tight text-[var(--jk-ink)]">
          Halo, {firstName}.
        </h1>
        <p className="text-[14.5px] text-[var(--jk-muted)] mt-1">
          Mau latihan soal apa hari ini?
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        <Link href="/dashboard/shared" className="jk-btn jk-btn-outline">
          Pakai Kode Share
        </Link>
        <Link
          href="/dashboard/my-tryout?add=1"
          className="jk-btn jk-btn-primary"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Buat Kuis</span>
        </Link>
      </div>
    </div>
  );
}

export function HomeCreditsFooter() {
  const { credits, openTopUpModal } = useDashboard();

  if (credits >= 1) return null;

  return (
    <div className="pt-2 text-[13px] text-[var(--jk-muted)]">
      Kuota kamu saat ini habis.{' '}
      <button
        type="button"
        onClick={openTopUpModal}
        className="font-semibold jk-link"
      >
        Tambah kuota sekarang
      </button>
    </div>
  );
}
