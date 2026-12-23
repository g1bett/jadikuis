import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import katex from 'katex';
import 'katex/contrib/mhchem';
import {
  KATEX_MACROS,
  normalizeLatexText,
  parseLatexSegments,
  repairJsonEscapedLatex,
  repairKatexExpressionOnError,
  sanitizeKatexExpression,
} from '../lib/latex';

function renderWithPipeline(rawText: string) {
  const segments = parseLatexSegments(rawText);
  const renderedMath: string[] = [];

  for (const seg of segments) {
    if (seg.type === 'text') continue;
    const { expression, displayMode } = sanitizeKatexExpression(
      seg.content,
      seg.type === 'block'
    );
    const opts = {
      displayMode,
      strict: false as const,
      trust: false,
      macros: { ...KATEX_MACROS },
      throwOnError: true,
    };

    try {
      renderedMath.push(katex.renderToString(expression, opts));
    } catch {
      const repaired = repairKatexExpressionOnError(expression, displayMode);
      renderedMath.push(katex.renderToString(repaired, opts));
    }
  }

  return { segments, renderedMath };
}

describe('JSON escape repair for AI-generated LaTeX', () => {
  it('repairs under-escaped \\f, \\b, \\r, \\t control characters into LaTeX commands', () => {
    const corrupted =
      'Nilai $\x0crac{1}{2} \x09imes \x08eta + \x09heta = \\left( x \x0dight)$ dan \x08egin{aligned}a &= b\\end{aligned}';
    const repaired = repairJsonEscapedLatex(corrupted);

    assert.equal(
      repaired,
      'Nilai $\\frac{1}{2} \\times \\beta + \\theta = \\left( x \\right)$ dan \\begin{aligned}a &= b\\end{aligned}'
    );
  });

  it('repairs over-escaped double-backslash commands without breaking row breaks', () => {
    const overEscaped =
      '$$\\begin{aligned} x &= \\\\frac{1}{2} + \\\\sqrt{3} \\\\ y &= \\\\times 4 \\end{aligned}$$';
    const repaired = repairJsonEscapedLatex(overEscaped);

    assert.ok(repaired.includes('\\frac{1}{2}'));
    assert.ok(repaired.includes('\\sqrt{3}'));
    assert.ok(repaired.includes('\\times 4'));
    assert.ok(repaired.includes('\\\\ y &='));
  });

  it('does not corrupt legitimate tab-separated prose', () => {
    const plain = '1.\tPilih pernyataan yang benar.';
    assert.equal(repairJsonEscapedLatex(plain), plain);
  });
});

describe('Delimiter normalization & resilient parsing', () => {
  it('converts \\(...\\) and \\[...\\] delimiters and unwraps fenced latex / backticks', () => {
    const input =
      'Diketahui \\(x^2 + 1 = 5\\) dan `$$\\frac{a}{b}$$` serta:\n```latex\ny = \\sqrt{x}\n```';
    const normalized = normalizeLatexText(input);

    assert.ok(normalized.includes('$x^2 + 1 = 5$'));
    assert.ok(normalized.includes('$$\\frac{a}{b}$$'));
    assert.ok(!normalized.includes('```'));

    const { segments, renderedMath } = renderWithPipeline(input);
    const mathSegs = segments.filter((s) => s.type !== 'text');
    assert.equal(mathSegs.length, 3);
    assert.equal(renderedMath.length, 3);
  });

  it('unwraps \\begin{tabular} mistakenly placed inside $$...$$', () => {
    const input =
      '$$\\begin{tabular}{|c|c|}\n\\hline\n$P$ & $Q$ \\\\\n\\hline\n$2$ & $3$ \\\\\n\\hline\n\\end{tabular}$$';
    const normalized = normalizeLatexText(input);

    assert.ok(normalized.startsWith('\\begin{tabular}'));
    assert.ok(normalized.endsWith('\\end{tabular}'));
  });

  it('renders space-padded inline math like $ x + 1 $ and $ \\frac{1}{2} $', () => {
    const input = 'Jika $ x + 1 = 5 $ maka $ \\frac{x}{2} = 2 $.';
    const { segments, renderedMath } = renderWithPipeline(input);
    const mathSegs = segments.filter((s) => s.type === 'inline');

    assert.equal(mathSegs.length, 2);
    assert.equal(mathSegs[0].content, 'x + 1 = 5');
    assert.equal(mathSegs[1].content, '\\frac{x}{2} = 2');
    assert.equal(renderedMath.length, 2);
  });

  it('handles escaped \\$ and avoids eating currency prose like $5 dan $10', () => {
    const escaped = 'Biaya \\$50 per unit untuk $x$ unit.';
    const segs1 = parseLatexSegments(escaped);
    assert.equal(segs1[0].type, 'text');
    assert.equal(segs1[0].content, 'Biaya $50 per unit untuk ');
    assert.equal(segs1[1].type, 'inline');
    assert.equal(segs1[1].content, 'x');

    const currency = 'Harga buku $5 dan harga pensil $10, tentukan $x + y$.';
    const segs2 = parseLatexSegments(currency);
    const mathSegs = segs2.filter((s) => s.type !== 'text');
    assert.equal(mathSegs.length, 1);
    assert.equal(mathSegs[0].content, 'x + y');
  });

  it('prevents an unclosed $ on line 1 from swallowing line 2 math', () => {
    const input = 'Harga barang $50 ribu\nMaka nilai $x = 2$ adalah benar.';
    const segs = parseLatexSegments(input);
    const mathSegs = segs.filter((s) => s.type !== 'text');
    assert.equal(mathSegs.length, 1);
    assert.equal(mathSegs[0].content, 'x = 2');
  });

  it('detects bare top-level LaTeX math environments without $$ delimiters', () => {
    const input =
      'Penyelesaian:\n\\begin{align*}\n2x + 4 &= 10 \\\\\nx &= 3\n\\end{align*}\nJadi hasilnya 3.';
    const { segments, renderedMath } = renderWithPipeline(input);
    const blockSegs = segments.filter((s) => s.type === 'block');

    assert.equal(blockSegs.length, 1);
    assert.equal(renderedMath.length, 1);
  });

  it('auto-detects unwrapped bare LaTeX formulas in short answers, options, and prose', () => {
    const shortOpt = '\\frac{3}{4} \\pi r^2';
    const optRes = renderWithPipeline(shortOpt);
    assert.equal(optRes.segments.length, 1);
    assert.equal(optRes.segments[0].type, 'inline');
    assert.equal(optRes.renderedMath.length, 1);

    const inProse =
      'Nilai dari \\frac{1}{2} + \\sqrt{3} dengan sudut 60^\\circ dan kecepatan 3 \\times 10^{-5} m/s untuk \\ce{H2SO4} adalah...';
    const proseRes = renderWithPipeline(inProse);
    const mathContents = proseRes.segments
      .filter((s) => s.type === 'inline')
      .map((s) => s.content);

    assert.ok(mathContents.includes('\\frac{1}{2} + \\sqrt{3}'));
    assert.ok(mathContents.includes('60^\\circ'));
    assert.ok(mathContents.includes('3 \\times 10^{-5}'));
    assert.ok(mathContents.includes('\\ce{H2SO4}'));
    assert.equal(proseRes.renderedMath.length, mathContents.length);
  });
});

describe('KaTeX sanitization, mhchem chemistry, macros, and error recovery', () => {
  it('escapes bare % inside math expressions and \\text{...}', () => {
    const input = 'Peluang sebesar $\\frac{25%}{100%} = 25%$ atau $\\text{diskon 50%}$.';
    const { renderedMath } = renderWithPipeline(input);
    assert.equal(renderedMath.length, 2);
    assert.ok(renderedMath[0].includes('%'));
    assert.ok(renderedMath[1].includes('50%'));
  });

  it('renders mhchem chemistry (\\ce) and physical units (\\pu) cleanly', () => {
    const input = 'Reaksi: $\\ce{CH3COOH + NaOH -> CH3COONa + H2O}$ dengan $g = \\pu{9.8 m/s^2}$.';
    const { renderedMath } = renderWithPipeline(input);
    assert.equal(renderedMath.length, 2);
  });

  it('handles display-only environments inside inline $...$, eqnarray, multline, and \\label', () => {
    const cases = [
      '$\\begin{align}a &= b \\\\ c &= d\\end{align}$',
      '$$\\begin{eqnarray}x &=& 1 \\\\ y &=& 2\\end{eqnarray}$$',
      '$$\\begin{multline}a + b \\\\ + c\\end{multline}$$',
      '$$\\label{eq:1} x^2 + y^2 = r^2 \\nonumber$$',
    ];

    for (const c of cases) {
      const { renderedMath } = renderWithPipeline(c);
      assert.equal(renderedMath.length, 1, `Failed to render: ${c}`);
    }
  });

  it('supports Indonesian math macros and Unicode math normalization without breaking \\text', () => {
    const input =
      'Hitung $\\cosec(30°) + \\arcsec(2) + \\abs{-5} + \\norm{v} + \\mathbbm{1}_{\\Q}$ untuk $2 × 3 − 1 ≤ x²$ dengan $\\text{luas 10 cm²}$.';
    const { renderedMath } = renderWithPipeline(input);
    assert.equal(renderedMath.length, 3);
  });

  it('recovers from structural AI mistakes (unmatched \\left/\\right, missing delimiter, unclosed brace)', () => {
    const brokenCases = [
      '$\\left(\\frac{1}{2})$',
      '$\\left(\\frac{1}{2}\\right$',
      '$\\frac{1}{2 + x$',
      '$\\text{luas cm^2}$',
      '$x = 1 \\tag{1}$',
    ];

    for (const c of brokenCases) {
      const { renderedMath } = renderWithPipeline(c);
      assert.equal(renderedMath.length, 1, `Failed to recover: ${c}`);
    }
  });

  it('repairs JSON-corrupted \\n inside math such as \\neq', () => {
    const input = 'Jika $x \neq 0$ maka valid.';
    const { renderedMath } = renderWithPipeline(input);
    assert.equal(renderedMath.length, 1);
  });
});
