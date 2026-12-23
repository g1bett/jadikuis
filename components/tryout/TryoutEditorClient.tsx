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

function getChoiceLetters(
  value: string | string[] | null | undefined
): string[] {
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
          file_answer: typeof q.file_answer === 'string' ? q.file_answer : null,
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
    <div className="min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink)] flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[var(--jk-surface)]/95 backdrop-blur border-b border-[var(--jk-line)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/dashboard/my-tryout"
            className="jk-icon-btn shrink-0"
            title="Kembali ke My Kuis"
            aria-label="Kembali ke My Kuis"
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-[14.5px] font-semibold text-[var(--jk-ink)] truncate">
              Edit Soal &amp; Kunci Jawaban
            </h1>
            <p className="text-[12px] text-[var(--jk-muted)]">
              {questions.length} soal · Kode {tryout.share_code}
              {hasChanges ? ' · Belum disimpan' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href={`/tryout/${tryout.id}/practice`}
            className="hidden sm:inline-flex jk-btn jk-btn-outline jk-btn-sm"
          >
            Pratinjau
          </Link>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="jk-btn jk-btn-primary jk-btn-sm"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-7 space-y-5 flex-1">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-[var(--jk-red-soft)] border border-[var(--jk-red)]/25 text-[var(--jk-red)] text-[13px] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-[var(--jk-green-soft)] border border-[var(--jk-green)]/25 text-[var(--jk-green)] text-[13px] flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Tryout Title Card */}
        <div className="jk-card p-5 space-y-2">
          <label htmlFor="editor-tryout-title" className="jk-label">
            Judul paket tryout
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
            className="jk-input font-semibold"
          />
          <p className="text-[12px] text-[var(--jk-muted)]">
            Gunakan sintaks LaTeX <code className="jk-mono">$...$</code> atau{' '}
            <code className="jk-mono">$$...$$</code> untuk rumus matematika.
            Jika <strong>Kunci Resmi</strong> diisi, sistem koreksi akan
            memprioritaskannya dibanding Jawaban AI.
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
                className="jk-card p-5 sm:p-6 space-y-4"
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[var(--jk-line)]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="jk-mono text-[12px] font-bold px-2.5 py-1 rounded-lg bg-[var(--jk-brand-soft)] text-[var(--jk-brand-ink)]">
                      #{idx + 1}
                    </span>
                    <select
                      value={q.type}
                      onChange={(e) =>
                        handleChangeType(idx, e.target.value as QuestionType)
                      }
                      aria-label={`Tipe soal ${idx + 1}`}
                      className="jk-input !h-8 !w-auto !text-[12.5px] !py-0"
                    >
                      <option value="single_choice">
                        Pilihan Ganda (1 Jawaban)
                      </option>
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
                        setPreviewMap((prev) => ({
                          ...prev,
                          [idx]: !prev[idx],
                        }))
                      }
                      className="jk-btn jk-btn-outline jk-btn-sm !h-8"
                    >
                      {isPreview ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Tutup Preview</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[var(--jk-brand)]" />
                          <span>Preview LaTeX</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveQuestion(idx, -1)}
                      className="jk-icon-btn !w-8 !h-8"
                      title="Pindah ke atas"
                      aria-label="Pindah soal ke atas"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === questions.length - 1}
                      onClick={() => handleMoveQuestion(idx, 1)}
                      className="jk-icon-btn !w-8 !h-8"
                      title="Pindah ke bawah"
                      aria-label="Pindah soal ke bawah"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(idx)}
                      className="jk-icon-btn !w-8 !h-8 hover:!text-[var(--jk-red)] hover:!bg-[var(--jk-red-soft)]"
                      title="Hapus soal"
                      aria-label="Hapus soal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Question Text */}
                <div className="space-y-2">
                  <label className="jk-label">Teks pertanyaan</label>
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
                    className="jk-input"
                  />
                  {isPreview && q.question_text.trim() && (
                    <div className="p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] text-[14px] text-[var(--jk-ink)] whitespace-pre-line">
                      <LatexText text={q.question_text} />
                    </div>
                  )}
                </div>

                {q.image_url && (
                  <div className="flex items-start gap-3 p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={q.image_url}
                      alt={`Gambar Soal ${idx + 1}`}
                      className="max-h-28 rounded-lg border border-[var(--jk-line)] bg-white p-1 object-contain"
                    />
                    <div className="text-[12.5px] text-[var(--jk-muted)] space-y-1">
                      <p className="font-semibold text-[var(--jk-ink)]">
                        Gambar terlampir
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(idx, (item) => ({
                            ...item,
                            image_url: null,
                          }))
                        }
                        className="text-[var(--jk-red)] hover:underline cursor-pointer"
                      >
                        Hapus lampiran gambar dari soal ini
                      </button>
                    </div>
                  </div>
                )}

                {/* Options for single/multiple choice */}
                {q.type !== 'short_answer' && (
                  <div className="space-y-3">
                    <div className="jk-label !mb-0">
                      Pilihan jawaban (A–D wajib, E opsional)
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {OPTION_KEYS.map((key) => {
                        const val = q.options?.[key] ?? '';
                        return (
                          <div key={key} className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="jk-bubble !w-8 !h-8 !text-[11.5px]">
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
                                className="jk-input !h-9 flex-1"
                              />
                            </div>
                            {isPreview && val.trim() && (
                              <div className="ml-10 text-[13px] text-[var(--jk-muted)]">
                                <LatexText text={val} />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Choice Answer Key Pickers */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] space-y-2">
                        <div className="text-[12px] font-semibold text-[var(--jk-ink-2)]">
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
                                  handleToggleChoiceKey(
                                    idx,
                                    'file_answer',
                                    letter
                                  )
                                }
                                className="jk-bubble !w-8 !h-8 cursor-pointer"
                                data-state={active ? 'filled' : undefined}
                              >
                                {letter}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-[var(--jk-green-soft)]/50 border border-[var(--jk-green)]/25 space-y-2">
                        <div className="text-[12px] font-semibold text-[var(--jk-green)]">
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
                                  handleToggleChoiceKey(
                                    idx,
                                    'ai_answer',
                                    letter
                                  )
                                }
                                className="jk-bubble !w-8 !h-8 cursor-pointer"
                                data-state={active ? 'correct' : undefined}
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
                  (Array.isArray(q.sub_questions) &&
                  q.sub_questions.length > 0 ? (
                    <div className="space-y-3">
                      <div className="jk-label !mb-0">
                        Subsoal &amp; Kunci Jawaban
                      </div>
                      {q.sub_questions.map((sub, subIdx) => (
                        <div
                          key={sub.label}
                          className="p-4 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] space-y-2.5"
                        >
                          <div className="jk-chip jk-chip-brand jk-mono uppercase">
                            Bagian {sub.label}
                          </div>
                          <input
                            type="text"
                            value={sub.prompt}
                            onChange={(e) =>
                              updateQuestion(idx, (item) => ({
                                ...item,
                                sub_questions: item.sub_questions?.map(
                                  (s, si) =>
                                    si === subIdx
                                      ? { ...s, prompt: e.target.value }
                                      : s
                                ),
                              }))
                            }
                            placeholder="Pertanyaan subsoal..."
                            className="jk-input !h-9 !text-[13px]"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={sub.file_answer ?? ''}
                              onChange={(e) =>
                                updateQuestion(idx, (item) => ({
                                  ...item,
                                  sub_questions: item.sub_questions?.map(
                                    (s, si) =>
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
                              className="jk-input !h-9 !text-[13px]"
                            />
                            <input
                              type="text"
                              value={sub.ai_answer}
                              onChange={(e) =>
                                updateQuestion(idx, (item) => ({
                                  ...item,
                                  sub_questions: item.sub_questions?.map(
                                    (s, si) =>
                                      si === subIdx
                                        ? { ...s, ai_answer: e.target.value }
                                        : s
                                  ),
                                }))
                              }
                              placeholder="Jawaban AI..."
                              className="jk-input !h-9 !text-[13px]"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={sub.ai_explanation}
                            onChange={(e) =>
                              updateQuestion(idx, (item) => ({
                                ...item,
                                sub_questions: item.sub_questions?.map(
                                  (s, si) =>
                                    si === subIdx
                                      ? {
                                          ...s,
                                          ai_explanation: e.target.value,
                                        }
                                      : s
                                ),
                              }))
                            }
                            placeholder="Pembahasan subsoal..."
                            className="jk-input !text-[13px]"
                          />
                          {isPreview &&
                            (sub.prompt.trim() ||
                              sub.ai_answer.trim() ||
                              sub.ai_explanation.trim()) && (
                              <div className="p-3 rounded-lg bg-[var(--jk-surface)] border border-[var(--jk-line)] text-[12.5px] text-[var(--jk-ink-2)] space-y-1.5">
                                {sub.prompt.trim() && (
                                  <div className="whitespace-pre-line">
                                    <LatexText text={sub.prompt} />
                                  </div>
                                )}
                                {sub.ai_answer.trim() && (
                                  <div className="text-[var(--jk-green)] font-semibold">
                                    Jawaban AI:{' '}
                                    <LatexText text={sub.ai_answer} />
                                  </div>
                                )}
                                {sub.ai_explanation.trim() && (
                                  <div className="text-[var(--jk-muted)] whitespace-pre-line pt-1.5 border-t border-[var(--jk-line)]">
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
                        <label className="jk-label">
                          Kunci Resmi (Opsional)
                        </label>
                        <input
                          type="text"
                          value={
                            typeof q.file_answer === 'string'
                              ? q.file_answer
                              : ''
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
                          className="jk-input !h-10"
                        />
                      </div>
                      <div>
                        <label className="jk-label !text-[var(--jk-green)]">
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
                          className="jk-input !h-10"
                        />
                        {isPreview &&
                          typeof q.ai_answer === 'string' &&
                          q.ai_answer.trim() && (
                            <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--jk-green-soft)] text-[12.5px] text-[var(--jk-green)]">
                              <LatexText text={q.ai_answer} />
                            </div>
                          )}
                      </div>
                    </div>
                  ))}

                {/* Explanation */}
                <div className="space-y-2">
                  <label className="jk-label">Pembahasan</label>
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
                    className="jk-input !text-[13px]"
                  />
                  {isPreview && q.ai_explanation.trim() && (
                    <div className="p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] text-[13px] text-[var(--jk-ink-2)] whitespace-pre-line">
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
            className="jk-btn jk-btn-outline"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Soal Baru</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="jk-btn jk-btn-primary"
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
