'use client';

import type { OptionKey, PendingImageCrop, Question } from '@/types/examify';
import {
  computeAdaptivePdfScale,
  parseAndNormalizeBox2D,
  refinePixelCropRect,
  type Box2D,
} from '@/lib/crop-geometry';

export interface CroppedImagePayload {
  questionNumber: number;
  target: 'question' | OptionKey;
  blob: Blob;
}

export interface CropPipelineOptions {
  questions?: Question[];
  onProgress?: (message: string) => void;
}

type RefineStatus = 'found' | 'not_a_diagram' | 'wrong_page';

interface RefinedCropEntry {
  status: RefineStatus;
  box_2d: Box2D | null;
}

const PREVIEW_MAX_EDGE = 1536;
const PAGE_REFINE_CONCURRENCY = 3;
const MAX_RECOVERY_PAGES = 4;

function makeCropId(crop: PendingImageCrop): string {
  return `${crop.questionNumber}:${crop.target}`;
}

function canvasToOptimizedBlob(
  canvas: HTMLCanvasElement
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve(webpBlob);
          return;
        }
        canvas.toBlob((pngBlob) => resolve(pngBlob), 'image/png');
      },
      'image/webp',
      0.88
    );
  });
}

/**
 * Produces a compact, aspect-ratio-preserving JPEG preview of a rendered page canvas
 * for the server-side high-resolution AI crop refinement pass.
 */
function canvasToPreviewJpeg(
  source: HTMLCanvasElement
): Promise<Blob | null> {
  const srcW = source.width;
  const srcH = source.height;
  const longEdge = Math.max(srcW, srcH);
  const scale = longEdge > PREVIEW_MAX_EDGE ? PREVIEW_MAX_EDGE / longEdge : 1;

  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = targetW;
  previewCanvas.height = targetH;
  const ctx = previewCanvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);

  return new Promise((resolve) => {
    previewCanvas.toBlob(
      (blob) => {
        previewCanvas.width = 0;
        previewCanvas.height = 0;
        resolve(blob);
      },
      'image/jpeg',
      0.88
    );
  });
}

async function refinePageCropsViaApi(
  pageCanvas: HTMLCanvasElement,
  pageCrops: PendingImageCrop[],
  questionMap: Map<number, Question>
): Promise<Map<string, RefinedCropEntry> | null> {
  if (pageCrops.length === 0) return new Map();

  try {
    const previewBlob = await canvasToPreviewJpeg(pageCanvas);
    if (!previewBlob || previewBlob.size === 0) return null;

    const targets = pageCrops.map((crop) => {
      const q = questionMap.get(crop.questionNumber);
      const optionSnippet =
        crop.target !== 'question' ? (q?.options?.[crop.target] ?? null) : null;
      return {
        id: makeCropId(crop),
        questionNumber: crop.questionNumber,
        target: crop.target,
        questionSnippet: (q?.question_text ?? '').slice(0, 320),
        ...(optionSnippet ? { optionSnippet: optionSnippet.slice(0, 140) } : {}),
        initialBox: crop.box_2d,
      };
    });

    const formData = new FormData();
    formData.append('pageImage', previewBlob, 'page.jpg');
    formData.append('targets', JSON.stringify(targets));

    const res = await fetch('/api/tryout/refine-crops', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.results)) return null;

    const map = new Map<string, RefinedCropEntry>();
    for (const item of data.results) {
      if (!item || typeof item.id !== 'string') continue;
      if (
        item.status !== 'found' &&
        item.status !== 'not_a_diagram' &&
        item.status !== 'wrong_page'
      ) {
        continue;
      }
      const box =
        item.status === 'found' ? parseAndNormalizeBox2D(item.box_2d) : null;
      if (item.status === 'found' && !box) continue;
      map.set(item.id, { status: item.status, box_2d: box });
    }
    return map;
  } catch (err) {
    console.warn('[crop] Server visual crop refinement skipped:', err);
    return null;
  }
}

async function cropBoxesFromCanvas(
  source: HTMLCanvasElement,
  items: Array<{ crop: PendingImageCrop; box: Box2D }>
): Promise<CroppedImagePayload[]> {
  if (items.length === 0) return [];
  const srcCtx = source.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return [];

  const srcW = source.width;
  const srcH = source.height;
  const imageData = srcCtx.getImageData(0, 0, srcW, srcH);
  const rgba = imageData.data;

  // Reuse encoded blob when multiple questions share the exact same diagram rect
  const blobCache = new Map<string, Blob>();
  const results: CroppedImagePayload[] = [];

  for (const { crop, box } of items) {
    const rect = refinePixelCropRect(rgba, srcW, srcH, box);
    if (!rect) continue;

    const cropW = rect.ex - rect.sx;
    const cropH = rect.ey - rect.sy;
    const cacheKey = `${rect.sx},${rect.sy},${rect.ex},${rect.ey}`;
    const cachedBlob = blobCache.get(cacheKey);

    if (cachedBlob) {
      results.push({
        questionNumber: crop.questionNumber,
        target: crop.target,
        blob: cachedBlob,
      });
      continue;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = cropW;
    outCanvas.height = cropH;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cropW, cropH);
    ctx.drawImage(source, rect.sx, rect.sy, cropW, cropH, 0, 0, cropW, cropH);

    const blob = await canvasToOptimizedBlob(outCanvas);
    outCanvas.width = 0;
    outCanvas.height = 0;

    if (blob) {
      blobCache.set(cacheKey, blob);
      results.push({
        questionNumber: crop.questionNumber,
        target: crop.target,
        blob,
      });
    }
  }

  return results;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  async function runner() {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runner()
  );
  await Promise.all(workers);
}

async function decodeUprightBitmap(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return createImageBitmap(file);
  }
}

async function cropFromImageFile(
  file: File,
  crops: PendingImageCrop[],
  questionMap: Map<number, Question>,
  onProgress?: (message: string) => void
): Promise<CroppedImagePayload[]> {
  const bitmap = await decodeUprightBitmap(file);
  const srcCanvas = document.createElement('canvas');
  try {
    srcCanvas.width = bitmap.width;
    srcCanvas.height = bitmap.height;
    const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, srcCanvas.width, srcCanvas.height);
    ctx.drawImage(bitmap, 0, 0);

    onProgress?.(
      `Menyempurnakan posisi crop ${crops.length} gambar diagram...`
    );
    const refined = await refinePageCropsViaApi(srcCanvas, crops, questionMap);

    const resolvedItems: Array<{ crop: PendingImageCrop; box: Box2D }> = [];
    for (const crop of crops) {
      const entry = refined?.get(makeCropId(crop));
      if (entry) {
        if (entry.status === 'found' && entry.box_2d) {
          resolvedItems.push({ crop, box: entry.box_2d });
        }
        // Skip 'not_a_diagram' and 'wrong_page'
      } else {
        // Fallback to Stage 1 box if refinement failed or omitted this item
        resolvedItems.push({ crop, box: crop.box_2d });
      }
    }

    onProgress?.(
      `Memotong & merapikan ${resolvedItems.length} gambar diagram...`
    );
    return await cropBoxesFromCanvas(srcCanvas, resolvedItems);
  } finally {
    bitmap.close();
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

async function cropFromPdfFile(
  file: File,
  crops: PendingImageCrop[],
  questionMap: Map<number, Question>,
  onProgress?: (message: string) => void
): Promise<CroppedImagePayload[]> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdfDoc = await loadingTask.promise;

  // Group crops by 1-based page number so each page is rendered & refined at most once.
  const byPage = new Map<number, PendingImageCrop[]>();
  for (const crop of crops) {
    const safePage = Math.max(1, Math.min(pdfDoc.numPages, crop.page));
    const list = byPage.get(safePage) ?? [];
    list.push({ ...crop, page: safePage });
    byPage.set(safePage, list);
  }

  const results: CroppedImagePayload[] = [];
  const wrongPageItems: Array<{
    crop: PendingImageCrop;
    triedPages: Set<number>;
  }> = [];

  const renderPageToCanvas = async (
    pageNumber: number
  ): Promise<HTMLCanvasElement | null> => {
    const page = await pdfDoc.getPage(pageNumber);
    try {
      const baseViewport = page.getViewport({ scale: 1.0 });
      const scale = computeAdaptivePdfScale(
        baseViewport.width,
        baseViewport.height
      );
      const viewport = page.getViewport({ scale });

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.ceil(viewport.width);
      pageCanvas.height = Math.ceil(viewport.height);
      const ctx = pageCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas: pageCanvas,
      }).promise;

      return pageCanvas;
    } finally {
      page.cleanup();
    }
  };

  onProgress?.(
    `Menyempurnakan posisi crop ${crops.length} gambar diagram...`
  );

  // Process pages sequentially for pdf.js render safety, while refining API calls in parallel batches
  const pageEntries = [...byPage.entries()];
  const processPage = async (
    pageNumber: number,
    pageCrops: PendingImageCrop[],
    isRecoveryPass: boolean
  ) => {
    const pageCanvas = await renderPageToCanvas(pageNumber);
    if (!pageCanvas) return;

    try {
      const refined = await refinePageCropsViaApi(
        pageCanvas,
        pageCrops,
        questionMap
      );

      const resolvedItems: Array<{ crop: PendingImageCrop; box: Box2D }> = [];
      for (const crop of pageCrops) {
        const entry = refined?.get(makeCropId(crop));
        if (entry) {
          if (entry.status === 'found' && entry.box_2d) {
            resolvedItems.push({ crop, box: entry.box_2d });
          } else if (entry.status === 'wrong_page' && !isRecoveryPass) {
            wrongPageItems.push({
              crop,
              triedPages: new Set([pageNumber]),
            });
          }
          // Skip 'not_a_diagram' (and unresolved 'wrong_page' on recovery pass)
        } else if (!isRecoveryPass) {
          // Graceful fallback to Stage 1 box if refinement endpoint failed
          resolvedItems.push({ crop, box: crop.box_2d });
        }
      }

      if (resolvedItems.length > 0) {
        const cropped = await cropBoxesFromCanvas(pageCanvas, resolvedItems);
        results.push(...cropped);
      }
    } finally {
      pageCanvas.width = 0;
      pageCanvas.height = 0;
    }
  };

  await runWithConcurrency(
    pageEntries,
    PAGE_REFINE_CONCURRENCY,
    async ([pageNumber, pageCrops]) => {
      await processPage(pageNumber, pageCrops, false);
    }
  );

  // Wrong-page recovery pass (handles cover-page ±1 PDF page shifts cleanly)
  if (wrongPageItems.length > 0 && pdfDoc.numPages > 1) {
    const recoveryByPage = new Map<number, PendingImageCrop[]>();
    for (const item of wrongPageItems) {
      // Check page + 1 first (most common due to unnumbered cover page), then page - 1
      const candidates = [item.crop.page + 1, item.crop.page - 1].filter(
        (p) => p >= 1 && p <= pdfDoc.numPages && !item.triedPages.has(p)
      );
      for (const candidatePage of candidates) {
        if (
          !recoveryByPage.has(candidatePage) &&
          recoveryByPage.size >= MAX_RECOVERY_PAGES
        ) {
          continue;
        }
        const list = recoveryByPage.get(candidatePage) ?? [];
        list.push({ ...item.crop, page: candidatePage });
        recoveryByPage.set(candidatePage, list);
      }
    }

    const foundIds = new Set(
      results.map((r) => `${r.questionNumber}:${r.target}`)
    );

    for (const [candidatePage, candidateCrops] of recoveryByPage) {
      const remaining = candidateCrops.filter(
        (c) => !foundIds.has(makeCropId(c))
      );
      if (remaining.length === 0) continue;

      await processPage(candidatePage, remaining, true);
      for (const r of results) {
        foundIds.add(`${r.questionNumber}:${r.target}`);
      }
    }
  }

  await loadingTask.destroy();
  return results;
}

/**
 * Renders only the needed pages of a PDF (or loads an uploaded image upright) in the browser,
 * refines each bounding box via high-resolution visual AI verification + pixel-aware snapping,
 * and returns crisp WebP/PNG blobs ready for upload.
 */
export async function cropPendingImagesFromFile(
  file: File,
  crops: PendingImageCrop[],
  options?: CropPipelineOptions
): Promise<CroppedImagePayload[]> {
  if (crops.length === 0) return [];
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  const questionMap = new Map<number, Question>(
    (options?.questions ?? []).map((q) => [q.number, q])
  );

  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return cropFromPdfFile(file, crops, questionMap, options?.onProgress);
  }
  if (
    mime.startsWith('image/') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png') ||
    name.endsWith('.webp')
  ) {
    return cropFromImageFile(file, crops, questionMap, options?.onProgress);
  }
  return [];
}
