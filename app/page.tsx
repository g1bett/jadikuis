import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { LandingHeroDemo } from '@/components/landing/LandingHeroDemo';

export default function LandingPage() {
  return (
    <div className="min-h-screen jk-hero-glow text-[var(--jk-ink)] flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 h-20 flex items-center justify-between">
        <Link href="/" aria-label="JadiKuis Beranda">
          <Logo iconSize={30} textClassName="text-lg" />
        </Link>

        <div className="flex items-center gap-2">
          <Link href="/login" className="jk-btn jk-btn-ghost jk-btn-sm">
            Masuk
          </Link>
          <Link href="/register" className="jk-btn jk-btn-soft jk-btn-sm">
            Daftar
          </Link>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-10 sm:py-16 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 space-y-6 jk-fade-in">
            <h1 className="jk-display text-[40px] sm:text-[54px] leading-[1.07] text-[var(--jk-ink)]">
              Foto kertas soalmu, langsung jadi{' '}
              <span className="jk-mark italic font-normal">kuis CBT</span>.
            </h1>

            <p className="text-[15.5px] sm:text-[16.5px] text-[var(--jk-muted)] leading-[1.7] max-w-lg">
              Unggah foto, PDF, atau Word. JadiKuis menyusunnya jadi simulasi
              ujian lengkap dengan timer, rumus matematika rapi, dan pembahasan
              per nomor.
            </p>

            <div className="pt-1">
              <Link href="/register" className="jk-btn jk-btn-primary jk-btn-lg">
                <span>Coba Sekarang</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6 jk-fade-in">
            <LandingHeroDemo />
          </div>
        </div>
      </main>

      <footer className="w-full border-t border-[var(--jk-line)] bg-[var(--jk-surface)]/70">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12.5px] text-[var(--jk-muted)]">
          <p>© {new Date().getFullYear()} JadiKuis. Semua hak dilindungi.</p>
          <div className="flex flex-wrap items-center gap-5">
            <Link
              href="/terms"
              className="hover:text-[var(--jk-ink)] transition"
            >
              Syarat &amp; Ketentuan
            </Link>
            <Link
              href="/privacy"
              className="hover:text-[var(--jk-ink)] transition"
            >
              Kebijakan Privasi
            </Link>
            <a
              href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@jadikuis.id'}`}
              className="hover:text-[var(--jk-ink)] transition"
            >
              Bantuan
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
