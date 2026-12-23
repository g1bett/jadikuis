'use client';

import React from 'react';

export function ScoreBar({
  value,
  className = '',
}: {
  value: number | null;
  className?: string;
}) {
  const tone =
    value === null
      ? ''
      : value >= 70
        ? 'bg-[var(--jk-green)]'
        : value >= 50
          ? 'bg-[var(--jk-marker-edge)]'
          : 'bg-[var(--jk-red)]';

  return (
    <div
      className={`h-[3px] w-full rounded-full bg-[var(--jk-paper-2)] overflow-hidden ${className}`}
    >
      {value !== null && (
        <div
          className={`h-full rounded-full transition-all duration-300 ${tone}`}
          style={{ width: `${Math.max(4, Math.min(100, value))}%` }}
        />
      )}
    </div>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  size = 'md',
  ariaLabel,
}: {
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex p-[3px] rounded-[11px] bg-[var(--jk-paper-2)] border border-[var(--jk-line)]"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`${
              size === 'sm'
                ? 'h-7 px-2.5 text-[12px]'
                : 'h-8 px-3 text-[13px]'
            } rounded-[8px] font-semibold transition cursor-pointer ${
              active
                ? 'bg-[var(--jk-surface)] text-[var(--jk-ink)] shadow-[0_1px_2px_rgba(27,30,38,0.1)]'
                : 'text-[var(--jk-muted)] hover:text-[var(--jk-ink)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
