import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Logo } from '@/components/Logo';

export const metadata: Metadata = {
  title: 'Kebijakan Privasi',
  description:
    'Kebijakan Privasi JadiKuis mengenai pengumpulan, penggunaan, penyimpanan, dan penghapusan data pengguna.',
};

const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@jadikuis.id';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink-2)] flex flex-col">
      <header className="bg-[var(--jk-surface)] border-b border-[var(--jk-line)]">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" aria-label="JadiKuis Beranda">
            <Logo iconSize={28} textClassName="text-lg" />
          </Link>
          <Link
            href="/"
            className="jk-btn jk-btn-ghost jk-btn-sm"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Kembali</span>
          </Link>
        </div>
      </header>

      <main className="max-w-3xl w-full mx-auto px-6 py-10 flex-1">
        <article className="jk-card p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-[var(--jk-ink-2)]">
          <div className="border-b border-[var(--jk-line)] pb-4">
            <h1 className="jk-display text-[28px] text-[var(--jk-ink)]">
              Kebijakan Privasi
            </h1>
            <p className="text-xs text-[var(--jk-faint)] mt-1">
              Terakhir diperbarui: Desember 2026
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              1. Data yang Kami Kumpulkan
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Informasi Akun:</strong> nama tampilan, alamat email, dan
                foto profil (termasuk data profil dasar jika masuk menggunakan
                Google OAuth).
              </li>
              <li>
                <strong>Konten Soal &amp; Hasil Belajar:</strong> file atau teks
                soal yang kamu unggah, paket tryout yang dihasilkan, serta riwayat
                skor pengerjaan ujian.
              </li>
              <li>
                <strong>Data Transaksi:</strong> nomor pesanan (<em>Order ID</em>),
                paket kuota, nominal, dan status pembayaran. Kami{' '}
                <strong>tidak</strong> menyimpan nomor kartu atau kredensial dompet
                digital kamu.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              2. Cara Kami Menggunakan Data
            </h2>
            <p>
              Data digunakan secara terbatas untuk mengautentikasi akun, memproses
              ekstraksi soal serta koreksi jawaban berbasis AI, mengelola kuota dan
              fitur berbagi kode tryout, serta memproses verifikasi transaksi
              pembayaran.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              3. Pemroses Pihak Ketiga
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Supabase:</strong> penyimpanan database, autentikasi, dan
                penyimpanan gambar soal/avatar secara terenkripsi.
              </li>
              <li>
                <strong>Google Gemini API:</strong> pemrosesan ekstraksi soal,
                pembuatan pembahasan, dan penilaian isian singkat. File unggahan
                sementara segera dihapus setelah proses ekstraksi selesai.
              </li>
              <li>
                <strong>Midtrans:</strong> pemrosesan pembayaran kuota secara aman.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              4. Penyimpanan Lokal (Browser)
            </h2>
            <p>
              JadiKuis menggunakan <code>localStorage</code> pada browser untuk
              menyimpan sementara draf jawaban saat sesi tryout berlangsung agar
              jawabanmu tidak hilang ketika halaman di-refresh atau pindah tab.
              Draf dihapus otomatis setelah ujian dikumpulkan.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              5. Hak Pengguna &amp; Penghapusan Data
            </h2>
            <p>
              Kamu berhak mengubah informasi profil, menghapus paket tryout beserta
              gambar terkait kapan saja, atau menghapus akun secara permanen melalui
              menu <strong>Profile → Hapus Akun</strong>. Untuk permintaan privasi
              lainnya, hubungi{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="jk-link font-semibold"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
