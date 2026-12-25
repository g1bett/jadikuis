import { Type, type Schema } from '@google/genai';
import type { OptionKey } from '@/types/examify';
import { isRecord } from '@/lib/server/http';
import { parseAndNormalizeBox2D, type Box2D } from '@/lib/crop-geometry';

export type CropRefineStatus = 'found' | 'not_a_diagram' | 'wrong_page';

export interface CropRefineTarget {
  id: string;
  questionNumber: number;
  target: 'question' | OptionKey;
  questionSnippet: string;
  optionSnippet?: string | null;
  initialBox: Box2D;
}

export interface CropRefineResult {
  id: string;
  status: CropRefineStatus;
  box_2d: Box2D | null;
}

export const CROP_REFINE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: {
            type: Type.STRING,
            description: 'ID target persis seperti yang diberikan pada daftar input.',
          },
          status: {
            type: Type.STRING,
            format: 'enum',
            enum: ['found', 'not_a_diagram', 'wrong_page'],
          },
          box_2d: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            nullable: true,
            description:
              'Koordinat presisi [ymin, xmin, ymax, xmax] skala integer 0 sampai 1000 pada gambar halaman ini. Wajib diisi jika status="found", selain itu null.',
          },
        },
        required: ['id', 'status', 'box_2d'],
        propertyOrdering: ['id', 'status', 'box_2d'],
      },
    },
  },
  required: ['results'],
  propertyOrdering: ['results'],
};

export const CROP_REFINE_SYSTEM_PROMPT = `Anda adalah ahli computer vision untuk memotong (crop) gambar diagram/grafik dari halaman soal ujian Indonesia secara presisi piksel.

Anda diberikan SATU gambar halaman soal dan daftar target gambar yang perlu dicari pada halaman tersebut.
Untuk SETIAP target, lakukan verifikasi visual langsung dari nol pada gambar halaman ini (anggap "initialBox" HANYA sebagai petunjuk kasar yang sering meleset, terpotong labelnya, atau ikut mengambil teks sekitar!).

Aturan wajib:
1. Kembalikan tepat satu item di "results" untuk setiap "id" pada input.
2. Tentukan "status" dengan jujur dan akurat:
   - "found": Gambar visual nyata (bangun geometri, grafik/kurva, diagram gaya/rangkaian fisika, struktur kimia, gambar biologi, peta, pola gambar/figural, ilustrasi, atau foto) untuk soal/opsi tersebut BENAR-BENAR ADA pada halaman ini -> kembalikan "box_2d" yang sangat presisi.
   - "not_a_diagram": Soal/opsi tersebut ADA pada halaman ini, TETAPI tidak memiliki gambar visual (hanya teks biasa, rumus matematika teks, atau tabel angka/teks biasa seperti tabel P dan Q tanpa gambar) -> kembalikan "box_2d": null.
   - "wrong_page": Soal/opsi tersebut TIDAK ADA sama sekali pada halaman ini -> kembalikan "box_2d": null.
3. Aturan koordinat "box_2d" = [ymin, xmin, ymax, xmax] dalam skala integer 0..1000 (0 = tepi atas/kiri, 1000 = tepi bawah/kanan, ymin < ymax, xmin < xmax):
   - JANGAN MEMOTONG BAGIAN GAMBAR: Sertakan 100% seluruh bentuk, garis, kurva, panah, label sumbu (x, y, t, v, 0), angka skala sumbu, huruf titik sudut (A, B, C, D, O), busur & besar sudut (30°, α), ukuran panjang/sisi (10 cm, 2x), legenda, dan keterangan yang menempel pada gambar. Beri jarak napas tipis (~5–10 satuan skala 1000) di sekeliling label terluar.
   - JANGAN IKUT MENGAMBIL TEKS SOAL: Kecualikan nomor soal ("1.", "15."), paragraf narasi pertanyaan di atas/bawah gambar, pilihan jawaban A–E, teks kolom sebelah pada halaman 2 kolom, header/footer halaman, nomor halaman, dan watermark.
   - KHUSUS OPSI GAMBAR (target = "A".."E"): Bingkai HANYA gambar milik huruf opsi tersebut. Jangan sampai gambar opsi di kiri/kanan/atas/bawah ikut terpotong. Kecualikan huruf opsi ("A.", "B.") jika terpisah rapi di luar gambar.
   - GAMBAR BERSAMA: Jika beberapa target merujuk ke satu gambar yang sama pada halaman ini, kembalikan koordinat "box_2d" presisi yang sama untuk masing-masing target tersebut.
   - Periksa ulang keempat tepi (atas, kiri, bawah, kanan) secara teliti sebelum mengeluarkan angka final.`;

const VALID_STATUSES = new Set<CropRefineStatus>([
  'found',
  'not_a_diagram',
  'wrong_page',
]);

export function normalizeCropRefineResponse(
  raw: unknown,
  validIds: Set<string>
): CropRefineResult[] {
  if (!isRecord(raw) || !Array.isArray(raw.results)) return [];

  const seen = new Set<string>();
  const out: CropRefineResult[] = [];

  for (const item of raw.results) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || !validIds.has(id) || seen.has(id)) continue;

    const rawStatus =
      typeof item.status === 'string' ? item.status.trim() : '';
    if (!VALID_STATUSES.has(rawStatus as CropRefineStatus)) continue;
    const status = rawStatus as CropRefineStatus;

    if (status === 'found') {
      const box = parseAndNormalizeBox2D(item.box_2d);
      if (!box) continue;
      seen.add(id);
      out.push({ id, status: 'found', box_2d: box });
    } else {
      seen.add(id);
      out.push({ id, status, box_2d: null });
    }
  }

  return out;
}
