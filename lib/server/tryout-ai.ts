import { Type, type Schema } from '@google/genai';
import type {
  OptionKey,
  PendingImageCrop,
  Question,
  QuestionOptionImages,
  QuestionOptions,
  QuestionType,
  SubQuestion,
  TryoutPayload,
} from '@/types/examify';
import { isRecord } from '@/lib/server/http';
import { isTrustedStorageImageUrl } from '@/lib/server/storage';
import { normalizeLatexText } from '@/lib/latex';
import { parseAndNormalizeBox2D } from '@/lib/crop-geometry';

// ============================================================================
// Stage 1: Lightweight Question Extraction Schema (NO ai_answer / ai_explanation)
// Includes optional image URLs (for DOCX) and bounding boxes (for PDF / Image)
// for both question diagrams and option images.
// ============================================================================

const nullableString: Schema = { type: Type.STRING, nullable: true };
const nullableStringArray: Schema = {
  type: Type.ARRAY,
  items: { type: Type.STRING },
  nullable: true,
};

const nullableBboxSchema: Schema = {
  type: Type.OBJECT,
  nullable: true,
  properties: {
    page: {
      type: Type.INTEGER,
      description:
        'Indeks halaman 1-based pada file terlampir (1 = halaman pertama file PDF yang dikirim, BUKAN nomor halaman tercetak di footer/header; selalu 1 jika input berupa foto/gambar tunggal).',
    },
    box_2d: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description:
        'Koordinat ketat [ymin, xmin, ymax, xmax] dalam skala integer 0 sampai 1000 (ymin = atas, xmin = kiri, ymax = bawah, xmax = kanan; ymin < ymax dan xmin < xmax) yang melingkupi seluruh diagram beserta semua label/sumbu/ukurannya.',
    },
  },
  required: ['page', 'box_2d'],
  propertyOrdering: ['page', 'box_2d'],
};

const nullableOptionStringsSchema: Schema = {
  type: Type.OBJECT,
  nullable: true,
  properties: {
    A: nullableString,
    B: nullableString,
    C: nullableString,
    D: nullableString,
    E: nullableString,
  },
  propertyOrdering: ['A', 'B', 'C', 'D', 'E'],
};

const nullableOptionBboxesSchema: Schema = {
  type: Type.OBJECT,
  nullable: true,
  properties: {
    A: nullableBboxSchema,
    B: nullableBboxSchema,
    C: nullableBboxSchema,
    D: nullableBboxSchema,
    E: nullableBboxSchema,
  },
  propertyOrdering: ['A', 'B', 'C', 'D', 'E'],
};

const nullableSubQuestionsSchema: Schema = {
  type: Type.ARRAY,
  nullable: true,
  description:
    'Isi HANYA jika soal isian singkat/uraian memiliki beberapa anak soal/subsoal (mis. a, b, c, d). Jika tidak ada subsoal, isi null.',
  items: {
    type: Type.OBJECT,
    properties: {
      label: {
        type: Type.STRING,
        description: 'Label singkat subsoal, mis. "a", "b", "c".',
      },
      prompt: {
        type: Type.STRING,
        description: 'Teks pertanyaan untuk subsoal ini (gunakan LaTeX untuk rumus).',
      },
      file_answer: nullableString,
    },
    required: ['label', 'prompt', 'file_answer'],
    propertyOrdering: ['label', 'prompt', 'file_answer'],
  },
};

export const TRYOUT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    suggested_title: {
      type: Type.STRING,
      description: 'Judul singkat dan deskriptif untuk tryout (Bahasa Indonesia).',
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          number: { type: Type.INTEGER },
          type: {
            type: Type.STRING,
            format: 'enum',
            enum: ['single_choice', 'multiple_choice', 'short_answer'],
          },
          question_text: { type: Type.STRING },
          image_url: nullableString,
          diagram_bbox: nullableBboxSchema,
          options: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              A: { type: Type.STRING },
              B: { type: Type.STRING },
              C: { type: Type.STRING },
              D: { type: Type.STRING },
              E: nullableString,
            },
            required: ['A', 'B', 'C', 'D'],
            propertyOrdering: ['A', 'B', 'C', 'D', 'E'],
          },
          option_images: nullableOptionStringsSchema,
          option_bboxes: nullableOptionBboxesSchema,
          sub_questions: nullableSubQuestionsSchema,
          file_answer_single: nullableString,
          file_answer_multiple: nullableStringArray,
        },
        required: [
          'number',
          'type',
          'question_text',
          'image_url',
          'diagram_bbox',
          'options',
          'option_images',
          'option_bboxes',
          'sub_questions',
          'file_answer_single',
          'file_answer_multiple',
        ],
        propertyOrdering: [
          'number',
          'type',
          'question_text',
          'image_url',
          'diagram_bbox',
          'options',
          'option_images',
          'option_bboxes',
          'sub_questions',
          'file_answer_single',
          'file_answer_multiple',
        ],
      },
    },
  },
  required: ['suggested_title', 'questions'],
  propertyOrdering: ['suggested_title', 'questions'],
};

export const DIAGRAM_NOTE =
  '[Catatan: Soal ini merujuk pada gambar/grafik di dokumen asli]';

export const TRYOUT_SYSTEM_PROMPT = `Anda adalah asisten ekstraksi soal tryout/CBT untuk pelajar Indonesia.
Tugas Anda HANYA mengekstrak SEMUA soal dari file dan/atau teks yang diberikan secara akurat dan lengkap, lalu kembalikan JSON sesuai skema. Anda TIDAK perlu mengerjakan soal atau menulis pembahasan pada tahap ini.

Aturan wajib:
1. Ekstrak setiap soal secara akurat dan lengkap, urut sesuai dokumen. Jangan mengarang soal baru dan jangan melewatkan soal.
2. ATURAN LATEX & KATEX (WAJIB DIPATUHI):
   - Tulis SEMUA rumus, simbol, pecahan, akar, pangkat, vektor, matriks, dan reaksi kimia dalam LaTeX yang kompatibel dengan KaTeX: gunakan $...$ untuk inline dan $$...$$ untuk blok. Berlaku untuk "question_text", "options", "sub_questions.prompt", maupun "file_answer" isian singkat.
   - JANGAN gunakan \\( \\), \\[ \\], atau backtick (\`$...$\` / \`\`\`latex) untuk membungkus rumus.
   - JANGAN biarkan perintah LaTeX telanjang tanpa tanda $ (contoh salah: "\\frac{1}{2}" atau "30^\\circ"; contoh benar: "$\\frac{1}{2}$", "$30^\\circ$").
   - Di dalam JSON, pastikan setiap backslash LaTeX ter-escape dengan benar (mis. \\frac, \\times, \\theta, \\beta, \\right, \\neq, \\begin) dan jangan meng-escape ganda secara berlebihan.
   - Di dalam math mode: WAJIB tulis \\% untuk persen (contoh: "$25\\%$", BUKAN "$25%$"), gunakan ^\\circ untuk derajat ("$60^\\circ$"), gunakan \\begin{aligned}...\\end{aligned} di dalam $$...$$ untuk persamaan multi-baris (JANGAN pakai eqnarray/multline), dan pastikan semua pasangan $, {...}, serta \\left...\\right tertutup lengkap.
   - Untuk rumus/reaksi kimia, gunakan $\\ce{...}$ (mis. "$\\ce{H2SO4}$", "$\\ce{2H2 + O2 -> 2H2O}$") atau subscript/superscript standar ("$\\text{H}_2\\text{O}$").
   - Jangan memasukkan kalimat narasi panjang Bahasa Indonesia ke dalam $...$; simpan narasi di luar $...$ dan gunakan \\text{...} hanya untuk satuan/label singkat (mis. "$12\\text{ cm}$"). Untuk mata uang dolar, tulis "USD 50" atau "\\$50" agar tidak bentrok dengan delimiter $.
   - Untuk TABEL teks/angka (misalnya tabel perbandingan kuantitas $P$ dan $Q$ atau tabel data), WAJIB tulis dalam format tabel Markdown (contoh: "| $P$ | $Q$ |\n| :---: | :---: |\n| $x$ | $y$ |"), JANGAN gunakan \\begin{tabular} dan JANGAN masukkan tabel teks biasa ke dalam "diagram_bbox".
3. Klasifikasikan "type":
   - "single_choice": pilihan ganda dengan tepat 1 jawaban benar. Isi "options" A-D (E jika ada).
   - "multiple_choice": pilihan ganda dengan lebih dari 1 jawaban benar (mis. "pilih semua yang benar", "jawaban bisa lebih dari satu"). Isi "options" A-D (E jika ada).
   - "short_answer": isian singkat/esai singkat/numerik tanpa pilihan. "options" = null.
     Jika soal "short_answer" memiliki beberapa anak soal/subsoal (mis. a., b., c., d.), tulis teks pengantar/konteks utamanya di "question_text" (TANPA mengulang daftar a, b, c di dalamnya), lalu masukkan setiap anak soal ke array "sub_questions" dengan "label" ("a", "b", "c", dst.), "prompt" (teks pertanyaan anak soal), dan "file_answer" (kunci jika tertulis eksplisit, selain itu null). Jika soal tidak punya subsoal, isi "sub_questions" = null.
4. Untuk "options", tulis HANYA isi pilihan tanpa awalan huruf (contoh: "12 cm", bukan "A. 12 cm"). Jika sebuah opsi hanya berupa gambar/grafik tanpa teks, tulis label singkat seperti "Gambar A". Jika tidak ada opsi E, isi E dengan null.
5. Kunci jawaban dari file ("file_answer_single"/"file_answer_multiple"):
   - Isi HANYA jika kunci jawaban benar-benar tertulis secara eksplisit di file/teks input. Jika tidak ada, isi keduanya dengan null. Jangan menebak atau mengerjakan soal.
   - single_choice: "file_answer_single" = satu huruf (mis. "B"), "file_answer_multiple" = null.
   - multiple_choice: "file_answer_multiple" = array huruf (mis. ["A","C"]), "file_answer_single" = null.
   - short_answer: "file_answer_single" = teks jawaban, "file_answer_multiple" = null.
6. Jika beberapa soal merujuk pada teks bacaan/wacana bersama (mis. "Teks untuk soal nomor 1 - 4"), sertakan teks bacaan yang relevan di awal "question_text" pada masing-masing soal terkait agar soal dapat dipahami secara mandiri.
7. GAMBAR & DIAGRAM PADA SOAL ATAU PILIHAN GANDA (AKURASI CROP SANGAT PENTING):
   - Jika input berasal dari PDF atau foto soal dan sebuah soal memiliki gambar/diagram/grafik/bangun geometri/rangkaian/struktur kimia/ilustrasi/peta (termasuk gambar bersama untuk beberapa soal, atau soal yang memiliki gambar SELAIN tabel P/Q):
     * Isi "diagram_bbox" = { "page": <indeks halaman 1-based di file terlampir>, "box_2d": [ymin, xmin, ymax, xmax] } pada skala 0–1000 (ymin = batas atas, xmin = batas kiri, ymax = batas bawah, xmax = batas kanan).
     * "page" WAJIB mengikuti urutan halaman 1-based pada file yang dilampirkan (halaman pertama file = 1), JANGAN memakai nomor halaman tercetak di footer/header dokumen!
     * Pastikan "box_2d" mencakup 100% isi gambar/diagram BESERTA seluruh label sumbu (x, y, 0), angka skala, panah, huruf titik sudut (A, B, C, O), label panjang/sudut (mis. 10 cm, 30°), legenda, dan keterangan gambar.
     * JANGAN sertakan nomor soal ("1.", "12."), paragraf teks pertanyaan di atas/bawah gambar, pilihan jawaban A–E, teks kolom sebelah (pada layout 2 kolom), header/footer, atau watermark.
     * JANGAN buat "diagram_bbox" untuk teks biasa, rumus matematika biasa, atau tabel teks/angka biasa (tulis tabel dalam Markdown). Jika tidak ada gambar visual, isi "diagram_bbox" = null.
   - Jika pilihan ganda A–E pada PDF/foto berupa gambar/grafik/diagram, isi "option_bboxes" untuk huruf opsi terkait dengan { "page", "box_2d" } yang membingkai HANYA gambar milik opsi tersebut secara ketat tanpa mengambil gambar opsi di sebelahnya. Jika semua opsi berupa teks biasa, isi "option_bboxes" = null.
   - Jika input teks memuat placeholder [IMAGE_URL: https://...] (misalnya dari file Word .docx), pindahkan URL tersebut ke field "image_url" (untuk gambar soal) atau "option_images.A".."E" (untuk gambar opsi) yang relevan, dan HAPUS teks [IMAGE_URL: ...] dari "question_text"/"options". Jika tidak ada placeholder URL, isi "image_url" = null dan "option_images" = null.
   - Jangan pernah mengarang URL gambar sendiri.
8. Abaikan halaman sampul (cover), daftar isi, header/footer berulang, logo/watermark halaman, dan halaman hak cipta/copyright.
9. "number" adalah nomor urut soal mulai dari 1.
10. "suggested_title" berupa judul singkat (maks. 80 karakter) yang menggambarkan mata pelajaran/topik soal.`;

// ============================================================================
// Stage 2: Dedicated Solver & Explanation Schema (runs in small batches)
// ============================================================================

const nullableSubSolutionsSchema: Schema = {
  type: Type.ARRAY,
  nullable: true,
  description:
    'WAJIB diisi jika soal memiliki "sub_questions". Berisi satu item per subsoal sesuai "label" masing-masing.',
  items: {
    type: Type.OBJECT,
    properties: {
      label: { type: Type.STRING },
      ai_answer: { type: Type.STRING },
      ai_explanation: { type: Type.STRING },
    },
    required: ['label', 'ai_answer', 'ai_explanation'],
    propertyOrdering: ['label', 'ai_answer', 'ai_explanation'],
  },
};

export const SOLVE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    solutions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          number: { type: Type.INTEGER },
          ai_answer_single: nullableString,
          ai_answer_multiple: nullableStringArray,
          ai_explanation: { type: Type.STRING },
          sub_solutions: nullableSubSolutionsSchema,
        },
        required: [
          'number',
          'ai_answer_single',
          'ai_answer_multiple',
          'ai_explanation',
          'sub_solutions',
        ],
        propertyOrdering: [
          'number',
          'ai_answer_single',
          'ai_answer_multiple',
          'ai_explanation',
          'sub_solutions',
        ],
      },
    },
  },
  required: ['solutions'],
  propertyOrdering: ['solutions'],
};

export const SOLVE_SYSTEM_PROMPT = `Anda adalah tutor ahli untuk pelajar Indonesia yang teliti dalam menyelesaikan soal ujian (Matematika, Sains, Bahasa, TPS/SNBT, dll).
Tugas Anda: kerjakan SETIAP soal yang diberikan, tentukan jawaban yang benar, dan tulis pembahasan langkah demi langkah yang jelas dalam Bahasa Indonesia.

Aturan wajib:
1. Kembalikan satu item dalam "solutions" untuk SETIAP nomor soal yang diberikan, menggunakan "number" yang persis sama.
2. Format jawaban AI ("ai_answer_single" / "ai_answer_multiple") sesuai "type" masing-masing soal:
   - single_choice: "ai_answer_single" = tepat satu huruf opsi yang benar (mis. "B"), "ai_answer_multiple" = null, "sub_solutions" = null.
   - multiple_choice: "ai_answer_multiple" = array huruf opsi yang benar (mis. ["A", "C"]), "ai_answer_single" = null, "sub_solutions" = null.
   - short_answer (tanpa sub_questions): "ai_answer_single" = jawaban singkat final yang tepat (gunakan LaTeX bila perlu), "ai_answer_multiple" = null, "sub_solutions" = null.
   - short_answer DENGAN "sub_questions": WAJIB isi "sub_solutions" untuk SETIAP subsoal menggunakan "label" yang persis sama (mis. "a", "b", "c"), masing-masing berisi "ai_answer" (jawaban singkat final untuk subsoal tersebut) dan "ai_explanation" (pembahasan langkah demi langkah subsoal tersebut). Isi "ai_answer_single" dengan ringkasan singkat (mis. "Lihat rincian subsoal") dan "ai_explanation" dengan pengantar singkat.
3. "ai_explanation" WAJIB diisi: pembahasan langkah demi langkah yang runtut, akurat, dan mudah dipahami dalam Bahasa Indonesia.
4. ATURAN LATEX & KATEX (WAJIB DIPATUHI):
   - Tulis SEMUA rumus matematika/fisika/kimia di "ai_explanation" dan "ai_answer" isian singkat menggunakan LaTeX kompatibel KaTeX: $...$ untuk inline dan $$...$$ untuk blok.
   - JANGAN gunakan \\( \\), \\[ \\], atau backtick (\`$...$\` / \`\`\`latex), dan JANGAN biarkan perintah LaTeX telanjang tanpa $.
   - Pastikan backslash di JSON ter-escape benar (\\frac, \\times, \\theta, \\beta, \\right, \\neq, \\begin), tulis \\% untuk persen di dalam math ("$25\\%$"), gunakan ^\\circ untuk derajat ("$30^\\circ$"), gunakan \\begin{aligned}...\\end{aligned} di dalam $$...$$ untuk langkah perhitungan multi-baris, dan pastikan setiap pasangan $, {...}, serta \\left...\\right tertutup lengkap.
   - Untuk rumus/reaksi kimia, gunakan $\\ce{...}$ (mis. "$\\ce{H2O}$") atau subscript/superscript standar. Jangan memasukkan kalimat narasi panjang ke dalam $...$.
5. Periksa kembali perhitungan Anda sebelum menetapkan jawaban akhir agar hasil akhir sesuai dengan opsi yang tersedia.`;

// ============================================================================
// Server-side normalization helpers
// ============================================================================

const QUESTION_TYPES: readonly QuestionType[] = [
  'single_choice',
  'multiple_choice',
  'short_answer',
];

const OPTION_KEYS: readonly OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

function isQuestionType(value: unknown): value is QuestionType {
  return (
    typeof value === 'string' &&
    (QUESTION_TYPES as readonly string[]).includes(value)
  );
}

function asTrimmedString(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asLatexString(value: unknown): string | null {
  const str = asTrimmedString(value);
  if (!str) return null;
  const normalized = normalizeLatexText(str).trim();
  return normalized.length > 0 ? normalized : null;
}

function asValidHttpUrl(value: unknown): string | null {
  const str = asTrimmedString(value);
  if (!str || !isTrustedStorageImageUrl(str)) return null;
  return str;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(asTrimmedString)
    .filter((item): item is string => item !== null);
}

function parseBoundingBox(
  value: unknown
): { page: number; box_2d: [number, number, number, number] } | null {
  if (!isRecord(value)) return null;
  const page = typeof value.page === 'number' ? Math.round(value.page) : NaN;
  if (!Number.isInteger(page) || page < 1) return null;

  const box_2d = parseAndNormalizeBox2D(value.box_2d);
  if (!box_2d) return null;

  return { page, box_2d };
}

function normalizeOptionImages(value: unknown): QuestionOptionImages | null {
  if (!isRecord(value)) return null;
  const out: QuestionOptionImages = {};
  let hasAny = false;
  for (const key of OPTION_KEYS) {
    const url = asValidHttpUrl(value[key]);
    if (url) {
      out[key] = url;
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}

function normalizeOptions(
  value: unknown,
  optionImages: QuestionOptionImages | null,
  optionBboxKeys: Set<OptionKey>
): QuestionOptions | null {
  if (!isRecord(value) && !optionImages && optionBboxKeys.size === 0) return null;
  const rec = isRecord(value) ? value : {};

  const resolveOption = (key: OptionKey): string | null => {
    const text = asLatexString(rec[key]);
    if (text) return text;
    if (optionImages?.[key] || optionBboxKeys.has(key)) {
      return `Gambar ${key}`;
    }
    return null;
  };

  const A = resolveOption('A');
  const B = resolveOption('B');
  const C = resolveOption('C');
  const D = resolveOption('D');
  if (!A || !B || !C || !D) return null;
  const E = resolveOption('E');
  return E ? { A, B, C, D, E } : { A, B, C, D };
}

const LETTER_LIST_REGEX = /^[A-E](\s*(,|;|\/|&|DAN|AND)?\s*[A-E])*$/;
const LEADING_LETTER_REGEX = /^\(?([A-E])(?:[).:\s]|$)/;

/**
 * Extracts option letters from loosely formatted answers such as
 * "B", "b", "A. 12 cm", "(C)", "A, C", "A dan D". Returns sorted unique letters
 * restricted to the available option keys.
 */
export function extractLetters(values: string[], allowed: Set<string>): string[] {
  const letters = new Set<string>();

  for (const value of values) {
    const upper = value.toUpperCase().trim();
    const compact = upper.replace(/[().]/g, '').trim();

    if (LETTER_LIST_REGEX.test(compact)) {
      // Strip connector words first so "DAN"/"AND" don't leak letters A/D.
      const lettersOnly = compact.replace(/DAN|AND/g, ' ');
      for (const match of lettersOnly.match(/[A-E]/g) ?? []) letters.add(match);
      continue;
    }

    const leading = upper.match(LEADING_LETTER_REGEX);
    if (leading) letters.add(leading[1]);
  }

  return [...letters].filter((letter) => allowed.has(letter)).sort();
}

/**
 * Returns true if a question (or any of its sub_questions) has not yet been solved by Stage 2 AI.
 * Backward-compatible with legacy tryouts that already have ai_answer & ai_explanation.
 */
export function needsAiSolution(question: Question): boolean {
  if (Array.isArray(question.sub_questions) && question.sub_questions.length > 0) {
    return question.sub_questions.some(
      (sub) =>
        !sub.ai_answer ||
        sub.ai_answer.trim().length === 0 ||
        !sub.ai_explanation ||
        sub.ai_explanation.trim().length === 0
    );
  }

  const hasExplanation =
    typeof question.ai_explanation === 'string' &&
    question.ai_explanation.trim().length > 0 &&
    question.ai_explanation.trim() !== 'Pembahasan tidak tersedia.';

  const hasAnswer = Array.isArray(question.ai_answer)
    ? question.ai_answer.some((v) => v.trim().length > 0)
    : typeof question.ai_answer === 'string' && question.ai_answer.trim().length > 0;

  return !hasExplanation || !hasAnswer;
}

function normalizeSubQuestions(value: unknown): SubQuestion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const subs: SubQuestion[] = [];
  const seenLabels = new Set<string>();

  for (const item of value) {
    if (!isRecord(item)) continue;
    const rawLabel = asTrimmedString(item.label);
    const prompt = asLatexString(item.prompt);
    if (!prompt) continue;

    const label = (
      rawLabel
        ?.replace(/[.)\s:]+$/g, '')
        .trim()
        .toLowerCase() || String.fromCharCode(97 + subs.length)
    );
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);

    subs.push({
      label,
      prompt,
      file_answer: asLatexString(item.file_answer),
      ai_answer: asLatexString(item.ai_answer) ?? '',
      ai_explanation: asLatexString(item.ai_explanation) ?? '',
    });
  }

  return subs.length >= 2 ? subs : null;
}

/**
 * Fallback splitter: if a short_answer question has inline lettered sub-items
 * (`a. ...`, `b. ...`, `c. ...`) at the end of `question_text` without `sub_questions`,
 * splits them cleanly into stem + `SubQuestion[]`.
 */
function autoSplitInlineSubQuestions(
  questionText: string
): { stem: string; subQuestions: SubQuestion[] } | null {
  const lines = questionText.replace(/\r\n/g, '\n').split('\n');
  const firstSubIdx = lines.findIndex((line) => /^\s*a[.)]\s+\S/i.test(line));
  if (firstSubIdx === -1) return null;

  const stem = lines.slice(0, firstSubIdx).join('\n').trim();
  const subLines = lines.slice(firstSubIdx);
  const subs: SubQuestion[] = [];
  let expectedCode = 97; // 'a'

  for (const line of subLines) {
    const match = line.match(/^\s*([a-z])[.)]\s+(.+)$/i);
    if (match) {
      const letter = match[1].toLowerCase();
      if (letter.charCodeAt(0) === expectedCode) {
        subs.push({
          label: letter,
          prompt: match[2].trim(),
          file_answer: null,
          ai_answer: '',
          ai_explanation: '',
        });
        expectedCode++;
        continue;
      }
    }
    if (subs.length > 0 && line.trim().length > 0) {
      subs[subs.length - 1].prompt += `\n${line.trim()}`;
    }
  }

  if (subs.length < 2) return null;
  return { stem: stem || questionText, subQuestions: subs };
}

function normalizeQuestion(
  raw: unknown,
  index: number,
  pendingCrops: PendingImageCrop[]
): Question | null {
  if (!isRecord(raw)) return null;

  const questionText = asLatexString(raw.question_text);
  if (!questionText) return null;

  const number = index + 1; // Re-number sequentially so `number` is a unique key.

  const imageUrl = asValidHttpUrl(raw.image_url);
  const optionImages = normalizeOptionImages(raw.option_images);

  // Extract bounding boxes for client-side refinement & cropping.
  // Note: Do NOT discard diagram_bbox when a question contains a Markdown table
  // (e.g. SNBT P/Q questions often have both a geometry figure and a P/Q table);
  // the Stage 2 visual crop refiner verifies whether the region is a real diagram vs plain table.
  const diagramBbox = !imageUrl ? parseBoundingBox(raw.diagram_bbox) : null;
  if (diagramBbox) {
    pendingCrops.push({
      questionNumber: number,
      target: 'question',
      page: diagramBbox.page,
      box_2d: diagramBbox.box_2d,
    });
  }

  const optionBboxKeys = new Set<OptionKey>();
  if (isRecord(raw.option_bboxes)) {
    for (const key of OPTION_KEYS) {
      if (optionImages?.[key]) continue; // Already has direct URL (e.g. from DOCX)
      const optBox = parseBoundingBox(raw.option_bboxes[key]);
      if (optBox) {
        optionBboxKeys.add(key);
        pendingCrops.push({
          questionNumber: number,
          target: key,
          page: optBox.page,
          box_2d: optBox.box_2d,
        });
      }
    }
  }

  const options = normalizeOptions(raw.options, optionImages, optionBboxKeys);
  let type: QuestionType = isQuestionType(raw.type)
    ? raw.type
    : options
      ? 'single_choice'
      : 'short_answer';

  // A choice question without usable options can only be answered as text.
  if (type !== 'short_answer' && !options) type = 'short_answer';

  const fileSingle = asLatexString(raw.file_answer_single);
  const fileMultiple = asStringArray(raw.file_answer_multiple);
  const aiSingle = asLatexString(raw.ai_answer_single);
  const aiMultiple = asStringArray(raw.ai_answer_multiple);
  const explanation = asLatexString(raw.ai_explanation) ?? '';

  const baseFields = {
    number,
    question_text: questionText,
    ...(imageUrl ? { image_url: imageUrl } : {}),
  };

  if (type === 'short_answer' || !options) {
    let finalQuestionText = questionText;
    let subQuestions = normalizeSubQuestions(raw.sub_questions);
    if (!subQuestions) {
      const autoSplit = autoSplitInlineSubQuestions(questionText);
      if (autoSplit) {
        finalQuestionText = autoSplit.stem;
        subQuestions = autoSplit.subQuestions;
      }
    }

    return {
      ...baseFields,
      question_text: finalQuestionText,
      type: 'short_answer',
      options: null,
      ...(subQuestions ? { sub_questions: subQuestions } : {}),
      file_answer:
        fileSingle ?? (fileMultiple.length > 0 ? fileMultiple.join(', ') : null),
      ai_answer: aiSingle ?? (aiMultiple.length > 0 ? aiMultiple.join(', ') : ''),
      ai_explanation: explanation,
    };
  }

  const allowed = new Set(Object.keys(options));

  if (type === 'single_choice') {
    const aiLetters = extractLetters(aiSingle ? [aiSingle] : aiMultiple, allowed);
    const fileLetters = extractLetters(
      fileSingle ? [fileSingle] : fileMultiple,
      allowed
    );
    return {
      ...baseFields,
      type,
      options,
      ...(optionImages ? { option_images: optionImages } : {}),
      file_answer: fileLetters[0] ?? null,
      ai_answer: aiLetters[0] ?? '',
      ai_explanation: explanation,
    };
  }

  // multiple_choice
  const aiLetters = extractLetters(
    [...aiMultiple, ...(aiSingle ? [aiSingle] : [])],
    allowed
  );
  const fileLetters = extractLetters(
    [...fileMultiple, ...(fileSingle ? [fileSingle] : [])],
    allowed
  );
  return {
    ...baseFields,
    type,
    options,
    ...(optionImages ? { option_images: optionImages } : {}),
    file_answer: fileLetters.length > 0 ? fileLetters : null,
    ai_answer: aiLetters,
    ai_explanation: explanation,
  };
}

export interface SolvedQuestionUpdate {
  number: number;
  ai_answer: string | string[];
  ai_explanation: string;
  sub_questions?: SubQuestion[] | null;
}

/**
 * Normalizes Stage 2 solver output against the original question metadata
 * (type, allowed option keys, and optional sub_questions).
 */
export function normalizeSolvedBatch(
  raw: unknown,
  batchQuestions: Question[]
): Map<number, SolvedQuestionUpdate> {
  const result = new Map<number, SolvedQuestionUpdate>();
  if (!isRecord(raw) || !Array.isArray(raw.solutions)) return result;

  const byNumber = new Map(batchQuestions.map((q) => [q.number, q]));

  for (const item of raw.solutions) {
    if (!isRecord(item)) continue;
    const num = typeof item.number === 'number' ? Math.round(item.number) : NaN;
    const question = byNumber.get(num);
    if (!question) continue;

    const aiSingle = asLatexString(item.ai_answer_single);
    const aiMultiple = asStringArray(item.ai_answer_multiple);
    const explanation =
      asLatexString(item.ai_explanation) ?? 'Pembahasan tidak tersedia.';

    if (
      question.type === 'short_answer' &&
      Array.isArray(question.sub_questions) &&
      question.sub_questions.length > 0
    ) {
      const subMap = new Map<
        string,
        { ai_answer: string; ai_explanation: string }
      >();
      if (Array.isArray(item.sub_solutions)) {
        for (const subItem of item.sub_solutions) {
          if (!isRecord(subItem)) continue;
          const lbl = asTrimmedString(subItem.label)
            ?.replace(/[.)\s:]+$/g, '')
            .trim()
            .toLowerCase();
          if (!lbl) continue;
          subMap.set(lbl, {
            ai_answer: asLatexString(subItem.ai_answer) ?? '',
            ai_explanation:
              asLatexString(subItem.ai_explanation) ??
              'Pembahasan tidak tersedia.',
          });
        }
      }

      const updatedSubs: SubQuestion[] = question.sub_questions.map((sub) => {
        const solvedSub = subMap.get(sub.label.toLowerCase());
        if (!solvedSub) return sub;
        return {
          ...sub,
          ai_answer: solvedSub.ai_answer,
          ai_explanation: solvedSub.ai_explanation,
        };
      });

      result.set(num, {
        number: num,
        ai_answer:
          aiSingle ??
          updatedSubs
            .map((s) => `${s.label}) ${s.ai_answer}`)
            .filter((s) => s.length > 3)
            .join('; '),
        ai_explanation: explanation,
        sub_questions: updatedSubs,
      });
      continue;
    }

    if (question.type === 'short_answer' || !question.options) {
      result.set(num, {
        number: num,
        ai_answer: aiSingle ?? (aiMultiple.length > 0 ? aiMultiple.join(', ') : ''),
        ai_explanation: explanation,
      });
      continue;
    }

    const allowed = new Set(Object.keys(question.options));
    if (question.type === 'single_choice') {
      const letters = extractLetters(aiSingle ? [aiSingle] : aiMultiple, allowed);
      result.set(num, {
        number: num,
        ai_answer: letters[0] ?? '',
        ai_explanation: explanation,
      });
    } else {
      const letters = extractLetters(
        [...aiMultiple, ...(aiSingle ? [aiSingle] : [])],
        allowed
      );
      result.set(num, {
        number: num,
        ai_answer: letters,
        ai_explanation: explanation,
      });
    }
  }

  return result;
}

const MAX_TITLE_LENGTH = 120;

export function normalizeTryoutPayload(raw: unknown): TryoutPayload {
  const record = isRecord(raw) ? raw : {};
  const rawQuestions = Array.isArray(record.questions) ? record.questions : [];

  const questions: Question[] = [];
  const pendingCrops: PendingImageCrop[] = [];

  for (const rawQuestion of rawQuestions) {
    const normalized = normalizeQuestion(rawQuestion, questions.length, pendingCrops);
    if (normalized) questions.push(normalized);
  }

  const title =
    asTrimmedString(record.suggested_title)?.slice(0, MAX_TITLE_LENGTH) ??
    `Tryout ${new Date().toLocaleDateString('id-ID')}`;

  return { suggested_title: title, questions, pendingCrops };
}
