import React from 'react';

interface LogoProps {
  className?: string;
  showText?: boolean;
  iconSize?: number;
  orientation?: 'horizontal' | 'stacked';
  textClassName?: string;
}

export function Logo({
  className = '',
  showText = true,
  iconSize = 36,
  orientation = 'horizontal',
  textClassName = 'text-2xl',
}: LogoProps) {
  const isStacked = orientation === 'stacked';

  return (
    <div
      className={`inline-flex items-center select-none ${
        isStacked ? 'flex-col gap-3' : 'gap-2.5'
      } ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={iconSize}
        height={iconSize}
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="512" height="512" rx="118" fill="#2558D9" />
        <path
          d="M 124 290 A 132 132 0 0 0 388 290 L 388 188 L 330 246 L 330 290 A 74 74 0 0 1 182 290 Z"
          fill="#FFFFFF"
        />
        <path
          d="M 198 201 L 252 255 L 386 121"
          stroke="#12B86B"
          strokeWidth="58"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showText && (
        <span
          className={`text-[var(--jk-ink)] leading-none ${textClassName}`}
        >
          <span className="font-medium tracking-[-0.02em]">Jadi</span>
          <span className="font-extrabold tracking-[-0.03em]">Kuis</span>
        </span>
      )}
    </div>
  );
}
