'use client';

import React from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import type { Question, UserAnswer } from '@/types/examify';
import { LatexText } from '@/components/LatexText';

export function formatAnswerDisplay(
  answer: UserAnswer | null | undefined
): string | null {
  if (!answer) return null;
  if (Array.isArray(answer)) {
    const cleaned = answer.map((v) => v.trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned.join(', ') : null;
  }
  if (typeof answer === 'object') {
    const entries = Object.entries(answer)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v.length > 0);
    return entries.length > 0
      ? entries.map(([k, v]) => `${k}) ${v}`).join(' · ')
      : null;
  }
  const trimmed = answer.trim();
  return trimmed.length > 0 ? trimmed : null;
}

interface AnswerComparisonBoxProps {
  question: Question;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function AnswerComparisonBox({
  question,
  isLoading = false,
  error = null,
  onRetry,
}: AnswerComparisonBoxProps) {
  const hasSubQuestions =
    Array.isArray(question.sub_questions) && question.sub_questions.length > 0;

  if (hasSubQuestions && question.sub_questions) {
    return (
      <div className="mt-5 rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-sunken)] p-4 sm:p-5 text-[13.5px] space-y-3 jk-fade-in">
        {isLoading ? (
          <div className="flex items-center gap-2 text-[13px] text-[var(--jk-brand-ink)] py-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>
              AI sedang mengerjakan &amp; menyusun pembahasan setiap subsoal...
            </span>
          </div>
        ) : error ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--jk-red)] py-1">
            <div className="flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="jk-btn jk-btn-outline jk-btn-sm !h-8"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Coba Lagi</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {question.sub_questions.map((sub) => {
              const fileAns = formatAnswerDisplay(sub.file_answer);
              const aiAns = formatAnswerDisplay(sub.ai_answer);

              return (
                <div
                  key={sub.label}
                  className="rounded-xl border border-[var(--jk-line)] bg-[var(--jk-surface)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="jk-chip jk-chip-brand jk-mono uppercase shrink-0">
                      Bagian {sub.label}
                    </span>
                    <div className="text-[13px] text-[var(--jk-muted)] leading-relaxed">
                      <LatexText text={sub.prompt} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px]">
                    {fileAns && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[var(--jk-muted)]">
                          Kunci file:
                        </span>
                        <span className="font-semibold text-[var(--jk-ink)] bg-[var(--jk-sunken)] px-2 py-0.5 rounded-lg border border-[var(--jk-line)]">
                          <LatexText text={fileAns} />
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-[var(--jk-green)]">
                        Jawaban AI:
                      </span>
                      <span className="font-semibold text-[var(--jk-green)] bg-[var(--jk-green-soft)] px-2 py-0.5 rounded-lg">
                        {aiAns ? <LatexText text={aiAns} /> : '-'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-[var(--jk-line)] text-[13px]">
                    <span className="text-[12px] font-semibold text-[var(--jk-muted)] block mb-1">
                      Pembahasan ({sub.label})
                    </span>
                    <div className="text-[var(--jk-ink-2)] leading-relaxed whitespace-pre-line">
                      <LatexText
                        text={
                          sub.ai_explanation || 'Pembahasan tidak tersedia.'
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const fileAnswerFormatted = formatAnswerDisplay(question.file_answer);
  const aiAnswerFormatted = formatAnswerDisplay(question.ai_answer);

  return (
    <div className="mt-5 rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-sunken)] p-4 sm:p-5 text-[13.5px] space-y-3 jk-fade-in">
      {isLoading ? (
        <div className="flex items-center gap-2 text-[13px] text-[var(--jk-brand-ink)] py-2">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>AI sedang mengerjakan &amp; menyusun pembahasan soal ini...</span>
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--jk-red)] py-1">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="jk-btn jk-btn-outline jk-btn-sm !h-8"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pb-3 border-b border-[var(--jk-line)]">
            <div className="flex items-center gap-2">
              <span className="text-[12.5px] text-[var(--jk-muted)]">
                Kunci file:
              </span>
              {fileAnswerFormatted ? (
                <span className="font-semibold text-[var(--jk-ink)] bg-[var(--jk-surface)] px-2.5 py-0.5 rounded-lg border border-[var(--jk-line)]">
                  <LatexText text={fileAnswerFormatted} />
                </span>
              ) : (
                <span className="text-[12.5px] text-[var(--jk-faint)] italic">
                  Tidak tersedia
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[12.5px] font-medium text-[var(--jk-green)]">
                Jawaban AI:
              </span>
              <span className="font-semibold text-[var(--jk-green)] bg-[var(--jk-green-soft)] px-2.5 py-0.5 rounded-lg">
                {aiAnswerFormatted ? (
                  <LatexText text={aiAnswerFormatted} />
                ) : (
                  '-'
                )}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[12px] font-semibold text-[var(--jk-muted)] block">
              Pembahasan
            </span>
            <div className="text-[13.5px] text-[var(--jk-ink-2)] leading-[1.7] whitespace-pre-line">
              <LatexText
                text={question.ai_explanation || 'Pembahasan tidak tersedia.'}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
