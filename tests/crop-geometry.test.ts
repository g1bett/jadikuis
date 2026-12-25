import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdaptivePdfScale,
  computeBoxIoU,
  parseAndNormalizeBox2D,
  refinePixelCropRect,
  resolveSliceAbsolutePage,
} from '../lib/crop-geometry';
import { normalizeCropRefineResponse } from '../lib/server/crop-refine-ai';
import { normalizeTryoutPayload } from '../lib/server/tryout-ai';

function createBlankPage(
  w: number,
  h: number,
  r = 255,
  g = 255,
  b = 255
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function fillRect(
  buf: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r = 20,
  g = 20,
  b = 20
) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * imgW + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
}

describe('Bounding box normalization & PDF slice page mapping', () => {
  it('parses standard 0..1000 boxes, auto-scales 0..1 floats, repairs inverted edges, and rejects slivers', () => {
    assert.deepEqual(parseAndNormalizeBox2D([100, 200, 450, 750]), [
      100, 200, 450, 750,
    ]);
    assert.deepEqual(parseAndNormalizeBox2D([0.15, 0.2, 0.45, 0.8]), [
      150, 200, 450, 800,
    ]);
    // Inverted ymin/ymax & xmin/xmax
    assert.deepEqual(parseAndNormalizeBox2D([600, 800, 200, 100]), [
      200, 100, 600, 800,
    ]);
    // Clamped out-of-range
    assert.deepEqual(parseAndNormalizeBox2D([-20, -10, 1050, 500]), [
      0, 0, 1000, 500,
    ]);
    // Too small (< 20 span)
    assert.equal(parseAndNormalizeBox2D([100, 100, 110, 500]), null);
    assert.equal(parseAndNormalizeBox2D([100, 100, 500, 115]), null);
  });

  it('resolves slice-local and already-absolute page numbers without double-offsetting', () => {
    // Single slice PDF (pages 1..10)
    assert.equal(resolveSliceAbsolutePage(4, 1, 10, 10), 4);
    assert.equal(resolveSliceAbsolutePage(11, 1, 10, 10), null);

    // Slice 2 covering original pages 13..24 of a 30-page PDF
    // Normal slice-local page 2 -> original page 14
    assert.equal(resolveSliceAbsolutePage(2, 13, 24, 30), 14);
    // Model accidentally reported original page 14 -> stays 14 (NOT 26!)
    assert.equal(resolveSliceAbsolutePage(14, 13, 24, 30), 14);
    assert.equal(resolveSliceAbsolutePage(24, 13, 24, 30), 24);
    assert.equal(resolveSliceAbsolutePage(35, 13, 24, 30), null);
  });

  it('computes accurate IoU and adaptive PDF render scale', () => {
    assert.equal(
      computeBoxIoU([100, 100, 300, 300], [100, 100, 300, 300]),
      1
    );
    assert.equal(computeBoxIoU([0, 0, 100, 100], [200, 200, 300, 300]), 0);

    // Standard A4 portrait (595 x 842 pt) -> ~2.5x
    const a4Scale = computeAdaptivePdfScale(595, 842);
    assert.ok(a4Scale >= 2.0 && a4Scale <= 2.5);

    // Huge poster PDF (3000 x 4000 pt) -> down-clamped safely
    const hugeScale = computeAdaptivePdfScale(3000, 4000);
    assert.ok(hugeScale <= 1.5);
  });

  it('preserves diagram_bbox even when question_text also includes a Markdown table (SNBT P/Q)', () => {
    const payload = normalizeTryoutPayload({
      suggested_title: 'Latihan SNBT Kuantitatif',
      questions: [
        {
          number: 1,
          type: 'single_choice',
          question_text:
            'Perhatikan segitiga ABC berikut.\n\n| $P$ | $Q$ |\n| :---: | :---: |\n| Luas $\\triangle ABC$ | $24$ |',
          image_url: null,
          diagram_bbox: { page: 1, box_2d: [120, 150, 380, 620] },
          options: { A: '$P > Q$', B: '$Q > P$', C: '$P = Q$', D: 'Tidak cukup' },
          option_images: null,
          option_bboxes: null,
          sub_questions: null,
          file_answer_single: null,
          file_answer_multiple: null,
        },
      ],
    });

    assert.equal(payload.questions.length, 1);
    assert.equal(payload.pendingCrops?.length, 1);
    assert.deepEqual(payload.pendingCrops?.[0].box_2d, [120, 150, 380, 620]);
  });

  it('normalizes refine-crops structured response safely', () => {
    const validIds = new Set(['1:question', '2:question', '2:A']);
    const normalized = normalizeCropRefineResponse(
      {
        results: [
          { id: '1:question', status: 'found', box_2d: [0.1, 0.2, 0.4, 0.6] },
          { id: '2:question', status: 'not_a_diagram', box_2d: null },
          { id: '2:A', status: 'wrong_page', box_2d: null },
          { id: '99:question', status: 'found', box_2d: [100, 100, 300, 300] },
        ],
      },
      validIds
    );

    assert.equal(normalized.length, 3);
    assert.deepEqual(normalized[0], {
      id: '1:question',
      status: 'found',
      box_2d: [100, 200, 400, 600],
    });
    assert.deepEqual(normalized[1], {
      id: '2:question',
      status: 'not_a_diagram',
      box_2d: null,
    });
    assert.deepEqual(normalized[2], {
      id: '2:A',
      status: 'wrong_page',
      box_2d: null,
    });
  });
});

describe('Pixel-aware smart crop snapping (refinePixelCropRect)', () => {
  it('rescues clipped edges of a diagram without grabbing unrelated text above it', () => {
    const W = 1000;
    const H = 1000;
    const page = createBlankPage(W, H);

    // Unrelated question text line at y=160..176 spanning wide across the page
    fillRect(page, W, 80, 160, 900, 176);

    // Actual diagram box at x=250..650, y=200..440 (24px clean gap below question text)
    fillRect(page, W, 250, 200, 650, 204); // top border
    fillRect(page, W, 250, 436, 650, 440); // bottom border
    fillRect(page, W, 250, 200, 254, 440); // left border
    fillRect(page, W, 646, 200, 650, 440); // right border
    // Plus a vertex/arrow protrusion sticking slightly past AI box on top (y=188..200) and right (x=650..668)
    fillRect(page, W, 440, 188, 456, 200);
    fillRect(page, W, 650, 310, 668, 326);

    // AI box clips the top protrusion (starts at y=196) and clips the right protrusion (ends at x=654)
    const rect = refinePixelCropRect(page, W, H, [196, 240, 460, 654]);
    assert.ok(rect, 'Expected valid refined rect');

    // Must rescue top protrusion (y <= 188) and right protrusion (x >= 668)
    assert.ok(rect.sy <= 188, `Expected sy <= 188, got ${rect.sy}`);
    assert.ok(rect.ex >= 668, `Expected ex >= 668, got ${rect.ex}`);
    // Must NOT swallow the unrelated question text line ending at y=176
    assert.ok(rect.sy >= 177, `Expected sy >= 177 (clear of question text), got ${rect.sy}`);
  });

  it('trims loose empty whitespace and ignores single-pixel scanner dust', () => {
    const W = 1000;
    const H = 1000;
    const page = createBlankPage(W, H);

    // Diagram at x=300..500, y=300..450
    fillRect(page, W, 300, 300, 500, 450);
    // Single isolated dust pixel far outside at (120, 120)
    fillRect(page, W, 120, 120, 121, 121);

    // AI gives a very loose box [100, 100, 700, 700]
    const rect = refinePixelCropRect(page, W, H, [100, 100, 700, 700]);
    assert.ok(rect);

    // Should trim tightly near 300..500 / 300..450 with clean small margin (~10..24px)
    assert.ok(rect.sx >= 270 && rect.sx <= 295, `sx=${rect.sx}`);
    assert.ok(rect.sy >= 270 && rect.sy <= 295, `sy=${rect.sy}`);
    assert.ok(rect.ex >= 505 && rect.ex <= 530, `ex=${rect.ex}`);
    assert.ok(rect.ey >= 455 && rect.ey <= 480, `ey=${rect.ey}`);
  });

  it('rejects blank white boxes and thin horizontal divider lines', () => {
    const W = 1000;
    const H = 1000;
    const blankPage = createBlankPage(W, H);

    assert.equal(
      refinePixelCropRect(blankPage, W, H, [100, 100, 400, 500]),
      null
    );

    // Add just a 2px-tall horizontal page separator line
    fillRect(blankPage, W, 50, 300, 950, 302);
    assert.equal(
      refinePixelCropRect(blankPage, W, H, [280, 40, 320, 960]),
      null
    );
  });

  it('falls back gracefully on non-uniform colorful/photographic backgrounds', () => {
    const W = 500;
    const H = 500;
    const noisy = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (y * W + x) * 4;
        noisy[idx] = (x * 7 + y * 13) % 256;
        noisy[idx + 1] = (x * 19 + y * 5) % 256;
        noisy[idx + 2] = (x * 3 + y * 29) % 256;
        noisy[idx + 3] = 255;
      }
    }

    const rect = refinePixelCropRect(noisy, W, H, [200, 200, 600, 600]);
    assert.ok(rect);
    // Conservative 1.5% padding around [100, 100, 300, 300]
    assert.ok(rect.sx <= 100 && rect.sx >= 85);
    assert.ok(rect.ex >= 300 && rect.ex <= 315);
  });
});
