export type Box2D = [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000

export interface PixelRect {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
}

const MIN_NORMALIZED_SPAN = 20; // 2% of page width/height
const MIN_CROP_PIXELS = 16;

/**
 * Parses and normalizes a Gemini `box_2d` array into `[ymin, xmin, ymax, xmax]`
 * on the standard `0..1000` integer scale.
 * - Auto-scales `[0..1]` float boxes to `0..1000`.
 * - Auto-repairs inverted `ymin > ymax` or `xmin > xmax`.
 * - Rejects malformed or degenerate tiny boxes (< 2% width or height).
 */
export function parseAndNormalizeBox2D(raw: unknown): Box2D | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;

  const floats = raw.map((v) => (typeof v === 'number' ? v : Number.NaN));
  if (floats.some((n) => !Number.isFinite(n))) return null;

  const minVal = Math.min(...floats);
  const maxVal = Math.max(...floats);

  // Some model responses emit normalized [0..1] floats instead of [0..1000].
  const isUnitScale =
    minVal >= 0 &&
    maxVal <= 1 &&
    maxVal > 0 &&
    floats.some((n) => !Number.isInteger(n));

  const scaled = floats.map((n) => Math.round(isUnitScale ? n * 1000 : n));

  const y1 = Math.max(0, Math.min(1000, scaled[0]));
  const x1 = Math.max(0, Math.min(1000, scaled[1]));
  const y2 = Math.max(0, Math.min(1000, scaled[2]));
  const x2 = Math.max(0, Math.min(1000, scaled[3]));

  const ymin = Math.min(y1, y2);
  const ymax = Math.max(y1, y2);
  const xmin = Math.min(x1, x2);
  const xmax = Math.max(x1, x2);

  if (ymax - ymin < MIN_NORMALIZED_SPAN || xmax - xmin < MIN_NORMALIZED_SPAN) {
    return null;
  }

  return [ymin, xmin, ymax, xmax];
}

/**
 * Resolves a model-reported 1-based page number from a PDF slice into the
 * absolute 1-based page number in the original PDF.
 * Guards against double-offsetting when a model reports the original page
 * number (e.g. page 14 for a slice covering pages 13..24) instead of the
 * slice-local page index (2).
 */
export function resolveSliceAbsolutePage(
  reportedPage: number,
  sliceStartPage: number,
  sliceEndPage: number,
  totalPages: number
): number | null {
  if (!Number.isInteger(reportedPage) || reportedPage < 1) return null;

  const slicePageCount = Math.max(1, sliceEndPage - sliceStartPage + 1);

  if (sliceStartPage <= 1) {
    return reportedPage <= totalPages ? reportedPage : null;
  }

  // Standard expected case: 1-based index within the attached slice PDF.
  if (reportedPage <= slicePageCount) {
    const abs = reportedPage + (sliceStartPage - 1);
    return abs <= totalPages ? abs : null;
  }

  // Defensive case: model already reported the absolute page number in this slice.
  if (reportedPage >= sliceStartPage && reportedPage <= sliceEndPage) {
    return reportedPage <= totalPages ? reportedPage : null;
  }

  // Last-resort valid page within document bounds.
  if (reportedPage <= totalPages) {
    return reportedPage;
  }

  return null;
}

/**
 * Computes Intersection-over-Union (0..1) between two normalized `[ymin, xmin, ymax, xmax]` boxes.
 */
export function computeBoxIoU(a: Box2D, b: Box2D): number {
  const interYMin = Math.max(a[0], b[0]);
  const interXMin = Math.max(a[1], b[1]);
  const interYMax = Math.min(a[2], b[2]);
  const interXMax = Math.min(a[3], b[3]);

  const interH = Math.max(0, interYMax - interYMin);
  const interW = Math.max(0, interXMax - interXMin);
  const interArea = interH * interW;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

/**
 * Picks a crisp PDF rendering scale that targets ~2100px on the long edge,
 * clamped to [1.5, 2.5] and bounded so huge pages never exceed safe canvas memory.
 */
export function computeAdaptivePdfScale(
  pageWidthPt: number,
  pageHeightPt: number
): number {
  const longEdge = Math.max(pageWidthPt, pageHeightPt, 1);
  let scale = 2100 / longEdge;
  scale = Math.max(1.5, Math.min(2.5, scale));

  // Cap total rendered pixels at ~12 MP so odd giant pages don't OOM mobile browsers.
  const maxPixels = 12_000_000;
  const estPixels = pageWidthPt * scale * (pageHeightPt * scale);
  if (estPixels > maxPixels) {
    scale = Math.sqrt(maxPixels / Math.max(1, pageWidthPt * pageHeightPt));
  }
  return Math.max(1.0, scale);
}

// ============================================================================
// Pixel-Aware Smart Snapping (Anti-Clipping + Whitespace Trim + Clean Margin)
// ============================================================================

interface BackgroundEstimate {
  r: number;
  g: number;
  b: number;
  spread: number;
  uniformRatio: number;
}

function medianOfSorted(sorted: number[]): number {
  if (sorted.length === 0) return 255;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) * 0.5;
}

function estimateLocalBackground(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  sx: number,
  sy: number,
  ex: number,
  ey: number
): BackgroundEstimate {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const samplePixel = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(imgW - 1, x));
    const cy = Math.max(0, Math.min(imgH - 1, y));
    const idx = (cy * imgW + cx) * 4;
    rs.push(rgba[idx]);
    gs.push(rgba[idx + 1]);
    bs.push(rgba[idx + 2]);
  };

  // Sample a ring just outside the crop box (and page margin fallback)
  const ringPad = Math.max(4, Math.round(Math.min(imgW, imgH) * 0.01));
  const rx0 = Math.max(0, sx - ringPad);
  const ry0 = Math.max(0, sy - ringPad);
  const rx1 = Math.min(imgW - 1, ex + ringPad);
  const ry1 = Math.min(imgH - 1, ey + ringPad);

  const stepX = Math.max(1, Math.floor((rx1 - rx0) / 48));
  const stepY = Math.max(1, Math.floor((ry1 - ry0) / 48));

  for (let x = rx0; x <= rx1; x += stepX) {
    samplePixel(x, ry0);
    samplePixel(x, ry1);
  }
  for (let y = ry0; y <= ry1; y += stepY) {
    samplePixel(rx0, y);
    samplePixel(rx1, y);
  }

  // Also add sparse page border samples to anchor paper tone
  const pStepX = Math.max(1, Math.floor(imgW / 24));
  const pStepY = Math.max(1, Math.floor(imgH / 24));
  for (let x = 0; x < imgW; x += pStepX) {
    samplePixel(x, 2);
    samplePixel(x, imgH - 3);
  }
  for (let y = 0; y < imgH; y += pStepY) {
    samplePixel(2, y);
    samplePixel(imgW - 3, y);
  }

  const rSorted = [...rs].sort((a, b) => a - b);
  const gSorted = [...gs].sort((a, b) => a - b);
  const bSorted = [...bs].sort((a, b) => a - b);

  // Use 70th percentile for paper-like brightness bias when light background has some dark text nearby
  const pIdx = Math.min(rs.length - 1, Math.floor(rs.length * 0.65));
  const medR = rSorted.length > 0 ? rSorted[pIdx] : 255;
  const medG = gSorted.length > 0 ? gSorted[pIdx] : 255;
  const medB = bSorted.length > 0 ? bSorted[pIdx] : 255;

  // Measure spread & uniformity relative to estimated background
  const dists: number[] = [];
  let uniformCount = 0;
  for (let i = 0; i < rs.length; i++) {
    const dr = rs[i] - medR;
    const dg = gs[i] - medG;
    const db = bs[i] - medB;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    dists.push(dist);
    if (dist <= 32) uniformCount++;
  }
  dists.sort((a, b) => a - b);
  const spread = medianOfSorted(dists);
  const uniformRatio = rs.length > 0 ? uniformCount / rs.length : 0;

  return { r: medR, g: medG, b: medB, spread, uniformRatio };
}

function makeInkChecker(
  rgba: Uint8ClampedArray,
  imgW: number,
  bg: BackgroundEstimate
): (x: number, y: number) => boolean {
  // Adaptive Euclidean RGB distance threshold (handles crisp PDFs & slightly grainy phone photos)
  const threshold = Math.max(26, Math.min(58, bg.spread * 2.8 + 24));
  const thresholdSq = threshold * threshold;
  const { r: br, g: bgG, b: bb } = bg;

  return (x: number, y: number): boolean => {
    const idx = (y * imgW + x) * 4;
    const a = rgba[idx + 3];
    if (a < 20) return false;
    const dr = rgba[idx] - br;
    const dg = rgba[idx + 1] - bgG;
    const db = rgba[idx + 2] - bb;
    return dr * dr + dg * dg + db * db > thresholdSq;
  };
}

/**
 * Expands a single side outward ONLY along foreground ink connected to ink
 * already touching the edge (bridging small anti-alias/stroke gaps).
 * Rescues clipped diagram curves, arrowheads, and axis/vertex labels without
 * pulling in unrelated paragraphs of surrounding exam text.
 */
function expandSlicedSide(
  isInk: (x: number, y: number) => boolean,
  imgW: number,
  imgH: number,
  rect: PixelRect,
  side: 'top' | 'bottom' | 'left' | 'right'
): number {
  const isVertical = side === 'top' || side === 'bottom';
  const spanStart = isVertical ? rect.sx : rect.sy;
  const spanEnd = isVertical ? rect.ex : rect.ey;
  const spanLen = spanEnd - spanStart;
  if (spanLen < 4) return isVertical ? (side === 'top' ? rect.sy : rect.ey) : side === 'left' ? rect.sx : rect.ex;

  const pageDim = isVertical ? imgH : imgW;
  const boxDim = isVertical ? rect.ey - rect.sy : rect.ex - rect.sx;
  const maxExpand = Math.max(
    8,
    Math.min(Math.round(pageDim * 0.038), Math.round(boxDim * 0.42), 90)
  );

  // Lateral dilation radius (bridges diagonal strokes & tiny inter-character spacing in labels like "10 cm")
  const LATERAL_BRIDGE = 5;
  // Consecutive blank lines needed to conclude the clipped element has ended
  const GUTTER_STOP = 4;

  // Build active mask along the boundary (check 2px border strip right on the edge)
  const active = new Uint8Array(spanLen);
  let activeCount = 0;

  const sampleAt = (primary: number, lateralOffset: number): boolean => {
    const lat = spanStart + lateralOffset;
    if (isVertical) {
      if (primary < 0 || primary >= imgH || lat < 0 || lat >= imgW) return false;
      return isInk(lat, primary);
    }
    if (primary < 0 || primary >= imgW || lat < 0 || lat >= imgH) return false;
    return isInk(primary, lat);
  };

  const edgePos =
    side === 'top'
      ? rect.sy
      : side === 'bottom'
        ? rect.ey - 1
        : side === 'left'
          ? rect.sx
          : rect.ex - 1;
  const inwardDir = side === 'top' || side === 'left' ? 1 : -1;
  const outwardDir = -inwardDir;

  for (let i = 0; i < spanLen; i++) {
    if (
      sampleAt(edgePos, i) ||
      sampleAt(edgePos + inwardDir, i)
    ) {
      active[i] = 1;
      activeCount++;
    }
  }

  // Edge already lands in clean whitespace -> no expansion needed!
  if (activeCount === 0) {
    return side === 'top'
      ? rect.sy
      : side === 'bottom'
        ? rect.ey
        : side === 'left'
          ? rect.sx
          : rect.ex;
  }

  // Guard: if the edge is a solid wall (>88% ink) we allow only tight rescue so we don't chase page borders
  const effectiveMaxExpand =
    activeCount / spanLen > 0.88 ? Math.min(maxExpand, 18) : maxExpand;

  let lastInkStep = 0;
  let consecutiveBlank = 0;
  let prevActive = active;

  for (let step = 1; step <= effectiveMaxExpand; step++) {
    const pos = edgePos + outwardDir * step;
    if (pos < 0 || pos >= pageDim) break;

    // Dilate previous active mask laterally by LATERAL_BRIDGE
    const dilated = new Uint8Array(spanLen);
    for (let i = 0; i < spanLen; i++) {
      if (!prevActive[i]) continue;
      const lo = Math.max(0, i - LATERAL_BRIDGE);
      const hi = Math.min(spanLen - 1, i + LATERAL_BRIDGE);
      for (let j = lo; j <= hi; j++) dilated[j] = 1;
    }

    const nextActive = new Uint8Array(spanLen);
    let hitCount = 0;
    for (let i = 0; i < spanLen; i++) {
      if (dilated[i] && sampleAt(pos, i)) {
        nextActive[i] = 1;
        hitCount++;
      }
    }

    if (hitCount > 0) {
      // Allow horizontal growth of a newly hit connected stroke (e.g., expanding to full width of a label "10 cm")
      // Flood-fill horizontally along the same scanline within +/- 16px of hit pixels
      const grown = new Uint8Array(nextActive);
      for (let i = 0; i < spanLen; i++) {
        if (!nextActive[i]) continue;
        // Scan right while connected (bridge up to 3px gap)
        let gap = 0;
        for (let r = i + 1; r < spanLen && r <= i + 20; r++) {
          if (sampleAt(pos, r)) {
            grown[r] = 1;
            gap = 0;
          } else {
            gap++;
            if (gap > 3) break;
          }
        }
        // Scan left while connected
        gap = 0;
        for (let l = i - 1; l >= 0 && l >= i - 20; l--) {
          if (sampleAt(pos, l)) {
            grown[l] = 1;
            gap = 0;
          } else {
            gap++;
            if (gap > 3) break;
          }
        }
      }

      prevActive = grown;
      lastInkStep = step;
      consecutiveBlank = 0;
    } else {
      consecutiveBlank++;
      if (consecutiveBlank >= GUTTER_STOP) break;
    }
  }

  if (side === 'top') return Math.max(0, rect.sy - lastInkStep);
  if (side === 'bottom') return Math.min(imgH, rect.ey + lastInkStep);
  if (side === 'left') return Math.max(0, rect.sx - lastInkStep);
  return Math.min(imgW, rect.ex + lastInkStep);
}

/**
 * Adds up to `desiredPad` pixels on each side while stopping `2px` before any
 * unrelated foreground ink outside the tight bounding box (prevents accidentally
 * grabbing descenders of question text sitting just above/below the diagram).
 */
function addInkSafePadding(
  isInk: (x: number, y: number) => boolean,
  imgW: number,
  imgH: number,
  tight: PixelRect,
  desiredPad: number
): PixelRect {
  const CLEARANCE = 2;

  let sy = tight.sy;
  for (let step = 1; step <= desiredPad; step++) {
    const y = tight.sy - step;
    if (y < 0) break;
    let hasInk = false;
    for (let x = tight.sx; x < tight.ex; x++) {
      if (isInk(x, y)) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      sy = Math.min(tight.sy, y + 1 + CLEARANCE);
      break;
    }
    sy = y;
  }

  let ey = tight.ey;
  for (let step = 1; step <= desiredPad; step++) {
    const y = tight.ey - 1 + step;
    if (y >= imgH) break;
    let hasInk = false;
    for (let x = tight.sx; x < tight.ex; x++) {
      if (isInk(x, y)) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      ey = Math.max(tight.ey, y - CLEARANCE);
      break;
    }
    ey = y + 1;
  }

  let sx = tight.sx;
  for (let step = 1; step <= desiredPad; step++) {
    const x = tight.sx - step;
    if (x < 0) break;
    let hasInk = false;
    for (let y = sy; y < ey; y++) {
      if (isInk(x, y)) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      sx = Math.min(tight.sx, x + 1 + CLEARANCE);
      break;
    }
    sx = x;
  }

  let ex = tight.ex;
  for (let step = 1; step <= desiredPad; step++) {
    const x = tight.ex - 1 + step;
    if (x >= imgW) break;
    let hasInk = false;
    for (let y = sy; y < ey; y++) {
      if (isInk(x, y)) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      ex = Math.max(tight.ex, x - CLEARANCE);
      break;
    }
    ex = x + 1;
  }

  return { sx, sy, ex, ey };
}

/**
 * Refines an AI-predicted `box_2d` directly against rendered page pixels:
 * 1. Detects uniform paper/page background vs busy/photographic background.
 * 2. Rescues clipped edges via localized connected-ink expansion.
 * 3. Trims excess interior whitespace around the actual diagram ink.
 * 4. Validates content (rejects blank white boxes & thin divider lines).
 * 5. Adds clean, ink-safe aesthetic padding without grabbing neighboring text.
 */
export function refinePixelCropRect(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  box2d: Box2D
): PixelRect | null {
  if (imgW < MIN_CROP_PIXELS || imgH < MIN_CROP_PIXELS) return null;

  const [ymin, xmin, ymax, xmax] = box2d;
  const initSx = Math.max(0, Math.floor((xmin / 1000) * imgW));
  const initSy = Math.max(0, Math.floor((ymin / 1000) * imgH));
  const initEx = Math.min(imgW, Math.ceil((xmax / 1000) * imgW));
  const initEy = Math.min(imgH, Math.ceil((ymax / 1000) * imgH));

  if (initEx - initSx < MIN_CROP_PIXELS || initEy - initSy < MIN_CROP_PIXELS) {
    return null;
  }

  const bg = estimateLocalBackground(rgba, imgW, imgH, initSx, initSy, initEx, initEy);

  // If the surrounding background is busy/non-uniform (e.g. photo of a dark/colored slide),
  // skip ink-snapping and apply a safe conservative 1.5% margin directly.
  if (bg.uniformRatio < 0.55) {
    const padX = Math.round(imgW * 0.015);
    const padY = Math.round(imgH * 0.015);
    const sx = Math.max(0, initSx - padX);
    const sy = Math.max(0, initSy - padY);
    const ex = Math.min(imgW, initEx + padX);
    const ey = Math.min(imgH, initEy + padY);
    if (ex - sx < MIN_CROP_PIXELS || ey - sy < MIN_CROP_PIXELS) return null;
    return { sx, sy, ex, ey };
  }

  const isInk = makeInkChecker(rgba, imgW, bg);

  // Step 1: Anti-clipping connected-ink expansion on sliced borders
  const baseRect: PixelRect = { sx: initSx, sy: initSy, ex: initEx, ey: initEy };
  const expanded: PixelRect = {
    sy: expandSlicedSide(isInk, imgW, imgH, baseRect, 'top'),
    ey: expandSlicedSide(isInk, imgW, imgH, baseRect, 'bottom'),
    sx: expandSlicedSide(isInk, imgW, imgH, baseRect, 'left'),
    ex: expandSlicedSide(isInk, imgW, imgH, baseRect, 'right'),
  };

  // Step 2: Trim excess interior whitespace & measure ink density (ignoring 1px dust)
  const expW = expanded.ex - expanded.sx;
  const expH = expanded.ey - expanded.sy;
  const minLineHits = expW * expH > 10_000 ? 2 : 1;

  const colHits = new Uint32Array(expW);
  let tightSy = -1;
  let tightEy = -1;
  let totalInkPixels = 0;

  for (let y = expanded.sy; y < expanded.ey; y++) {
    let rowHits = 0;
    for (let x = expanded.sx; x < expanded.ex; x++) {
      if (isInk(x, y)) {
        rowHits++;
        colHits[x - expanded.sx]++;
      }
    }
    if (rowHits >= minLineHits) {
      totalInkPixels += rowHits;
      if (tightSy === -1) tightSy = y;
      tightEy = y + 1;
    }
  }

  let tightSx = -1;
  let tightEx = -1;
  for (let i = 0; i < expW; i++) {
    if (colHits[i] >= minLineHits) {
      if (tightSx === -1) tightSx = expanded.sx + i;
      tightEx = expanded.sx + i + 1;
    }
  }
  if (tightSx === -1) {
    for (let i = 0; i < expW; i++) {
      if (colHits[i] > 0) {
        if (tightSx === -1) tightSx = expanded.sx + i;
        tightEx = expanded.sx + i + 1;
      }
    }
  }

  // Reject blank/empty crops
  if (tightSy === -1 || tightEy <= tightSy || tightEx <= tightSx) {
    return null;
  }

  const tightW = tightEx - tightSx;
  const tightH = tightEy - tightSy;
  const tightArea = tightW * tightH;

  if (tightW < 14 || tightH < 14) return null;
  if (totalInkPixels < 12 || totalInkPixels / Math.max(1, tightArea) < 0.0008) {
    return null;
  }

  // Reject horizontal/vertical divider line slivers
  const aspect = Math.max(tightW / tightH, tightH / tightW);
  if (aspect > 18 && Math.min(tightW, tightH) < 28) {
    return null;
  }

  // Step 3: Clean aesthetic whitespace padding that stops before unrelated ink
  const desiredPad = Math.max(
    10,
    Math.min(24, Math.round(Math.max(tightW, tightH) * 0.025))
  );

  const padded = addInkSafePadding(
    isInk,
    imgW,
    imgH,
    { sx: tightSx, sy: tightSy, ex: tightEx, ey: tightEy },
    desiredPad
  );

  if (padded.ex - padded.sx < MIN_CROP_PIXELS || padded.ey - padded.sy < MIN_CROP_PIXELS) {
    return null;
  }

  return padded;
}
