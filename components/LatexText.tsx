import React from 'react';
import katex from 'katex';
import 'katex/contrib/mhchem';
import {
  KATEX_MACROS,
  normalizeLatexText,
  parseLatexSegments,
  repairKatexExpressionOnError,
  sanitizeKatexExpression,
} from '@/lib/latex';

interface LatexTextProps {
  text: string;
  className?: string;
}

type CellAlign = 'left' | 'center' | 'right';

interface ParsedTable {
  headers: string[];
  alignments: CellAlign[];
  rows: string[][];
}

type ContentBlock =
  | { type: 'text'; content: string }
  | { type: 'table'; table: ParsedTable };

const MAX_KATEX_CACHE_ENTRIES = 1000;
const katexHtmlCache = new Map<string, string>();

function setCachedHtml(key: string, html: string) {
  if (katexHtmlCache.size >= MAX_KATEX_CACHE_ENTRIES) {
    const oldestKey = katexHtmlCache.keys().next().value;
    if (oldestKey !== undefined) {
      katexHtmlCache.delete(oldestKey);
    }
  }
  katexHtmlCache.set(key, html);
}

/**
 * Renders a LaTeX math expression to HTML via KaTeX with:
 * 1. Deterministic pre-sanitization (escaping `%`, converting unsupported environments, Unicode math)
 * 2. Automatic structural error recovery (unbalanced `\left`/`\right`, unmatched braces, inline `\tag`)
 * 3. Safe non-throwing fallback so malformed AI math never breaks the UI.
 */
function renderKatexSafe(rawExpression: string, rawDisplayMode: boolean): string {
  const { expression, displayMode } = sanitizeKatexExpression(
    rawExpression,
    rawDisplayMode
  );
  if (!expression) return '';

  const cacheKey = `${displayMode ? 'B' : 'I'}:${expression}`;
  const cached = katexHtmlCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const baseOptions = {
    displayMode,
    strict: false as const,
    trust: false,
    macros: { ...KATEX_MACROS },
  };

  try {
    const rendered = katex.renderToString(expression, {
      ...baseOptions,
      throwOnError: true,
    });
    setCachedHtml(cacheKey, rendered);
    return rendered;
  } catch {
    const repaired = repairKatexExpressionOnError(expression, displayMode);
    if (repaired && repaired !== expression) {
      try {
        const rendered = katex.renderToString(repaired, {
          ...baseOptions,
          throwOnError: true,
        });
        setCachedHtml(cacheKey, rendered);
        return rendered;
      } catch {
        // Fall through to graceful non-throwing render below
      }
    }

    try {
      const rendered = katex.renderToString(repaired || expression, {
        ...baseOptions,
        throwOnError: false,
        errorColor: '#dc2626',
      });
      setCachedHtml(cacheKey, rendered);
      return rendered;
    } catch {
      return expression;
    }
  }
}

/**
 * Splits a Markdown table row into cells while ignoring `|` inside `$ ... $`,
 * `$$ ... $$`, `\( ... \)`, `\[ ... \]` math expressions or escaped `\|`.
 */
function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let mathMode: null | '$' | '$$' | '\\(' | '\\[' = null;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    const next = i + 1 < stripped.length ? stripped[i + 1] : '';
    const prev = i > 0 ? stripped[i - 1] : '';

    if (mathMode === null) {
      if (ch === '$' && prev !== '\\') {
        if (next === '$') {
          mathMode = '$$';
          current += '$$';
          i++;
          continue;
        }
        mathMode = '$';
        current += '$';
        continue;
      }
      if (ch === '\\' && (next === '(' || next === '[') && prev !== '\\') {
        mathMode = next === '(' ? '\\(' : '\\[';
        current += ch + next;
        i++;
        continue;
      }
      if (ch === '|' && prev !== '\\') {
        cells.push(current.trim());
        current = '';
        continue;
      }
    } else if (mathMode === '$$') {
      if (ch === '$' && next === '$' && prev !== '\\') {
        mathMode = null;
        current += '$$';
        i++;
        continue;
      }
    } else if (mathMode === '$') {
      if (ch === '$' && prev !== '\\') {
        mathMode = null;
        current += '$';
        continue;
      }
    } else if (mathMode === '\\(') {
      if (ch === '\\' && next === ')' && prev !== '\\') {
        mathMode = null;
        current += '\\)';
        i++;
        continue;
      }
    } else if (mathMode === '\\[') {
      if (ch === '\\' && next === ']' && prev !== '\\') {
        mathMode = null;
        current += '\\]';
        i++;
        continue;
      }
    }

    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

const SEPARATOR_CELL_REGEX = /^:?-{2,}:?$/;

function parseSeparatorLine(line: string): CellAlign[] | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length < 2) return null;

  const alignments: CellAlign[] = [];
  for (const cell of cells) {
    const compact = cell.replace(/\s+/g, '');
    if (!SEPARATOR_CELL_REGEX.test(compact)) return null;
    const startsColon = compact.startsWith(':');
    const endsColon = compact.endsWith(':');
    if (startsColon && endsColon) alignments.push('center');
    else if (endsColon) alignments.push('right');
    else alignments.push('left');
  }

  return alignments;
}

function parseTabularBlock(
  lines: string[],
  startIdx: number
): { table: ParsedTable; nextIdx: number } | null {
  const startLine = lines[startIdx].trim();
  const beginMatch = startLine.match(
    /^\\begin\{tabular\}(?:\[[^\]]*\])?\{([^}]*)\}(.*)$/
  );
  if (!beginMatch) return null;

  const colSpec = beginMatch[1];
  const alignments: CellAlign[] = [];
  for (const ch of colSpec) {
    if (ch === 'c') alignments.push('center');
    else if (ch === 'r') alignments.push('right');
    else if (ch === 'l') alignments.push('left');
  }

  let body = beginMatch[2] || '';
  let idx = startIdx + 1;
  let foundEnd = body.includes('\\end{tabular}');

  while (!foundEnd && idx < lines.length) {
    body += '\n' + lines[idx];
    if (lines[idx].includes('\\end{tabular}')) {
      foundEnd = true;
    }
    idx++;
  }

  if (!foundEnd) return null;

  const endPos = body.indexOf('\\end{tabular}');
  const inner = body.slice(0, endPos);

  const rawRows = inner
    .replace(/\\hline/g, '')
    .replace(/\\cline\{[^}]*\}/g, '')
    .split(/\\\\/)
    .map((r) => r.trim())
    .filter(Boolean);

  if (rawRows.length === 0) return null;

  const parsedRows = rawRows.map((row) =>
    row.split(/(?<!\\)&/).map((cell) => cell.trim())
  );
  const colCount = Math.max(
    alignments.length,
    ...parsedRows.map((r) => r.length)
  );
  if (colCount < 1) return null;

  const normalizedAlignments: CellAlign[] = Array.from(
    { length: colCount },
    (_, i) => alignments[i] ?? 'center'
  );
  const normalizedRows = parsedRows.map((r) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? '')
  );

  // Skip one blank line directly after \end{tabular}
  let nextIdx = idx;
  if (nextIdx < lines.length && lines[nextIdx].trim() === '') {
    nextIdx++;
  }

  return {
    table: {
      headers: normalizedRows[0],
      alignments: normalizedAlignments,
      rows: normalizedRows.slice(1),
    },
    nextIdx,
  };
}

function parseBlocks(rawInput: string): ContentBlock[] {
  const input = normalizeLatexText(rawInput);

  if (!input.includes('|') && !input.includes('\\begin{tabular}')) {
    return [{ type: 'text', content: input }];
  }

  const lines = input.split('\n');
  const blocks: ContentBlock[] = [];
  let textBuffer: string[] = [];

  const flushText = (trimTrailingBlank = false) => {
    if (trimTrailingBlank) {
      while (
        textBuffer.length > 0 &&
        textBuffer[textBuffer.length - 1].trim() === ''
      ) {
        textBuffer.pop();
      }
    }
    if (textBuffer.length > 0) {
      blocks.push({ type: 'text', content: textBuffer.join('\n') });
      textBuffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 1. LaTeX \begin{tabular}{...} ... \end{tabular}
    if (line.trim().startsWith('\\begin{tabular}')) {
      const parsedTabular = parseTabularBlock(lines, i);
      if (parsedTabular) {
        flushText(true);
        blocks.push({ type: 'table', table: parsedTabular.table });
        i = parsedTabular.nextIdx;
        continue;
      }
    }

    // 2. Markdown GFM table
    const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
    const alignments = parseSeparatorLine(nextLine);

    if (line.includes('|') && alignments) {
      const headers = splitTableRow(line);
      if (headers.length >= 2) {
        flushText(true);

        const colCount = Math.max(headers.length, alignments.length);
        const normalizedHeaders = Array.from(
          { length: colCount },
          (_, idx) => headers[idx] ?? ''
        );
        const normalizedAlignments: CellAlign[] = Array.from(
          { length: colCount },
          (_, idx) => alignments[idx] ?? 'left'
        );

        const rows: string[][] = [];
        i += 2; // Skip header & separator lines
        while (
          i < lines.length &&
          lines[i].trim() !== '' &&
          lines[i].includes('|')
        ) {
          const rowCells = splitTableRow(lines[i]);
          rows.push(
            Array.from({ length: colCount }, (_, idx) => rowCells[idx] ?? '')
          );
          i++;
        }

        // Skip one blank line directly following the table so whitespace-pre-line stays tidy
        if (i < lines.length && lines[i].trim() === '') {
          i++;
        }

        blocks.push({
          type: 'table',
          table: {
            headers: normalizedHeaders,
            alignments: normalizedAlignments,
            rows,
          },
        });
        continue;
      }
    }

    textBuffer.push(line);
    i++;
  }

  flushText(false);
  return blocks;
}

function renderLatexInline(content: string): React.ReactNode {
  const segments = parseLatexSegments(content);
  return segments.map((segment, index) => {
    if (segment.type === 'text') {
      return <React.Fragment key={index}>{segment.content}</React.Fragment>;
    }

    const displayMode = segment.type === 'block';
    const html = renderKatexSafe(segment.content, displayMode);

    if (displayMode) {
      return (
        <span
          key={index}
          className="katex-block block my-2 overflow-x-auto overflow-y-hidden py-1 whitespace-normal"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    return (
      <span
        key={index}
        className="katex-inline whitespace-normal"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  });
}

function alignClass(align: CellAlign): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

export function hasEmbeddedTable(text: string): boolean {
  if (!text) return false;
  const normalized = normalizeLatexText(text);
  if (normalized.includes('\\begin{tabular}')) return true;
  if (!normalized.includes('|')) return false;
  return parseBlocks(normalized).some((b) => b.type === 'table');
}

function LatexTextInner({ text, className = '' }: LatexTextProps) {
  if (!text) return null;

  const blocks = parseBlocks(text);
  const hasTable = blocks.some((b) => b.type === 'table');

  if (!hasTable) {
    return (
      <span className={className}>
        {renderLatexInline(blocks[0]?.type === 'text' ? blocks[0].content : text)}
      </span>
    );
  }

  return (
    <div className={`space-y-3 whitespace-normal ${className}`}>
      {blocks.map((block, idx) => {
        if (block.type === 'text') {
          return (
            <div key={idx} className="whitespace-pre-line">
              {renderLatexInline(block.content)}
            </div>
          );
        }

        const { headers, alignments, rows } = block.table;
        return (
          <div key={idx} className="my-2 overflow-x-auto">
            <table className="min-w-[240px] max-w-full border-collapse rounded-xl overflow-hidden border border-slate-200 bg-white text-sm shadow-xs">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200">
                  {headers.map((header, colIdx) => (
                    <th
                      key={colIdx}
                      className={`px-4 py-2 font-semibold text-slate-800 border-r last:border-r-0 border-slate-200 ${alignClass(alignments[colIdx])}`}
                    >
                      {renderLatexInline(header)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIdx) => (
                  <tr
                    key={rowIdx}
                    className="border-b last:border-b-0 border-slate-200 odd:bg-white even:bg-slate-50/40"
                  >
                    {row.map((cell, colIdx) => (
                      <td
                        key={colIdx}
                        className={`px-4 py-2 text-slate-700 border-r last:border-r-0 border-slate-200 ${alignClass(alignments[colIdx])}`}
                      >
                        {renderLatexInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

export const LatexText = React.memo(LatexTextInner);
