import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
export const GEMINI_CROP_MODEL = process.env.GEMINI_CROP_MODEL || GEMINI_MODEL;

let cachedClient: GoogleGenAI | null = null;

/** Server-only Gemini client. Never import this from a Client Component. */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY environment variable.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

/**
 * Detects API errors caused by passing `mediaResolution` to a model/endpoint
 * that does not accept it, allowing callers to retry cleanly without it.
 */
export function isUnsupportedMediaResolutionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /media[_\s]?resolution/i.test(msg);
}
