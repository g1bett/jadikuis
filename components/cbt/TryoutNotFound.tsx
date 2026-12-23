import Link from 'next/link';
import { AlertCircle } from 'lucide-react';

export function TryoutNotFound() {
  return (
    <div className="min-h-screen bg-[var(--jk-paper)] flex items-center justify-center p-6">
      <div className="jk-card p-8 max-w-md w-full text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--jk-red-soft)] text-[var(--jk-red)] flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h1 className="jk-display text-[22px] text-[var(--jk-ink)]">
            Tryout tidak ditemukan
          </h1>
          <p className="text-[13.5px] text-[var(--jk-muted)] leading-relaxed">
            Tryout ini mungkin sudah dihapus atau kamu belum memiliki akses
            melalui kode share 6 digit.
          </p>
        </div>
        <div className="flex items-center justify-center gap-2.5 pt-2">
          <Link href="/dashboard/shared" className="jk-btn jk-btn-outline jk-btn-sm">
            Masukkan Kode Share
          </Link>
          <Link href="/dashboard/my-tryout" className="jk-btn jk-btn-primary jk-btn-sm">
            Ke My Kuis
          </Link>
        </div>
      </div>
    </div>
  );
}
