import mammoth from 'mammoth';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  detectImageMimeFromMagicBytes,
  hasZipMagicBytes,
  uploadQuestionImage,
} from '@/lib/server/storage';

const MAX_DOCX_IMAGES = 40;
const MAX_SINGLE_DOCX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB per image
const MAX_TOTAL_DOCX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB total decompressed media
const MAX_DOCX_TEXT_CHARS = 200_000;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) ? String.fromCharCode(num) : '';
    });
}

function htmlToStructuredText(html: string): string {
  return decodeHtmlEntities(
    html
      // Preserve image placeholder markers emitted by our convertImage handler
      .replace(
        /<img[^>]*data-jadikuis-url="([^"]+)"[^>]*\/?>/gi,
        '\n[IMAGE_URL: $1]\n'
      )
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|tr|li|blockquote)>/gi, '\n')
      .replace(/<\/(td|th)>/gi, ' | ')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts text from a `.docx` file while safely uploading embedded Word images
 * (`word/media/*`) to Supabase Storage (verifying magic bytes & enforcing strict
 * ZIP-decompression quotas) and returning `uploadedUrls` for rollback cleanup.
 */
export async function extractDocxWithImages(
  admin: SupabaseClient,
  userId: string,
  buffer: Buffer
): Promise<{
  text: string;
  uploadedImageCount: number;
  uploadedUrls: string[];
}> {
  if (!hasZipMagicBytes(buffer)) {
    throw new Error('Invalid DOCX archive signature.');
  }

  let uploadedImageCount = 0;
  let totalImageBytes = 0;
  const uploadedUrls: string[] = [];
  const folderPrefix = `docx/${userId}`;

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        if (
          uploadedImageCount >= MAX_DOCX_IMAGES ||
          totalImageBytes >= MAX_TOTAL_DOCX_IMAGE_BYTES
        ) {
          return { src: '' };
        }

        try {
          const imgBuffer = await image.readAsBuffer();
          if (
            !imgBuffer ||
            imgBuffer.length === 0 ||
            imgBuffer.length > MAX_SINGLE_DOCX_IMAGE_BYTES ||
            totalImageBytes + imgBuffer.length > MAX_TOTAL_DOCX_IMAGE_BYTES
          ) {
            return { src: '' };
          }

          const detectedMime = detectImageMimeFromMagicBytes(imgBuffer);
          if (!detectedMime) {
            return { src: '' };
          }

          totalImageBytes += imgBuffer.length;
          const publicUrl = await uploadQuestionImage(
            admin,
            imgBuffer,
            detectedMime,
            folderPrefix
          );
          uploadedImageCount += 1;
          uploadedUrls.push(publicUrl);
          return {
            src: publicUrl,
            'data-jadikuis-url': publicUrl,
          };
        } catch (err) {
          console.warn('[docx] Failed to upload embedded image:', err);
          return { src: '' };
        }
      }),
    }
  );

  const text = htmlToStructuredText(result.value).slice(0, MAX_DOCX_TEXT_CHARS);
  return { text, uploadedImageCount, uploadedUrls };
}
