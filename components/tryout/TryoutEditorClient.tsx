'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  OptionKey,
  Question,
  QuestionOptions,
  QuestionType,
  Tryout,
} from '@/types/examify';
import { LatexText } from '@/components/LatexText';

interface TryoutEditorClientProps {
  tryout: Tryout;
}

const OPTION_KEYS: readonly OptionKey[] = ['A', 'B', 'C', 'D', 'E'];

function createBlankQuestion(number: number): Question {
  return {
    number,
    type: 'single_choice',
    question_text: '',
    options: { A: '', B: '', C: '', D: '' },
    file_answer: null,
    ai_answer: '',
    ai_explanation: '',
  };
}

function renumberQuestions(list: Question[]): Question[] {
  return list.map((q, idx) => ({ ...q, number: idx + 1 }));
}

function getChoiceLetters(value: string | string[] | null | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((v) => v.trim().toUpperCase()).filter(Boolean);
  }
  return value
    .split(',')
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
}

export function TryoutEditorClient({ tryout }: TryoutEditorClientProps) {
  const router = useRouter();

  const [title, setTitle] = useState(tryout.title);
  const [questions, setQuestions] = useState<Question[]>(() =>
    Array.isArray(tryout.questions) && tryout.questions.length > 0
      ? renumberQuestions(tryout.questions)
      : [createBlankQuestion(1)]
  );
  const [previewMap, setPreviewMap] = useState<Record<number, boolean>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const markDirty = () => {
    setHasChanges(true);
    if (successMsg) setSuccessMsg(null);
    if (errorMsg) setErrorMsg(null);
  };

  const updateQuestion = (index: number, updater: (q: Question) => Question) => {
    markDirty();
    setQuestions((prev) =>
      prev.map((item, idx) => (idx === index ? updater(item) : item))
    );
  };

  const handleChangeType = (index: number, nextType: QuestionType) => {
    updateQuestion(index, (q) => {
      if (q.type === nextType) return q;
      if (nextType === 'short_answer') {
        return {
          ...q,
          type: 'short_answer',
          options: null,
          file_answer:
            typeof q.file_answer === 'string' ? q.file_answer : null,
          ai_answer: typeof q.ai_answer === 'string' ? q.ai_answer : '',
        };
      }
      const baseOptions: QuestionOptions = q.options ?? {
        A: '',
        B: '',
        C: '',
        D: '',
      };
      if (nextType === 'single_choice') {
        const fileLetters = getChoiceLetters(q.file_answer);
        const aiLetters = getChoiceLetters(q.ai_answer);
        return {
          ...q,
          type: 'single_choice',
          options: baseOptions,
          sub_questions: null,
          file_answer: fileLetters[0] ?? null,
          ai_answer: aiLetters[0] ?? '',
        };
      }
      return {
        ...q,
        type: 'multiple_choice',
        options: baseOptions,
        sub_questions: null,
        file_answer: getChoiceLetters(q.file_answer).length
          ? getChoiceLetters(q.file_answer)
          : null,
        ai_answer: getChoiceLetters(q.ai_answer),
      };
    });
  };

  const handleOptionChange = (index: number, key: OptionKey, value: string) => {
    updateQuestion(index, (q) => {
      const current: QuestionOptions = q.options ?? {
        A: '',
        B: '',
        C: '',
        D: '',
      };
      const updated: QuestionOptions = { ...current, [key]: value };
      if (key === 'E' && value.trim().length === 0) {
        delete updated.E;
      }
      return { ...q, options: updated };
    });
  };

  const handleToggleChoiceKey = (
    index: number,
    field: 'file_answer' | 'ai_answer',
    letter: OptionKey
  ) => {
    updateQuestion(index, (q) => {
      if (q.type === 'single_choice') {
        const current = typeof q[field] === 'string' ? q[field] : '';
        if (current === letter) {
          return { ...q, [field]: field === 'file_answer' ? null : '' };
        }
        return { ...q, [field]: letter };
      }

      const currentArr = getChoiceLetters(q[field]);
      const nextArr = currentArr.includes(letter)
        ? currentArr.filter((l) => l !== letter)
        : [...currentArr, letter].sort();

      return {
        ...q,
        [field]:
          nextArr.length > 0 ? nextArr : field === 'file_answer' ? null : [],
      };
    });
  };

  const handleMoveQuestion = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= questions.length) return;
    markDirty();
    setQuestions((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temp;
      return renumberQuestions(next);
    });
  };

  const handleDeleteQuestion = (index: number) => {
    if (questions.length <= 1) {
      setErrorMsg('Paket tryout harus memiliki minimal 1 soal.');
      return;
    }
    markDirty();
    setQuestions((prev) =>
      renumberQuestions(prev.filter((_, idx) => idx !== index))
    );
  };

  const handleAddQuestion = () => {
    markDirty();
    setQuestions((prev) => [...prev, createBlankQuestion(prev.length + 1)]);
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg('Judul tryout tidak boleh kosong.');
      return;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        setErrorMsg(`Teks soal nomor ${i + 1} belum diisi.`);
        return;
      }
      if (q.type !== 'short_answer') {
        if (
          !q.options?.A?.trim() ||
          !q.options?.B?.trim() ||
          !q.options?.C?.trim() ||
          !q.options?.D?.trim()
        ) {
          setErrorMsg(
            `Soal nomor ${i + 1} (pilihan ganda) wajib mengisi opsi A, B, C, dan D.`
          );
          return;
        }
      }
    }

    setIsSaving(true);
    try {
      const res = await fetch(`/api/tryout/${tryout.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: trimmedTitle,
          questions: renumberQuestions(questions),
        }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.tryout) {
        setErrorMsg(data?.error || 'Gagal menyimpan perubahan soal.');
        return;
      }

      if (Array.isArray(data.tryout.questions)) {
        setQuestions(renumberQuestions(data.tryout.questions as Question[]));
      }
      setHasChanges(false);
      setSuccessMsg('Perubahan soal & kunci jawaban berhasil disimpan!');
      router.refresh();
    } catch {
      setErrorMsg('Terjadi kesalahan jaringan saat menyimpan perubahan.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex flex-col">
      {/* Sticky Header */}
      <header className="bg-white border-b border-slate-200/70 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/dashboard/my-tryout"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition shrink-0"
            title="Kembali ke My Tryout"
            aria-label="Kembali ke My Tryout"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate">
              Edit Soal &amp; Kunci Jawaban
            </h1>
            <p className="text-[11px] text-slate-400">
              {questions.length} Soal • Kode Share {tryout.share_code}
              {hasChanges ? ' • Belum disimpan' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={`/tryout/${tryout.id}/practice`}
            className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
          >
            Pratinjau Latihan
          </Link>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5 flex-1">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200/80 text-red-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-xs flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Tryout Title Card */}
        <div className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5">
          <label
            htmlFor="editor-tryout-title"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Judul Paket Tryout
          </label>
          <input
            id="editor-tryout-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => {
              markDirty();
              setTitle(e.target.value);
            }}
            className="w-full px-3.5 py-2 text-sm font-medium rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100"
          />
          <p className="text-[11px] text-slate-400 mt-1.5">
            Gunakan sintaks LaTeX <code>$...$</code> (inline) atau{' '}
            <code>$$...$$</code> (blok) untuk rumus matematika/sains. Jika{' '}
            <strong>Kunci Resmi</strong> diisi, sistem koreksi akan memprioritaskannya dibanding Jawaban AI.
          </p>
        </div>

        {/* Question Cards */}
        <div className="space-y-4">
          {questions.map((q, idx) => {
            const isPreview = Boolean(previewMap[idx]);
            const fileLetters = getChoiceLetters(q.file_answer);
            const aiLetters = getChoiceLetters(q.ai_answer);

            return (
              <section
                key={`q-editor-${idx}`}
                className="bg-white rounded-2xl border border-slate-200/70 shadow-sm p-5 space-y-4"
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold bg-blue-50 text-[#1D63FF] px-2.5 py-1 rounded-lg">
                      Soal #{idx + 1}
                    </span>
                    <select
                      value={q.type}
                      onChange={(e) =>
                        handleChangeType(idx, e.target.value as QuestionType)
                      }
                      aria-label={`Tipe soal ${idx + 1}`}
                      className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 focus:outline-none focus:border-[#1D63FF]"
                    >
                      <option value="single_choice">Pilihan Ganda (1 Jawaban)</option>
                      <option value="multiple_choice">
                        Pilihan Ganda Kompleks (&gt;1 Jawaban)
                      </option>
                      <option value="short_answer">Isian Singkat</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewMap((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                    >
                      {isPreview ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Tutup Preview</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[#1D63FF]" />
                          <span>Preview LaTeX</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveQuestion(idx, -1)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      title="Pindah ke atas"
                      aria-label="Pindah soal ke atas"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === questions.length - 1}
                      onClick={() => handleMoveQuestion(idx, 1)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      title="Pindah ke bawah"
                      aria-label="Pindah soal ke bawah"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(idx)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                      title="Hapus soal"
                      aria-label="Hapus soal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Question Text */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Teks Pertanyaan
                  </label>
                  <textarea
                    rows={3}
                    value={q.question_text}
                    onChange={(e) =>
                      updateQuestion(idx, (item) => ({
                        ...item,
                        question_text: e.target.value,
                      }))
                    }
                    placeholder="Tulis teks soal di sini..."
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF] focus:ring-2 focus:ring-blue-100 resize-y"
                  />
                  {isPreview && q.question_text.trim() && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-sm text-slate-800 whitespace-pre-line">
                      <LatexText text={q.question_text} />
                    </div>
                  )}
                </div>

                {q.image_url && (
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={q.image_url}
                      alt={`Gambar Soal ${idx + 1}`}
                      className="max-h-28 rounded-lg border border-slate-200 bg-white p-1 object-contain"
                    />
                    <div className="text-xs text-slate-500 space-y-1">
                      <p className="font-medium text-slate-700">Gambar terlampir</p>
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(idx, (item) => ({
                            ...item,
                            image_url: null,
                          }))
                        }
                        className="text-red-600 hover:underline cursor-pointer"
                      >
                        Hapus lampiran gambar dari soal ini
                      </button>
                    </div>
                  </div>
                )}

                {/* Options for single/multiple choice */}
                {q.type !== 'short_answer' && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-700">
                      Pilihan Jawaban (A–D wajib, E opsional)
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {OPTION_KEYS.map((key) => {
                        const val = q.options?.[key] ?? '';
                        return (
                          <div key={key} className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0">
                                {key}
                              </span>
                              <input
                                type="text"
                                value={val}
                                onChange={(e) =>
                                  handleOptionChange(idx, key, e.target.value)
                                }
                                placeholder={
                                  key === 'E'
                                    ? 'Opsi E (opsional)'
                                    : `Isi pilihan ${key}...`
                                }
                                className="flex-1 px-3 py-1.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF]"
                              />
                            </div>
                            {isPreview && val.trim() && (
                              <div className="ml-9 text-xs text-slate-600">
                                <LatexText text={val} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Choice Answer Key Pickers */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-2">
                        <div className="text-xs font-semibold text-slate-700">
                          Kunci Resmi (Prioritas Koreksi)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {OPTION_KEYS.filter(
                            (k) => k !== 'E' || Boolean(q.options?.E?.trim())
                          ).map((letter) => {
                            const active = fileLetters.includes(letter);
                            return (
                              <button
                                key={letter}
                                type="button"
                                onClick={() =>
                                  handleToggleChoiceKey(idx, 'file_answer', letter)
                                }
                                className={`w-8 h-8 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                  active
                                    ? 'bg-[#1D63FF] text-white border-[#1D63FF]'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {letter}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200/70 space-y-2">
                        <div className="text-xs font-semibold text-emerald-800">
                          Jawaban AI
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {OPTION_KEYS.filter(
                            (k) => k !== 'E' || Boolean(q.options?.E?.trim())
                          ).map((letter) => {
                            const active = aiLetters.includes(letter);
                            return (
                              <button
                                key={letter}
                                type="button"
                                onClick={() =>
                                  handleToggleChoiceKey(idx, 'ai_answer', letter)
                                }
                                className={`w-8 h-8 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                  active
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                                }`}
                              >
                                {letter}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Short Answer Keys (single or sub_questions) */}
                {q.type === 'short_answer' &&
                  (Array.isArray(q.sub_questions) && q.sub_questions.length > 0 ? (
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-slate-700">
                        Subsoal &amp; Kunci Jawaban
                      </div>
                      {q.sub_questions.map((sub, subIdx) => (
                        <div
                          key={sub.label}
                          className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                        >
                          <div className="text-xs font-bold uppercase text-[#1D63FF]">
                            Bagian {sub.label}
                          </div>
                          <input
                            type="text"
                            value={sub.prompt}
                            onChange={(e) =>
                              updateQuestion(idx, (item) => ({
                                ...item,
                                sub_questions: item.sub_questions?.map((s, si) =>
                                  si === subIdx ? { ...s, prompt: e.target.value } : s
                                ),
                              }))
                            }
                            placeholder="Pertanyaan subsoal..."
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={sub.file_answer ?? ''}
                              onChange={(e) =>
                                updateQuestion(idx, (item) => ({
                                  ...item,
                                  sub_questions: item.sub_questions?.map((s, si) =>
                                    si === subIdx
                                      ? {
                                          ...s,
                                          file_answer: e.target.value || null,
                                        }
                                      : s
                                  ),
                                }))
                              }
                              placeholder="Kunci resmi (opsional)..."
                              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                            />
                            <input
                              type="text"
                              value={sub.ai_answer}
                              onChange={(e) =>
                                updateQuestion(idx, (item) => ({
                                  ...item,
                                  sub_questions: item.sub_questions?.map((s, si) =>
                                    si === subIdx
                                      ? { ...s, ai_answer: e.target.value }
                                      : s
                                  ),
                                }))
                              }
                              placeholder="Jawaban AI..."
                              className="w-full px-3 py-1.5 text-xs rounded-lg border border-emerald-200 bg-white"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={sub.ai_explanation}
                            onChange={(e) =>
                              updateQuestion(idx, (item) => ({
                                ...item,
                                sub_questions: item.sub_questions?.map((s, si) =>
                                  si === subIdx
                                    ? { ...s, ai_explanation: e.target.value }
                                    : s
                                ),
                              }))
                            }
                            placeholder="Pembahasan subsoal..."
                            className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                          />
                          {isPreview &&
                            (sub.prompt.trim() ||
                              sub.ai_answer.trim() ||
                              sub.ai_explanation.trim()) && (
                              <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 text-xs text-slate-700 space-y-1.5">
                                {sub.prompt.trim() && (
                                  <div className="whitespace-pre-line">
                                    <LatexText text={sub.prompt} />
                                  </div>
                                )}
                                {sub.ai_answer.trim() && (
                                  <div className="text-emerald-700 font-medium">
                                    Jawaban AI: <LatexText text={sub.ai_answer} />
                                  </div>
                                )}
                                {sub.ai_explanation.trim() && (
                                  <div className="text-slate-600 whitespace-pre-line pt-1 border-t border-slate-100">
                                    <LatexText text={sub.ai_explanation} />
                                  </div>
                                )}
                              </div>
                            )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Kunci Resmi (Opsional, Prioritas Koreksi)
                        </label>
                        <input
                          type="text"
                          value={
                            typeof q.file_answer === 'string' ? q.file_answer : ''
                          }
                          onChange={(e) =>
                            updateQuestion(idx, (item) => ({
                              ...item,
                              file_answer: e.target.value.trim()
                                ? e.target.value
                                : null,
                            }))
                          }
                          placeholder="Kosongkan jika ikut Jawaban AI"
                          className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-emerald-800 mb-1">
                          Jawaban AI
                        </label>
                        <input
                          type="text"
                          value={
                            typeof q.ai_answer === 'string' ? q.ai_answer : ''
                          }
                          onChange={(e) =>
                            updateQuestion(idx, (item) => ({
                              ...item,
                              ai_answer: e.target.value,
                            }))
                          }
                          placeholder="Jawaban singkat yang benar..."
                          className="w-full px-3 py-2 text-sm rounded-xl border border-emerald-200 focus:outline-none focus:border-emerald-500"
                        />
                        {isPreview &&
                          typeof q.ai_answer === 'string' &&
                          q.ai_answer.trim() && (
                            <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200/70 text-xs text-emerald-800">
                              <LatexText text={q.ai_answer} />
                            </div>
                          )}
                      </div>
                    </div>
                  ))}

                {/* Explanation */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Pembahasan
                  </label>
                  <textarea
                    rows={3}
                    value={q.ai_explanation}
                    onChange={(e) =>
                      updateQuestion(idx, (item) => ({
                        ...item,
                        ai_explanation: e.target.value,
                      }))
                    }
                    placeholder="Tulis pembahasan langkah demi langkah..."
                    className="w-full px-3.5 py-2 text-xs leading-relaxed rounded-xl border border-slate-200 focus:outline-none focus:border-[#1D63FF] resize-y"
                  />
                  {isPreview && q.ai_explanation.trim() && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-600 whitespace-pre-line">
                      <LatexText text={q.ai_explanation} />
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {/* Bottom Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 pb-10">
          <button
            type="button"
            onClick={handleAddQuestion}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl border border-dashed border-slate-300 bg-white hover:border-[#1D63FF] hover:text-[#1D63FF] text-slate-600 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Soal Baru</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold bg-[#1D63FF] hover:bg-blue-700 text-white rounded-xl shadow-sm transition disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Semua Perubahan'}</span>
          </button>
        </div>
      </main>
    </div>
  );
}
