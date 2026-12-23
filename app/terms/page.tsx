import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Logo } from '@/components/Logo';

export const metadata: Metadata = {
  title: 'Syarat & Ketentuan',
  description:
    'Syarat dan Ketentuan layanan, pembelian kuota, serta kebijakan pengembalian dana JadiKuis.',
};

const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@jadikuis.id';

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col">
      <header className="bg-white border-b border-slate-200/70">
        <div className="max-w-3xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" aria-label="JadiKuis Beranda">
            <Logo iconSize={28} textClassName="text-lg" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Kembali</span>
          </Link>
        </div>
      </header>

      <main className="max-w-3xl w-full mx-auto px-6 py-10 flex-1">
        <article className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-slate-600">
          <div className="border-b border-slate-100 pb-4">
            <h1 className="text-2xl font-bold text-slate-900">
              Syarat &amp; Ketentuan Layanan
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Terakhir diperbarui: Desember 2026
            </p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              1. Ruang Lingkup Layanan
            </h2>
            <p>
              <strong>JadiKuis</strong> adalah platform web berbasis kecerdasan
              buatan (AI) untuk mengonversi dokumen/foto/teks soal menjadi simulasi
              tryout CBT interaktif lengkap dengan mode latihan, mode ujian
              ber-timer, koreksi otomatis, dan pembahasan langkah demi langkah.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              2. Akun &amp; Tanggung Jawab Pengguna
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Pengguna bertanggung jawab menjaga kerahasiaan kredensial akun dan
                seluruh aktivitas yang dilakukan melalui akunnya.
              </li>
              <li>
                Pengguna menjamin bahwa materi soal yang diunggah tidak melanggar
                hukum yang berlaku, hak cipta pihak ketiga, atau mengandung konten
                ilegal.
              </li>
              <li>
                Pengguna dilarang menyalahgunakan API, mencoba memintas sistem
                kuota/kapasitas share, atau melakukan otomasi spam terhadap layanan.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              3. Kuota, Harga &amp; Pembayaran
            </h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Setiap pengguna baru berhak memperoleh 2 kuota gratis. 1 kuota dapat
                digunakan untuk membuat 1 paket tryout AI atau menambah kapasitas
                berbagi (+10 peserta).
              </li>
              <li>
                Pembelian paket kuota tambahan diproses melalui penyedia gerbang
                pembayaran resmi <strong>Midtrans</strong> (QRIS, e-wallet, dan
                gerai ritel yang tersedia).
              </li>
              <li>
                Kuota ditambahkan otomatis segera setelah pembayaran terkonfirmasi.
                Jika terjadi keterlambatan notifikasi, pengguna dapat menekan tombol{' '}
                <strong>Cek Status</strong> di halaman <em>Profile</em>.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              4. Kebijakan Pengembalian Dana (Refund)
            </h2>
            <p>
              Kuota yang telah berhasil ditambahkan ke akun bersifat non-refundable
              (tidak dapat diuangkan kembali), kecuali terjadi kesalahan penagihan
              ganda (<em>double charge</em>) atau kegagalan sistem yang menyebabkan
              kuota tidak masuk setelah pembayaran terkonfirmasi. Jika proses
              ekstraksi soal gagal di server, kuota akan dikembalikan otomatis ke
              saldo akunmu.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              5. Batasan Akurasi AI
            </h2>
            <p>
              Kunci jawaban dan pembahasan yang dihasilkan AI disediakan sebagai
              alat bantu belajar. Meskipun kami terus meningkatkan akurasinya,
              pemilik tryout disarankan meninjau dan dapat memperbaiki soal atau
              kunci jawaban melalui fitur <strong>Edit Soal &amp; Kunci</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-900">
              6. Kontak &amp; Bantuan
            </h2>
            <p>
              Untuk pertanyaan layanan, kendala pembayaran, atau pelaporan masalah,
              hubungi tim dukungan kami di{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="text-[#1D63FF] font-semibold hover:underline"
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
