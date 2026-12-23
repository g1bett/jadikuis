import Link from 'next/link';
import { Sparkles, ArrowRight, FileText, Clock, Share2 } from 'lucide-react';
import { Logo } from '@/components/Logo';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        <Link href="/" aria-label="JadiKuis Beranda">
          <Logo iconSize={34} textClassName="text-xl" />
        </Link>

        <div className="flex items-center gap-2.5">
          <Link
            href="/login"
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition"
          >
            Masuk
          </Link>
          <Link
            href="/register"
            className="px-4 py-2 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition"
          >
            Daftar Gratis
          </Link>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-12">
        <div className="max-w-2xl text-center space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-50 border border-amber-200/80 text-amber-700 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>Gratis 2 Kuota Tryout AI untuk Pengguna Baru</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight">
            Ubah Foto &amp; Dokumen Soal Menjadi Simulasi{' '}
            <span className="text-[#1D63FF]">Tryout CBT AI</span>
          </h1>

          <p className="text-sm sm:text-base text-slate-500 max-w-xl mx-auto leading-relaxed">
            Unggah foto kertas soal, file PDF, atau tempel teks soal. Dalam
            hitungan detik, AI menyusunnya menjadi simulasi ujian lengkap
            dengan timer, koreksi otomatis, dan pembahasan langkah demi langkah.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              href="/register"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition"
            >
              <span>Mulai Gratis Sekarang</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/login"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-xl shadow-sm transition"
            >
              <span>Sudah Punya Akun</span>
            </Link>
          </div>
        </div>

        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-3 gap-4 mt-14">
          {[
            {
              icon: FileText,
              title: 'Multi-Tipe Soal UTBK',
              desc: 'Mendukung Pilihan Ganda, Pilihan Ganda Kompleks (>1 jawaban), dan Isian Singkat dengan rumus LaTeX.',
            },
            {
              icon: Clock,
              title: 'Mode Latihan & Ujian',
              desc: 'Belajar santai dengan pembahasan per nomor atau simulasi ujian ber-timer dengan koreksi AI otomatis.',
            },
            {
              icon: Share2,
              title: 'Bagikan via Kode 6 Digit',
              desc: 'Bagikan paket tryout ke teman belajar dengan kode unik hingga 10 orang dan kapasitas fleksibel.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5 space-y-2.5"
              >
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#1D63FF] flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {item.title}
                </h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>
      </main>

      <footer className="w-full border-t border-slate-200/70 bg-white/80">
        <div className="max-w-5xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} JadiKuis. Semua hak dilindungi.</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/terms" className="hover:text-slate-900 transition">
              Syarat &amp; Ketentuan
            </Link>
            <Link href="/privacy" className="hover:text-slate-900 transition">
              Kebijakan Privasi
            </Link>
            <a
              href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@jadikuis.id'}`}
              className="hover:text-slate-900 transition"
            >
              Bantuan
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
