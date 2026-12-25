import { randomInt } from 'crypto';

const SHARE_CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SHARE_CODE_LENGTH = 6;
export const SHARE_CODE_REGEX = /^[A-Z0-9]{6}$/;

/** Cryptographically random 6-char uppercase alphanumeric code, e.g. `A7X9K2`. */
export function generateShareCode(): string {
  let code = '';
  for (let i = 0; i < SHARE_CODE_LENGTH; i++) {
    code += SHARE_CODE_ALPHABET[randomInt(SHARE_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeShareCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase();
  return SHARE_CODE_REGEX.test(code) ? code : null;
}
