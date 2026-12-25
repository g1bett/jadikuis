# JadiKuis

**JadiKuis** adalah aplikasi web simulasi **Tryout & CBT (Computer-Based Test)** berbasis AI yang mengubah foto lembar soal, dokumen PDF, file Word (`.docx`), atau teks mentah menjadi kuis interaktif. Dilengkapi dengan plugin KaTeX, pemotongan gambar diagram otomatis, pengatur waktu ujian, penilaian AI, dan pembahasan langkah demi langkah, user hanya perlu mengupload file soal yang dimilikinya untuk langsung memulai latihan

## Fitur Utama

- **Ekstraksi Soal dengan AI** — Mendukung unggahan foto (`JPG`, `PNG`, `WEBP`), dokumen `PDF` multi-halaman, file `DOCX` beserta gambar tersemat, maupun teks soal langsung.
- **Pemotongan Diagram & Gambar Presisi** — Mendeteksi diagram soal maupun opsi bergambar, memverifikasi koordinat visual beresolusi tinggi, serta merapikan tepi crop secara piksel (*anti-clipping* & *smart whitespace trimming*).
- **Berbagai Tipe Soal Standar Ujian Modern** — Pilihan ganda tunggal (*single choice*), pilihan ganda kompleks (*multiple choice*), dan isian singkat/uraian (*short answer*) termasuk dukungan anak soal (`a, b, c, ...`).
- **Rendering Rumus & Tabel Otomatis** — Menampilkan ekspresi matematika, fisika, dan reaksi kimia (`\ce{...}`) menggunakan KaTeX serta tabel Markdown terstruktur.
- **Dua Mode: Mode Latihan & Mode Ujian CBT** — Mode Latihan menyediakan cek pembahasan per nomor secara instan; Mode Ujian dilengkapi *countdown timer*, penyimpanan draf otomatis, bendera *Ragu-ragu*, navigasi nomor soal, serta koreksi isian singkat semantik dengan AI.
- **Editor Soal & Kunci Jawaban** — Pemilik kuis dapat menyunting teks soal, rumus LaTeX (dengan *live preview*), tipe soal, pilihan jawaban, hingga kunci jawaban.
- **Berbagi via Kode 6 Digit & Kontrol Kapasitas** — Setiap paket kuis memiliki kode unik 6 karakter dengan kuota akses awal 10 pengguna yang dapat diperluas secara atomik.
- **Sistem Kuota & Pembayaran Midtrans** — Pengguna baru mendapatkan 2 kuota gratis (dilengkapi proteksi *anti-farming* email alias & *disposable email*), serta pembelian kuota terintegrasi Midtrans Snap & Webhook SHA-512.

## Tech Stack

- **Framework:** Next.js (App Router), React, TypeScript, Tailwind CSS
- **Database, Auth & Storage:** Supabase (PostgreSQL, Row Level Security, Atomic RPC, Supabase Auth & Google OAuth, Supabase Storage)
- **AI Engine:** Google Gemini API (`@google/genai` dengan *Structured Outputs*)
- **Math & Document Processing:** KaTeX, `pdf-lib`, `pdfjs-dist`, `mammoth`
- **Payment Gateway:** Midtrans Snap & Core Status API
- **Rate Limiting:** Upstash Redis REST (dengan *fallback* otomatis ke *in-memory limiter*)

## Struktur

```text
app/
├── api/                 # Route Handlers (auth, tryout AI pipeline, profile, payment)
├── auth/callback/       # OAuth & email confirmation callback
├── dashboard/           # Beranda, My Kuis, Kode Share, Riwayat, Profil
├── tryout/[id]/         # CBT Engine (practice, exam) & Editor soal
└── ...                  # Landing page, login, register, forgot/reset password, legal
components/
├── auth/                # Komponen autentikasi Google
├── cbt/                 # Engine ujian/latihan CBT & komparasi pembahasan
├── dashboard/           # Shell navigasi, modal pembuatan kuis, detail & top-up
├── landing/             # Interactive CBT preview di halaman utama
├── tryout/              # Editor soal & kunci jawaban
└── ui/                  # Komponen UI primitif reusable
lib/
├── client/              # Pipeline render halaman PDF & cropping gambar di browser
├── server/              # Integrasi Gemini AI, Supabase, Midtrans, DOCX, keamanan & storage
├── crop-geometry.ts     # Algoritma normalisasi bbox & pixel-aware smart crop snapping
├── disposable-emails.ts # Filter domain temp-mail & kanonikalisasi email
├── format.ts            # Utilitas format tanggal & durasi Bahasa Indonesia
└── latex.ts             # Parser, normalisasi, dan pemulihan ekspresi LaTeX/KaTeX
supabase/
└── schema.sql           # Skema lengkap PostgreSQL, index, trigger, RPC atomik & RLS
tests/                   # Unit tests (LaTeX, crop geometry, payment, security & storage)
```

## Menjalankan Secara Lokal

1. **Instal dependensi**

   ```bash
   npm install
   ```

2. **Konfigurasi variabel env**

   Salin `.env.local.example` menjadi `.env.local` lalu isi kredensial Supabase, Gemini API, dan Midtrans:

   ```bash
   cp .env.local.example .env.local
   ```

3. **Siapkan database Supabase**

   Jalankan seluruh isi file [`supabase/schema.sql`](./supabase/schema.sql) di **Supabase SQL Editor**. Script bersifat *idempotent* dan otomatis menyiapkan tabel, *trigger* kuota awal, fungsi RPC atomik, serta kebijakan RLS.

4. **Jalankan server pengembangan**

   ```bash
   npm run dev
   ```

   Buka `http://localhost:3000` di browser.

## Pengujian & Kualitas Kode

```bash
npm test          # Menjalankan seluruh unit test
npm run lint      # Memeriksa kualitas kode dengan ESLint
npm run build     # Memverifikasi production build Next.js & TypeScript
```

## Credits 
**Owner: gibett**
- **git:** https://github.com/g1bett
- **ig:** https://instagram.com/g1bett_ [usn gua "g1bett_" github error ajg diilangin "_"nya]



## Honnorable Mention
### w antigravity
### w neon