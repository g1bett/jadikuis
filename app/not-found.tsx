import Link from 'next/link';
import { Home, SearchX } from 'lucide-react';
import { Logo } from '@/components/Logo';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200/70 shadow-sm p-8 text-center space-y-5">
        <div className="flex justify-center">
          <Logo iconSize={34} textClassName="text-xl" />
        </div>
        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#1D63FF] flex items-center justify-center mx-auto">
          <SearchX className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            Halaman Tidak Ditemukan
          </h1>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            Tautan yang kamu tuju mungkin sudah dipindahkan atau tidak tersedia.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition"
        >
          <Home className="w-3.5 h-3.5" />
          <span>Kembali ke Beranda</span>
        </Link>
      </div>
    </div>
  );
}
