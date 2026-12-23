'use client';

import React, { useState } from 'react';
import { BookOpen, Check, Eye, EyeOff } from 'lucide-react';
import 'katex/dist/katex.min.css';
import { LatexText } from '@/components/LatexText';

const SAMPLE_OPTIONS: { key: 'A' | 'B' | 'C' | 'D'; label: string }[] = [
  { key: 'A', label: '$3$' },
  { key: 'B', label: '$5$' },
  { key: 'C', label: '$7$' },
  { key: 'D', label: '$9$' },
];

export function LandingHeroDemo() {
  const [picked, setPicked] = useState<'A' | 'B' | 'C' | 'D'>('B');
  const [showExplain, setShowExplain] = useState(false);

  return (
    <div className="jk-card p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-2 pb-3.5 border-b border-[var(--jk-line)]">
        <span className="jk-mono text-[12px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--jk-sunken)] text-[var(--jk-ink)]">
          Soal 01
        </span>
        <span className="text-[12.5px] text-[var(--jk-muted)]">
          Matematika Dasar
        </span>
      </div>

      <div className="text-[15px] text-[var(--jk-ink)] leading-relaxed">
        <LatexText text="Diketahui $f(x) = 2x^2 - 3x + 1$. Nilai $f'(2)$ adalah ..." />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {SAMPLE_OPTIONS.map(({ key, label }) => {
          const isPicked = picked === key;
          const isRight = showExplain && key === 'B';
          const isWrongPicked = showExplain && isPicked && key !== 'B';

          return (
            <button
              key={key}
              type="button"
              onClick={() => setPicked(key)}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left text-[14px] transition cursor-pointer ${
                isRight
                  ? 'border-[var(--jk-green)] bg-[var(--jk-green-soft)]/70'
                  : isWrongPicked
                    ? 'border-[var(--jk-red)] bg-[var(--jk-red-soft)]/70'
                    : isPicked
                      ? 'border-[var(--jk-brand-border)] bg-[var(--jk-brand-soft)]/65'
                      : 'border-[var(--jk-line)] hover:border-[var(--jk-line-strong)] bg-white'
              }`}
            >
              <span
                className="jk-bubble !w-7 !h-7 !text-[11px]"
                data-state={
                  isRight
                    ? 'correct'
                    : isWrongPicked
                      ? 'wrong'
                      : isPicked
                        ? 'filled'
                        : undefined
                }
              >
                {isRight ? <Check className="w-3.5 h-3.5" /> : key}
              </span>
              <span className="text-[var(--jk-ink)]">
                <LatexText text={label} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="pt-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setShowExplain((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--jk-brand-ink)] hover:text-[var(--jk-brand)] transition cursor-pointer"
        >
          {showExplain ? (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              <span>Tutup pembahasan</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" />
              <span>Lihat pembahasan AI</span>
            </>
          )}
        </button>
        <span className="jk-mono text-[11.5px] text-[var(--jk-faint)]">
          Kode: MTK7QX
        </span>
      </div>

      {showExplain && (
        <div className="p-3.5 rounded-xl bg-[var(--jk-sunken)] border border-[var(--jk-line)] text-[13px] text-[var(--jk-ink-2)] space-y-1.5 jk-fade-in">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--jk-green)]">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Jawaban benar: B</span>
          </div>
          <div className="leading-relaxed whitespace-pre-line">
            <LatexText
              text={
                "Turunkan setiap suku: $f'(x) = 4x - 3$.\n\nSubstitusi $x = 2$:\n$$f'(2) = 4(2) - 3 = 5$$\nJadi jawabannya B."
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
