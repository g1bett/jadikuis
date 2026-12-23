/**
 * Shared LaTeX normalization, tokenization, sanitization, and KaTeX macro helpers.
 * Runs identically on both server (normalizing Gemini AI outputs before saving)
 * and client (rendering existing & newly generated tryouts with KaTeX).
 */

export interface TextSegment {
  type: 'text' | 'inline' | 'block';
  content: string;
}

/**
 * KaTeX macros for commands frequently emitted by Gemini & Indonesian math/science exams
 * that are not defined in KaTeX core by default.
 */
export const KATEX_MACROS: Record<string, string> = {
  '\\abs': '\\left|#1\\right|',
  '\\norm': '\\left\\|#1\\right\\|',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\mathbbm': '\\mathbb{#1}',
  '\\arcsec': '\\operatorname{arcsec}',
  '\\arccsc': '\\operatorname{arccsc}',
  '\\arccot': '\\operatorname{arccot}',
  '\\cis': '\\operatorname{cis}',
  '\\sgn': '\\operatorname{sgn}',
  '\\lcm': '\\operatorname{lcm}',
  '\\Var': '\\operatorname{Var}',
  '\\Cov': '\\operatorname{Cov}',
  '\\FPB': '\\operatorname{FPB}',
  '\\KPK': '\\operatorname{KPK}',
};

const MATH_ENVIRONMENTS = new Set([
  'align',
  'align*',
  'aligned',
  'alignedat',
  'equation',
  'equation*',
  'gather',
  'gather*',
  'gathered',
  'cases',
  'rcases',
  'dcases',
  'drcases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'smallmatrix',
  'array',
  'eqnarray',
  'eqnarray*',
  'multline',
  'multline*',
  'split',
  'CD',
]);

// Known LaTeX commands for safely repairing JSON over-escaping (`\\frac` -> `\frac`)
// without touching legitimate row breaks like `a \\ b` or `a \\x` in matrices.
const OVER_ESCAPED_COMMANDS = [
  'frac',
  'dfrac',
  'tfrac',
  'cfrac',
  'sqrt',
  'times',
  'div',
  'cdot',
  'cdots',
  'ldots',
  'vdots',
  'ddots',
  'pm',
  'mp',
  'leq',
  'le',
  'geq',
  'ge',
  'neq',
  'ne',
  'approx',
  'equiv',
  'sim',
  'cong',
  'propto',
  'infty',
  'partial',
  'nabla',
  'forall',
  'exists',
  'in',
  'notin',
  'subset',
  'subseteq',
  'supset',
  'supseteq',
  'cup',
  'cap',
  'setminus',
  'emptyset',
  'varnothing',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'varepsilon',
  'zeta',
  'eta',
  'theta',
  'vartheta',
  'iota',
  'kappa',
  'lambda',
  'mu',
  'nu',
  'xi',
  'pi',
  'varpi',
  'rho',
  'varrho',
  'sigma',
  'varsigma',
  'tau',
  'upsilon',
  'phi',
  'varphi',
  'chi',
  'psi',
  'omega',
  'Gamma',
  'Delta',
  'Theta',
  'Lambda',
  'Xi',
  'Pi',
  'Sigma',
  'Upsilon',
  'Phi',
  'Psi',
  'Omega',
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'cosec',
  'arcsin',
  'arccos',
  'arctan',
  'arcsec',
  'arccsc',
  'arccot',
  'sinh',
  'cosh',
  'tanh',
  'tg',
  'ctg',
  'arctg',
  'log',
  'ln',
  'exp',
  'lim',
  'limsup',
  'liminf',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'dim',
  'gcd',
  'lcm',
  'ker',
  'deg',
  'arg',
  'mod',
  'bmod',
  'pmod',
  'sum',
  'prod',
  'coprod',
  'int',
  'iint',
  'iiint',
  'oint',
  'binom',
  'tbinom',
  'dbinom',
  'left',
  'right',
  'big',
  'Big',
  'bigg',
  'Bigg',
  'bigl',
  'bigr',
  'Bigl',
  'Bigr',
  'text',
  'textbf',
  'textit',
  'textrm',
  'textsf',
  'texttt',
  'textcolor',
  'mathrm',
  'mathbf',
  'mathit',
  'mathbb',
  'mathbbm',
  'mathcal',
  'mathfrak',
  'mathscr',
  'mathsf',
  'mathtt',
  'boldsymbol',
  'bm',
  'operatorname',
  'vec',
  'bar',
  'hat',
  'tilde',
  'dot',
  'ddot',
  'overline',
  'underline',
  'widehat',
  'widetilde',
  'overrightarrow',
  'overleftarrow',
  'overbrace',
  'underbrace',
  'overset',
  'underset',
  'stackrel',
  'cancel',
  'bcancel',
  'xcancel',
  'boxed',
  'color',
  'ce',
  'pu',
  'begin',
  'end',
  'rightarrow',
  'leftarrow',
  'leftrightarrow',
  'Rightarrow',
  'Leftarrow',
  'Leftrightarrow',
  'implies',
  'iff',
  'to',
  'mapsto',
  'longrightarrow',
  'longleftarrow',
  'longleftrightarrow',
  'Longrightarrow',
  'Longleftarrow',
  'Longleftrightarrow',
  'xrightarrow',
  'xleftarrow',
  'xleftrightarrow',
  'xrightleftharpoons',
  'uparrow',
  'downarrow',
  'updownarrow',
  'circ',
  'degree',
  'angle',
  'triangle',
  'perp',
  'parallel',
  'therefore',
  'because',
  'quad',
  'qquad',
  'hspace',
  'phantom',
  'not',
  'neg',
  'land',
  'lor',
  'oplus',
  'otimes',
  'star',
  'ast',
  'bullet',
  'ell',
  'hbar',
  'abs',
  'norm',
  'cis',
  'sgn',
  'Var',
  'Cov',
  'FPB',
  'KPK',
];

const OVER_ESCAPED_CMD_REGEX = new RegExp(
  `(?<!\\\\)\\\\\\\\(?=(?:${OVER_ESCAPED_COMMANDS.join('|')})\\b)`,
  'g'
);

const CORRUPTED_CR_REGEX =
  /\r(?=(?:ight|ho\b|angle\b|ceil\b|floor\b|brace\b|brack\b|vert\b|Vert\b|group\b|m\b|cases\b|ing\b|oot\b|ule\b|elax\b|aisebox\b))/g;

const CORRUPTED_TAB_REGEX =
  /\t(?=(?:imes\b|ext(?:bf|it|rm|sf|tt|normal|color)?\s*\{|heta\b|an\b|anh\b|au\b|o\b|op\b|frac\b|riangle\b|ilde(?:\b|\{)|herefore\b|iny\b|abular\b|hicksim\b|hickapprox\b|wohead|ag\s*\{|g\b|binom\b))/g;

const CORRUPTED_NEWLINE_SUFFIX =
  '(?:eq\\b|e(?=\\s|[0-9a-zA-Z(\\\\{])|abla\\b|eg\\b|otin\\b|ot\\b|u\\b|atural\\b|cong\\b|mid\\b|parallel\\b|sim\\b|subset|exists\\b|leq\\b|geq\\b|less\\b|gtr\\b|vdash\\b|models\\b|rightarrow|leftarrow|Rightarrow|Leftarrow|warrow|earrow)';

const CORRUPTED_NEWLINE_IN_MATH_REGEX = new RegExp(
  `\\n(?=${CORRUPTED_NEWLINE_SUFFIX})`,
  'g'
);

const CORRUPTED_NEWLINE_AT_START_REGEX = new RegExp(
  `^\\n(?=${CORRUPTED_NEWLINE_SUFFIX})`
);

function countPrecedingBackslashes(str: string, index: number): number {
  let count = 0;
  let i = index - 1;
  while (i >= 0 && str[i] === '\\') {
    count++;
    i--;
  }
  return count;
}

function isEscaped(str: string, index: number): boolean {
  return countPrecedingBackslashes(str, index) % 2 === 1;
}

/**
 * Repairs common JSON escape corruptions caused by LLMs forgetting to double-escape
 * backslashes in JSON strings (`\f`, `\b`, `\r`, `\t`), or over-escaping commands (`\\frac`).
 */
export function repairJsonEscapedLatex(input: string): string {
  if (!input) return input;

  let out = input;

  // 1. Form feed (\x0c) and backspace (\x08) never appear legitimately in exam text;
  //    they are always corrupted `\frac`, `\forall`, `\beta`, `\begin`, `\bar`, `\binom`, etc.
  if (out.includes('\x0c')) {
    out = out.replace(/\x0c/g, '\\f');
  }
  if (out.includes('\x08')) {
    out = out.replace(/\x08/g, '\\b');
  }

  // 2. Standalone \r (not \r\n) followed by a TeX r-command suffix (`\right`, `\rho`, etc.)
  if (out.includes('\r')) {
    out = out.replace(CORRUPTED_CR_REGEX, '\\r');
  }

  // 3. Tab (\t) followed by a TeX t-command suffix (`\times`, `\text{`, `\theta`, `\tan`, etc.)
  if (out.includes('\t')) {
    out = out.replace(CORRUPTED_TAB_REGEX, '\\t');
  }

  // 4. Over-escaped double-backslash commands (`\\frac` -> `\frac`), never touching `\\\frac`
  if (out.includes('\\\\')) {
    out = out.replace(OVER_ESCAPED_CMD_REGEX, '\\');
  }

  return out;
}

/**
 * Converts `\(...\)` -> `$...$` and `\[...\]` -> `$$...$$` safely while skipping
 * content already inside `$...$` or `$$...$$` and ignoring row-break spacing like `\\[6pt]`.
 */
function normalizeAlternateDelimiters(input: string): string {
  if (!input.includes('\\(') && !input.includes('\\[')) {
    return input;
  }

  let out = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    // Preserve $$...$$ as-is
    if (input[i] === '$' && input[i + 1] === '$' && !isEscaped(input, i)) {
      const close = findClosingDoubleDollar(input, i + 2);
      if (close !== -1) {
        out += input.slice(i, close + 2);
        i = close + 2;
        continue;
      }
    }

    // Preserve $...$ as-is
    if (input[i] === '$' && input[i + 1] !== '$' && !isEscaped(input, i)) {
      const close = findClosingSingleDollar(input, i + 1);
      if (close !== -1) {
        out += input.slice(i, close + 1);
        i = close + 1;
        continue;
      }
    }

    // Convert \[...\] -> $$...$$
    if (input[i] === '\\' && input[i + 1] === '[' && !isEscaped(input, i)) {
      const close = findClosingBracketMath(input, i + 2, ']');
      if (close !== -1) {
        const inner = input.slice(i + 2, close).trim();
        if (inner.length > 0) {
          out += `$$${inner}$$`;
          i = close + 2;
          continue;
        }
      }
    }

    // Convert \(...\) -> $...$
    if (input[i] === '\\' && input[i + 1] === '(' && !isEscaped(input, i)) {
      const close = findClosingBracketMath(input, i + 2, ')');
      if (close !== -1) {
        const inner = input.slice(i + 2, close).trim();
        if (inner.length > 0) {
          out += `$${inner}$`;
          i = close + 2;
          continue;
        }
      }
    }

    out += input[i];
    i++;
  }

  return out;
}

/**
 * Normalizes AI-generated text containing LaTeX before saving to DB or rendering:
 * - Repairs JSON escape corruptions (`\f`, `\b`, `\r`, `\t`, `\\frac`)
 * - Unwraps fenced ```latex / ```math code blocks into $$...$$
 * - Strips backticks wrapping explicit math delimiters (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`)
 * - Unwraps `$$\begin{tabular}...\end{tabular}$$` so HTML table parsing handles it instead of KaTeX
 * - Normalizes `\(...\)` and `\[...\]` to `$...$` and `$$...$$`
 */
export function normalizeLatexText(input: string): string {
  if (!input) return input;

  let out = repairJsonEscapedLatex(input);
  out = out.replace(/\r\n/g, '\n');

  // Unwrap fenced ```latex / ```tex / ```math blocks
  out = out.replace(
    /```(?:latex|tex|math)\s*\n([\s\S]*?)```/gi,
    (_, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return '';
      if (
        (trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
        (trimmed.startsWith('\\[') && trimmed.endsWith('\\]')) ||
        trimmed.startsWith('\\begin{tabular}')
      ) {
        return trimmed;
      }
      return `$$\n${trimmed}\n$$`;
    }
  );

  // Strip backticks that directly wrap explicit math delimiters, e.g. `$\frac{1}{2}$`
  out = out.replace(
    /`(\$\$[\s\S]+?\$\$|\$[^$\n]+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])`/g,
    '$1'
  );

  // Unwrap \begin{tabular}...\end{tabular} accidentally placed inside $$...$$ or \[...\]
  out = out.replace(
    /(?:\$\$|\\\[)\s*(\\begin\{tabular\}[\s\S]*?\\end\{tabular\})\s*(?:\$\$|\\\])/g,
    '$1'
  );

  // Normalize \(...\) and \[...\] into $...$ and $$...$$
  out = normalizeAlternateDelimiters(out);

  return out;
}

function findClosingDoubleDollar(input: string, fromIndex: number): number {
  for (let j = fromIndex; j < input.length - 1; j++) {
    if (input[j] === '$' && input[j + 1] === '$' && !isEscaped(input, j)) {
      return j;
    }
  }
  return -1;
}

function findClosingBracketMath(
  input: string,
  fromIndex: number,
  closingChar: ')' | ']'
): number {
  for (let j = fromIndex; j < input.length - 1; j++) {
    if (
      input[j] === '\\' &&
      input[j + 1] === closingChar &&
      !isEscaped(input, j)
    ) {
      return j;
    }
  }
  return -1;
}

function looksLikeCurrencyProse(inner: string, charAfterClose: string): boolean {
  // Never treat as currency if it contains LaTeX commands or math operators
  if (/\\[a-zA-Z]+|[=^_<>±×÷+\-*/{}[\]]/.test(inner)) return false;

  const trimmed = inner.trim();
  // e.g. "Harga $5 dan $10" -> inner = "5 dan ", charAfterClose = "1"
  if (/^\d/.test(charAfterClose) && /^\d[\d.,]*\s+[a-zA-Z]/.test(trimmed)) {
    return true;
  }
  // e.g. "$10, tentukan $x + y$" -> inner starts with currency number followed by prose words
  if (/^\d[\d.,]*[,;:\s]+[a-zA-Z]{2,}/.test(trimmed)) {
    return true;
  }
  return false;
}

function looksLikePlainProse(trimmed: string): boolean {
  // Reject space-padded `$ some Indonesian sentence $` that has no math tokens at all
  if (/[\\^_=+<>×÷±{}[\]|!]/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 3 && words.every((w) => /^[a-zA-Z.,:;?!'"()-]+$/.test(w))) {
    return true;
  }
  return false;
}

/**
 * Finds the matching closing single `$` starting after an opening `$`.
 * Respects braces `{...}`, `\begin{...}...\end{...}`, escaped `\$`, and prevents
 * unclosed `$` from swallowing subsequent lines/paragraphs or currency text.
 */
function findClosingSingleDollar(input: string, fromIndex: number): number {
  let braceDepth = 0;
  let envDepth = 0;
  let fallbackUnclosedBraceClose = -1;

  for (let j = fromIndex; j < input.length; j++) {
    const ch = input[j];

    // Never cross a blank line in inline math
    if (ch === '\n' && input[j + 1] === '\n') {
      return fallbackUnclosedBraceClose;
    }

    // Disallow bare newline in inline math unless inside braces or a LaTeX environment
    if (ch === '\n' && braceDepth === 0 && envDepth === 0) {
      // Allow corrupted JSON `\n` followed by TeX n-command like `\neq`
      const rest = input.slice(j);
      if (!CORRUPTED_NEWLINE_AT_START_REGEX.test(rest)) {
        return fallbackUnclosedBraceClose;
      }
    }

    if (ch === '\\' && !isEscaped(input, j)) {
      if (input.startsWith('\\begin{', j)) {
        envDepth++;
        j += 6;
        continue;
      }
      if (input.startsWith('\\end{', j)) {
        envDepth = Math.max(0, envDepth - 1);
        j += 4;
        continue;
      }
      // Skip escaped character (e.g. \$, \{, \})
      j++;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }

    if (ch === '$' && envDepth === 0) {
      // Ignore `$$` as a closing single dollar
      if (input[j + 1] === '$') {
        return fallbackUnclosedBraceClose;
      }

      const rawInner = input.slice(fromIndex, j);
      const trimmed = rawInner.trim();

      if (braceDepth > 0) {
        // Record as fallback in case the AI forgot a closing `}` before `$` (e.g. `$\frac{1}{2 + x$`)
        if (
          fallbackUnclosedBraceClose === -1 &&
          trimmed.length > 0 &&
          /\\[a-zA-Z]+/.test(trimmed)
        ) {
          fallbackUnclosedBraceClose = j;
        }
        continue;
      }

      if (trimmed.length === 0) {
        return -1;
      }
      const charAfter = input[j + 1] ?? '';
      // Trailing space before `$` immediately followed by alphanumeric/backslash signals the next opening `$`
      if (/\s$/.test(rawInner) && /[a-zA-Z0-9\\]/.test(charAfter)) {
        return -1;
      }
      if (looksLikeCurrencyProse(rawInner, charAfter)) {
        return -1;
      }
      // If padded with spaces like `$ x + 1 $`, verify it isn't plain prose
      if (
        (rawInner.startsWith(' ') || rawInner.endsWith(' ')) &&
        looksLikePlainProse(trimmed)
      ) {
        return -1;
      }
      return j;
    }
  }

  return fallbackUnclosedBraceClose;
}

/**
 * Matches a bare `\begin{env}...\end{env}` math environment starting at `startIndex`.
 */
function findBareMathEnvironmentEnd(
  input: string,
  startIndex: number
): number {
  const head = input.slice(startIndex, startIndex + 40);
  const openMatch = head.match(/^\\begin\{([a-zA-Z]+\*?)\}/);
  if (!openMatch) return -1;

  const envName = openMatch[1];
  if (!MATH_ENVIRONMENTS.has(envName)) return -1;

  const openToken = `\\begin{${envName}}`;
  const closeToken = `\\end{${envName}}`;
  let depth = 1;
  let cursor = startIndex + openToken.length;

  while (cursor < input.length && depth > 0) {
    const nextOpen = input.indexOf(openToken, cursor);
    const nextClose = input.indexOf(closeToken, cursor);
    if (nextClose === -1) return -1;

    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++;
      cursor = nextOpen + openToken.length;
    } else {
      depth--;
      cursor = nextClose + closeToken.length;
    }
  }

  return depth === 0 ? cursor : -1;
}

// ============================================================================
// Auto-detection of unwrapped (bare) LaTeX in plain text segments
// ============================================================================

const TWO_ARG_COMMANDS = new Set([
  'frac',
  'dfrac',
  'tfrac',
  'cfrac',
  'binom',
  'tbinom',
  'dbinom',
  'overset',
  'underset',
  'stackrel',
]);

const OPT_AND_ONE_ARG_COMMANDS = new Set(['sqrt']);

const ONE_ARG_COMMANDS = new Set([
  'ce',
  'pu',
  'vec',
  'bar',
  'hat',
  'tilde',
  'overline',
  'underline',
  'widehat',
  'widetilde',
  'overrightarrow',
  'overleftarrow',
  'boxed',
  'cancel',
  'mathrm',
  'mathbf',
  'mathbb',
  'mathbbm',
  'mathcal',
  'text',
  'operatorname',
  'abs',
  'norm',
]);

const ZERO_ARG_COMMANDS = new Set([
  'times',
  'div',
  'pm',
  'mp',
  'cdot',
  'leq',
  'le',
  'geq',
  'ge',
  'neq',
  'ne',
  'approx',
  'equiv',
  'propto',
  'infty',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'Delta',
  'epsilon',
  'varepsilon',
  'theta',
  'Theta',
  'lambda',
  'Lambda',
  'mu',
  'pi',
  'Pi',
  'rho',
  'sigma',
  'Sigma',
  'tau',
  'phi',
  'Phi',
  'omega',
  'Omega',
  'rightarrow',
  'leftarrow',
  'leftrightarrow',
  'Rightarrow',
  'Leftarrow',
  'Leftrightarrow',
  'implies',
  'iff',
  'perp',
  'parallel',
  'angle',
  'triangle',
  'therefore',
  'because',
  'degree',
  'circ',
  'cup',
  'cap',
  'subset',
  'subseteq',
  'notin',
  'emptyset',
  'sum',
  'int',
  'lim',
  'partial',
  'nabla',
]);

const ALL_BARE_COMMANDS = new Set([
  ...TWO_ARG_COMMANDS,
  ...OPT_AND_ONE_ARG_COMMANDS,
  ...ONE_ARG_COMMANDS,
  ...ZERO_ARG_COMMANDS,
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'cosec',
  'log',
  'ln',
  'left',
  'right',
]);

const PROSE_WORD_REGEX =
  /\b(?:adalah|maka|jika|diketahui|tentukan|hitunglah|hitung|nilai|dari|yang|untuk|dengan|pada|yaitu|karena|sehingga|diperoleh|jadi|berdasarkan|pernyataan|berikut|jawab|jawaban|langkah|persamaan|pertidaksamaan|fungsi|grafik|tabel|gambar|sebesar|terhadap|memiliki|mempunyai|antara|hingga|sampai|adalah|atau|dan|dalam|oleh|saat|ketika|apabila|sebuah|suatu|berapa|berapakah|manakah|pilihlah|benar|salah)\b/i;

function consumeBalancedGroup(
  str: string,
  index: number,
  openChar: '{' | '[',
  closeChar: '}' | ']'
): number {
  let i = index;
  while (i < str.length && str[i] === ' ') i++;
  if (str[i] !== openChar) return -1;
  let depth = 0;
  for (; i < str.length; i++) {
    if (str[i] === '\\') {
      i++;
      continue;
    }
    if (str[i] === openChar) depth++;
    else if (str[i] === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function consumeScripts(str: string, index: number): number {
  let i = index;
  while (i < str.length) {
    let cursor = i;
    while (cursor < str.length && str[cursor] === ' ') cursor++;
    if (str[cursor] !== '^' && str[cursor] !== '_') break;
    cursor++;
    while (cursor < str.length && str[cursor] === ' ') cursor++;
    if (cursor >= str.length) break;

    if (str[cursor] === '{') {
      const end = consumeBalancedGroup(str, cursor, '{', '}');
      if (end === -1) break;
      i = end;
    } else if (str[cursor] === '\\') {
      const cmdMatch = str.slice(cursor + 1).match(/^[a-zA-Z]+/);
      if (!cmdMatch) break;
      i = cursor + 1 + cmdMatch[0].length;
    } else {
      const tokMatch = str.slice(cursor).match(/^[+-]?[a-zA-Z0-9]+/);
      if (!tokMatch) break;
      i = cursor + tokMatch[0].length;
    }
  }
  return i;
}

function isWholeStringBareLatex(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('$')) return false;
  if (PROSE_WORD_REGEX.test(trimmed)) return false;

  // Must contain at least one unambiguous LaTeX command
  const cmdMatches = trimmed.match(/\\([a-zA-Z]+)/g);
  if (!cmdMatches) return false;
  const hasKnownCmd = cmdMatches.some((m) => ALL_BARE_COMMANDS.has(m.slice(1)));
  if (!hasKnownCmd) return false;

  // Avoid matching long natural-language sentences that happen to contain a symbol
  const plainWithoutCmds = trimmed.replace(/\\[a-zA-Z]+/g, ' ');
  const multiLetterWords = plainWithoutCmds.match(/\b[a-zA-Z]{4,}\b/g) ?? [];
  if (multiLetterWords.length >= 3) return false;

  return true;
}

/**
 * Finds and wraps unambiguous bare LaTeX commands inside a plain text segment
 * (e.g. `\frac{1}{2}`, `\sqrt{3}`, `\ce{H2O}`, `60^\circ`, `3 \times 10^{-5}`).
 */
function splitUnwrappedLatexInText(text: string): TextSegment[] {
  if (!text) return [];
  const hasBackslash = text.includes('\\');
  const hasBracedScript = /[a-zA-Z0-9)][^_^\s]*(?:\^\{|_\{)/.test(text);
  if (!hasBackslash && !hasBracedScript) {
    return [{ type: 'text', content: text }];
  }

  // Fast path: whole standalone short expression (e.g. option or short answer)
  if (hasBackslash && isWholeStringBareLatex(text)) {
    const leading = text.match(/^\s*/)?.[0] ?? '';
    const trailing = text.match(/\s*$/)?.[0] ?? '';
    const core = text.trim();
    const result: TextSegment[] = [];
    if (leading) result.push({ type: 'text', content: leading });
    result.push({ type: 'inline', content: core });
    if (trailing) result.push({ type: 'text', content: trailing });
    return result;
  }

  // Extract inline bare LaTeX spans with start/end offsets
  const spans: Array<{ start: number; end: number }> = [];
  let i = 0;

  while (i < text.length) {
    // Pattern 1: `<number>^\circ` or `<number>^{\circ}` or `<number>^\degree`
    if (/\d/.test(text[i]) && (i === 0 || !/[a-zA-Z0-9_]/.test(text[i - 1]))) {
      const degMatch = text
        .slice(i)
        .match(
          /^\d+(?:[.,]\d+)?\s*\^\s*(?:\{\s*\\(?:circ|degree)\s*\}|\\(?:circ|degree)\b)/
        );
      if (degMatch) {
        spans.push({ start: i, end: i + degMatch[0].length });
        i += degMatch[0].length;
        continue;
      }
    }

    // Pattern 1b: Braced LaTeX superscript/subscript like `10^{-5}`, `x^{2n}`, `H_{2}O`
    if (
      hasBracedScript &&
      /[a-zA-Z0-9]/.test(text[i]) &&
      (i === 0 || !/[a-zA-Z0-9_]/.test(text[i - 1]))
    ) {
      const bracedMatch = text
        .slice(i)
        .match(/^[a-zA-Z0-9]+(?:(?:\^\{[^{}\n]+\}|_\{[^{}\n]+\})+[a-zA-Z0-9]*)+/);
      if (bracedMatch) {
        spans.push({ start: i, end: i + bracedMatch[0].length });
        i += bracedMatch[0].length;
        continue;
      }
    }

    // Pattern 2: Known LaTeX command starting with `\`
    if (text[i] === '\\' && !isEscaped(text, i)) {
      // Avoid Windows file paths like `C:\Users`
      if (i > 0 && text[i - 1] === ':') {
        i++;
        continue;
      }
      const cmdMatch = text.slice(i + 1).match(/^([a-zA-Z]+)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const afterCmd = i + 1 + cmd.length;
        let spanStart = i;
        let spanEnd = -1;

        if (TWO_ARG_COMMANDS.has(cmd)) {
          const end1 = consumeBalancedGroup(text, afterCmd, '{', '}');
          if (end1 !== -1) {
            const end2 = consumeBalancedGroup(text, end1, '{', '}');
            if (end2 !== -1) spanEnd = consumeScripts(text, end2);
          }
        } else if (OPT_AND_ONE_ARG_COMMANDS.has(cmd)) {
          let cursor = afterCmd;
          const optEnd = consumeBalancedGroup(text, cursor, '[', ']');
          if (optEnd !== -1) cursor = optEnd;
          const argEnd = consumeBalancedGroup(text, cursor, '{', '}');
          if (argEnd !== -1) spanEnd = consumeScripts(text, argEnd);
        } else if (ONE_ARG_COMMANDS.has(cmd)) {
          const argEnd = consumeBalancedGroup(text, afterCmd, '{', '}');
          if (argEnd !== -1) spanEnd = consumeScripts(text, argEnd);
        } else if (ZERO_ARG_COMMANDS.has(cmd)) {
          spanEnd = consumeScripts(text, afterCmd);
          // Scientific notation capture: `3 \times 10^{-5}` or `6,02 \times 10^{23}`
          if (cmd === 'times' || cmd === 'cdot') {
            const beforeSlice = text.slice(
              Math.max(0, i - 16),
              i
            );
            const leadingNum = beforeSlice.match(
              /(?:^|[\s(])(-?\d+(?:[.,]\d+)?)\s*$/
            );
            const afterSlice = text.slice(afterCmd);
            const trailingPow = afterSlice.match(
              /^\s*10\s*\^\s*(?:\{[^}]+\}|[+-]?\d+)/
            );
            if (leadingNum && trailingPow) {
              const numStart =
                i - leadingNum[0].length + (leadingNum[0].length - leadingNum[0].trimStart().length);
              // Ensure we don't overlap a previous span
              const prevEnd = spans.length > 0 ? spans[spans.length - 1].end : 0;
              if (numStart >= prevEnd) {
                spanStart = numStart;
              }
              spanEnd = afterCmd + trailingPow[0].length;
            }
          }
        }

        if (spanEnd !== -1) {
          spans.push({ start: spanStart, end: spanEnd });
          i = spanEnd;
          continue;
        }
      }
    }

    i++;
  }

  if (spans.length === 0) {
    return [{ type: 'text', content: text }];
  }

  // Merge adjacent bare LaTeX spans separated only by short math connectors (`+`, `-`, `=`, `<`, `>`, `/`, digits, single letters)
  const merged: Array<{ start: number; end: number }> = [spans[0]];
  for (let s = 1; s < spans.length; s++) {
    const prev = merged[merged.length - 1];
    const curr = spans[s];
    const between = text.slice(prev.end, curr.start);
    if (/^[\s+\-=<>(),/0-9]*$/.test(between) && !between.includes('\n')) {
      prev.end = curr.end;
    } else {
      merged.push(curr);
    }
  }

  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({ type: 'text', content: text.slice(cursor, span.start) });
    }
    segments.push({
      type: 'inline',
      content: text.slice(span.start, span.end).trim(),
    });
    cursor = span.end;
  }
  if (cursor < text.length) {
    segments.push({ type: 'text', content: text.slice(cursor) });
  }

  return segments;
}

/**
 * Splits normalized text into plain text, inline math, and block math segments.
 * Handles `$$...$$`, `$...$`, `\[...\]`, `\(...\)`, bare `\begin{align}...\end{align}`,
 * escaped `\$`, currency false positives, unclosed `$`, and unwrapped LaTeX commands.
 */
export function parseLatexSegments(rawInput: string): TextSegment[] {
  if (!rawInput) return [];

  const input = normalizeLatexText(rawInput);
  const rawSegments: TextSegment[] = [];

  let textBuf = '';
  const flushText = () => {
    if (textBuf.length > 0) {
      rawSegments.push(...splitUnwrappedLatexInText(textBuf));
      textBuf = '';
    }
  };

  let i = 0;
  const len = input.length;

  while (i < len) {
    // 1. Escaped dollar \$ outside math -> literal '$'
    if (input[i] === '\\' && input[i + 1] === '$' && !isEscaped(input, i)) {
      textBuf += '$';
      i += 2;
      continue;
    }

    // 2. Display math $$...$$
    if (input[i] === '$' && input[i + 1] === '$' && !isEscaped(input, i)) {
      const close = findClosingDoubleDollar(input, i + 2);
      if (close !== -1) {
        const inner = input.slice(i + 2, close).trim();
        if (inner.length > 0) {
          flushText();
          rawSegments.push({ type: 'block', content: inner });
          i = close + 2;
          continue;
        }
      }
      textBuf += '$$';
      i += 2;
      continue;
    }

    // 3. Display math \[...\] (fallback if not pre-normalized)
    if (input[i] === '\\' && input[i + 1] === '[' && !isEscaped(input, i)) {
      const close = findClosingBracketMath(input, i + 2, ']');
      if (close !== -1) {
        const inner = input.slice(i + 2, close).trim();
        if (inner.length > 0) {
          flushText();
          rawSegments.push({ type: 'block', content: inner });
          i = close + 2;
          continue;
        }
      }
    }

    // 4. Inline math \(...\) (fallback if not pre-normalized)
    if (input[i] === '\\' && input[i + 1] === '(' && !isEscaped(input, i)) {
      const close = findClosingBracketMath(input, i + 2, ')');
      if (close !== -1) {
        const inner = input.slice(i + 2, close).trim();
        if (inner.length > 0 && !inner.includes('\n\n')) {
          flushText();
          rawSegments.push({ type: 'inline', content: inner });
          i = close + 2;
          continue;
        }
      }
    }

    // 5. Inline math $...$
    if (input[i] === '$' && input[i + 1] !== '$' && !isEscaped(input, i)) {
      const close = findClosingSingleDollar(input, i + 1);
      if (close !== -1) {
        const inner = input.slice(i + 1, close).trim();
        flushText();
        rawSegments.push({ type: 'inline', content: inner });
        i = close + 1;
        continue;
      }
    }

    // 6. Bare LaTeX math environments outside delimiters (e.g. \begin{align*}...\end{align*})
    if (
      input[i] === '\\' &&
      input.startsWith('\\begin{', i) &&
      !isEscaped(input, i)
    ) {
      const envEnd = findBareMathEnvironmentEnd(input, i);
      if (envEnd !== -1) {
        flushText();
        rawSegments.push({
          type: 'block',
          content: input.slice(i, envEnd).trim(),
        });
        i = envEnd;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();

  // Merge adjacent plain text segments and trim redundant single newlines around block math
  const merged: TextSegment[] = [];
  for (const seg of rawSegments) {
    const prev = merged[merged.length - 1];
    if (seg.type === 'text' && prev && prev.type === 'text') {
      prev.content += seg.content;
    } else {
      merged.push({ ...seg });
    }
  }

  for (let idx = 0; idx < merged.length; idx++) {
    if (merged[idx].type !== 'block') continue;
    const prev = merged[idx - 1];
    if (prev && prev.type === 'text') {
      prev.content = prev.content.replace(/[ \t]*\n$/, '');
    }
    const next = merged[idx + 1];
    if (next && next.type === 'text') {
      next.content = next.content.replace(/^\n/, '');
    }
  }

  return merged.filter((seg) => seg.content.length > 0);
}

// ============================================================================
// KaTeX Expression Sanitization & Error-Recovery Helpers
// ============================================================================

const TEXT_LIKE_COMMANDS = new Set([
  'text',
  'textrm',
  'textbf',
  'textit',
  'textsf',
  'texttt',
  'textnormal',
  'mbox',
  'hbox',
  'ce',
  'pu',
]);

/**
 * Escapes unescaped `%` characters inside a KaTeX math expression so KaTeX never
 * treats `%` as a line comment and swallows the rest of the expression.
 */
function escapeBarePercent(expr: string): string {
  if (!expr.includes('%')) return expr;
  let out = '';
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '%' && !isEscaped(expr, i)) {
      out += '\\%';
    } else {
      out += expr[i];
    }
  }
  return out;
}

/**
 * Applies a transformer only to math-mode portions of a KaTeX expression,
 * leaving `\text{...}`, `\mbox{...}`, `\ce{...}`, `\pu{...}` payloads untouched.
 */
function transformOutsideTextCommands(
  expr: string,
  transformer: (mathSlice: string) => string
): string {
  let out = '';
  let chunkStart = 0;
  let i = 0;

  while (i < expr.length) {
    if (expr[i] === '\\' && !isEscaped(expr, i)) {
      const cmdMatch = expr.slice(i + 1).match(/^([a-zA-Z]+)/);
      if (cmdMatch && TEXT_LIKE_COMMANDS.has(cmdMatch[1])) {
        const afterCmd = i + 1 + cmdMatch[1].length;
        const groupEnd = consumeBalancedGroup(expr, afterCmd, '{', '}');
        if (groupEnd !== -1) {
          if (i > chunkStart) {
            out += transformer(expr.slice(chunkStart, i));
          }
          out += expr.slice(i, groupEnd);
          i = groupEnd;
          chunkStart = i;
          continue;
        }
      }
    }
    i++;
  }

  if (chunkStart < expr.length) {
    out += transformer(expr.slice(chunkStart));
  }
  return out;
}

function normalizeMathUnicode(mathSlice: string): string {
  return mathSlice
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/±/g, '\\pm ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\ne ')
    .replace(/≈/g, '\\approx ')
    .replace(/∞/g, '\\infty ')
    .replace(/→/g, '\\to ')
    .replace(/⇒/g, '\\Rightarrow ')
    .replace(/↔/g, '\\leftrightarrow ')
    .replace(/⇔/g, '\\Leftrightarrow ')
    .replace(/(\^)?°/g, (_, hat) => (hat ? '\\circ' : '^\\circ'))
    .replace(/(\^)?²/g, (_, hat) => (hat ? '2' : '^2'))
    .replace(/(\^)?³/g, (_, hat) => (hat ? '3' : '^3'));
}

/**
 * Deterministic sanitization applied to every math expression before calling KaTeX.
 */
export function sanitizeKatexExpression(
  rawExpression: string,
  displayMode: boolean
): { expression: string; displayMode: boolean } {
  let expr = rawExpression.trim();
  const nextDisplayMode = displayMode;

  // 1. Repair JSON-corrupted `\n` inside math (e.g. `\neq`, `\nabla`, `\notin`)
  if (expr.includes('\n')) {
    expr = expr.replace(CORRUPTED_NEWLINE_IN_MATH_REGEX, '\\n');
  }

  // 2. Escape bare `%` so KaTeX doesn't treat it as a comment and eat closing braces
  expr = escapeBarePercent(expr);

  // 3. Strip TeX commands that KaTeX rejects
  expr = expr
    .replace(/\\label\{[^}]*\}/g, '')
    .replace(/\\(?:nonumber|notag|hfill|break)\b/g, '')
    .replace(/\\vspace\*?\{[^}]*\}/g, '');

  // 4. Convert unsupported environments (`eqnarray`, `multline`) to `aligned`
  expr = expr
    .replace(/\\begin\{(?:eqnarray|multline)\*?\}/g, '\\begin{aligned}')
    .replace(/\\end\{(?:eqnarray|multline)\*?\}/g, '\\end{aligned}');

  // 5. Handle display-only environments (`align`, `equation`, `gather`, `split`) inside inline math
  if (!nextDisplayMode) {
    if (/\\begin\{(?:align|align\*|equation|equation\*|gather|gather\*|split)\}/.test(expr)) {
      expr = expr
        .replace(/\\begin\{(?:align\*?|split)\}/g, '\\begin{aligned}')
        .replace(/\\end\{(?:align\*?|split)\}/g, '\\end{aligned}')
        .replace(/\\begin\{gather\*?\}/g, '\\begin{gathered}')
        .replace(/\\end\{gather\*?\}/g, '\\end{gathered}')
        .replace(/\\begin\{equation\*?\}/g, '')
        .replace(/\\end\{equation\*?\}/g, '');
    }
  }

  // 6. Normalize math-mode Unicode symbols without breaking `\text{...}` or `\ce{...}`
  expr = transformOutsideTextCommands(expr, normalizeMathUnicode);

  // 7. Normalize common TeX shortcuts
  expr = expr
    .replace(/\\not\s*=/g, '\\neq')
    .replace(/\\not\s*\\in\b/g, '\\notin');

  return { expression: expr.trim(), displayMode: nextDisplayMode };
}

function balanceBraces(expr: string): string {
  let depth = 0;
  let out = '';

  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '\\' && i + 1 < expr.length) {
      out += ch + expr[i + 1];
      i++;
      continue;
    }
    if (ch === '{') {
      depth++;
      out += ch;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        out += ch;
      }
      // Drop stray excess closing brace
    } else {
      out += ch;
    }
  }

  if (depth > 0) {
    out += '}'.repeat(depth);
  }
  return out;
}

/**
 * Fallback repair pass invoked ONLY when `katex.renderToString(..., { throwOnError: true })`
 * throws a ParseError. Fixes unbalanced `\left`/`\right`, missing delimiters after `\left`/`\right`,
 * unbalanced `{`/`}`, inline `\tag`, and accidental `^` inside `\text{...}`.
 */
export function repairKatexExpressionOnError(
  expression: string,
  displayMode: boolean
): string {
  let expr = expression;

  // Fix `\right` or `\left` missing a delimiter before end/brace/separator
  expr = expr
    .replace(/\\right(?=\s*(?:$|[}&]|\\\\))/g, '\\right.')
    .replace(/\\left(?=\s*(?:$|[}&]|\\\\))/g, '\\left.');

  // Check if \left and \right counts are mismatched; if so, drop \left/\right modifiers
  // while keeping the actual parentheses/brackets intact.
  const leftCount = (expr.match(/\\left(?![a-zA-Z])/g) ?? []).length;
  const rightCount = (expr.match(/\\right(?![a-zA-Z])/g) ?? []).length;
  if (leftCount !== rightCount) {
    expr = expr
      .replace(/\\left\s*\./g, '')
      .replace(/\\right\s*\./g, '')
      .replace(/\\left(?![a-zA-Z])\s*/g, '')
      .replace(/\\right(?![a-zA-Z])\s*/g, '');
  }

  // Strip `\tag{...}` in inline mode
  if (!displayMode) {
    expr = expr.replace(/\\tag\*?\{[^}]*\}/g, '');
  }

  // Fix accidental superscripts inside `\text{...}` like `\text{cm^2}` -> `\text{cm}^2`
  expr = expr.replace(
    /\\text\{([^{}^_]+)\^([0-9a-zA-Z]+|\\circ)\}/g,
    '\\text{$1}^{$2}'
  );

  // Balance unmatched curly braces
  expr = balanceBraces(expr);

  return expr.trim();
}
