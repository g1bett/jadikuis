import Link from 'next/link';
import { Home, SearchX } from 'lucide-react';
import { Logo } from '@/components/Logo';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[var(--jk-paper)] flex items-center justify-center p-6">
      <div className="max-w-md w-full jk-card p-8 text-center space-y-5">
        <div className="flex justify-center">
          <Logo iconSize={32} textClassName="text-xl" />
        </div>
        <div className="w-12 h-12 rounded-2xl bg-[var(--jk-brand-soft)] text-[var(--jk-brand)] flex items-center justify-center mx-auto">
          <SearchX className="w-6 h-6" />
        </div>
        <div>
          <h1 className="jk-display text-[24px] text-[var(--jk-ink)]">
            Halaman tidak ditemukan
          </h1>
          <p className="text-[13.5px] text-[var(--jk-muted)] mt-1.5 leading-relaxed">
            Tautan yang kamu tuju mungkin sudah dipindahkan atau tidak tersedia.
          </p>
        </div>
        <Link href="/" className="jk-btn jk-btn-primary jk-btn-sm">
          <Home className="w-3.5 h-3.5" />
          <span>Kembali ke Beranda</span>
        </Link>
      </div>
    </div>
  );
}
