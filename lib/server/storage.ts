import type { SupabaseClient } from '@supabase/supabase-js';

export const QUESTION_IMAGES_BUCKET = 'question-images';
export const TRYOUT_UPLOADS_BUCKET = 'tryout-uploads';
export const AVATARS_BUCKET = 'avatars';

let bucketEnsured = false;
let uploadsBucketEnsured = false;
let avatarsBucketEnsured = false;

/**
 * Ensures the public `question-images` bucket exists in Supabase Storage.
 * Safe to call repeatedly; caches success in-process.
 */
export async function ensureQuestionImagesBucket(
  admin: SupabaseClient
): Promise<void> {
  if (bucketEnsured) return;

  const { data: existing, error: getError } = await admin.storage.getBucket(
    QUESTION_IMAGES_BUCKET
  );
  if (existing && !getError) {
    bucketEnsured = true;
    return;
  }

  const { error: createError } = await admin.storage.createBucket(
    QUESTION_IMAGES_BUCKET,
    {
      public: true,
      fileSizeLimit: 5 * 1024 * 1024, // 5 MB per cropped/embedded image
      allowedMimeTypes: [
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
      ],
    }
  );

  // Ignore "already exists" race condition
  if (
    createError &&
    !/already exists|duplicate/i.test(createError.message || '')
  ) {
    throw new Error(
      `Failed to initialize Supabase Storage bucket "${QUESTION_IMAGES_BUCKET}": ${createError.message}`
    );
  }

  bucketEnsured = true;
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  return 'png';
}

/**
 * Uploads an image buffer to Supabase Storage `question-images` and returns its public URL.
 */
export async function uploadQuestionImage(
  admin: SupabaseClient,
  buffer: Buffer,
  contentType: string,
  pathPrefix: string
): Promise<string> {
  await ensureQuestionImagesBucket(admin);

  const ext = extensionForMime(contentType);
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const storagePath = `${pathPrefix}/${uniqueName}`;

  const { error: uploadError } = await admin.storage
    .from(QUESTION_IMAGES_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
      cacheControl: '31536000',
    });

  if (uploadError) {
    throw new Error(`Storage upload failed: ${uploadError.message}`);
  }

  const { data } = admin.storage
    .from(QUESTION_IMAGES_BUCKET)
    .getPublicUrl(storagePath);

  return data.publicUrl;
}

/**
 * Ensures the private `tryout-uploads` bucket exists for direct browser-to-Supabase
 * large file uploads (bypasses Vercel/serverless 4.5 MB request body limits).
 */
export async function ensureTryoutUploadsBucket(
  admin: SupabaseClient
): Promise<void> {
  if (uploadsBucketEnsured) return;

  const { data: existing, error: getError } = await admin.storage.getBucket(
    TRYOUT_UPLOADS_BUCKET
  );
  if (existing && !getError) {
    uploadsBucketEnsured = true;
    return;
  }

  const { error: createError } = await admin.storage.createBucket(
    TRYOUT_UPLOADS_BUCKET,
    {
      public: false,
      fileSizeLimit: 5 * 1024 * 1024, // 5 MB
    }
  );

  if (
    createError &&
    !/already exists|duplicate/i.test(createError.message || '')
  ) {
    throw new Error(
      `Failed to initialize Supabase Storage bucket "${TRYOUT_UPLOADS_BUCKET}": ${createError.message}`
    );
  }

  uploadsBucketEnsured = true;
}

export async function createSignedTryoutUploadUrl(
  admin: SupabaseClient,
  userId: string,
  safeExt: string
): Promise<{ path: string; signedUrl: string; token: string }> {
  await ensureTryoutUploadsBucket(admin);

  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${safeExt}`;
  const path = `${userId}/${uniqueName}`;

  const { data, error } = await admin.storage
    .from(TRYOUT_UPLOADS_BUCKET)
    .createSignedUploadUrl(path);

  if (error || !data) {
    throw new Error(
      `Failed to create signed upload URL: ${error?.message || 'unknown error'}`
    );
  }

  return {
    path: data.path,
    signedUrl: data.signedUrl,
    token: data.token,
  };
}

export async function downloadTryoutUpload(
  admin: SupabaseClient,
  storagePath: string
): Promise<Buffer> {
  const { data, error } = await admin.storage
    .from(TRYOUT_UPLOADS_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(
      `Failed to download uploaded file: ${error?.message || 'not found'}`
    );
  }

  return Buffer.from(await data.arrayBuffer());
}

export async function deleteTryoutUpload(
  admin: SupabaseClient,
  storagePath: string
): Promise<void> {
  const { error } = await admin.storage
    .from(TRYOUT_UPLOADS_BUCKET)
    .remove([storagePath]);
  if (error) {
    console.warn('[storage] Failed to cleanup temp upload:', storagePath, error.message);
  }
}

/**
 * Ensures the public `avatars` bucket exists in Supabase Storage.
 */
export async function ensureAvatarsBucket(
  admin: SupabaseClient
): Promise<void> {
  if (avatarsBucketEnsured) return;

  const { data: existing, error: getError } = await admin.storage.getBucket(
    AVATARS_BUCKET
  );
  if (existing && !getError) {
    avatarsBucketEnsured = true;
    return;
  }

  const { error: createError } = await admin.storage.createBucket(
    AVATARS_BUCKET,
    {
      public: true,
      fileSizeLimit: 2 * 1024 * 1024, // 2 MB per avatar
      allowedMimeTypes: [
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
      ],
    }
  );

  if (
    createError &&
    !/already exists|duplicate/i.test(createError.message || '')
  ) {
    throw new Error(
      `Failed to initialize Supabase Storage bucket "${AVATARS_BUCKET}": ${createError.message}`
    );
  }

  avatarsBucketEnsured = true;
}

/**
 * Uploads a user avatar to the public `avatars` bucket and returns its public URL.
 */
export async function uploadUserAvatar(
  admin: SupabaseClient,
  userId: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  await ensureAvatarsBucket(admin);

  const ext = extensionForMime(contentType);
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const storagePath = `${userId}/${uniqueName}`;

  const { error: uploadError } = await admin.storage
    .from(AVATARS_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
      cacheControl: '31536000',
    });

  if (uploadError) {
    throw new Error(`Avatar upload failed: ${uploadError.message}`);
  }

  const { data } = admin.storage
    .from(AVATARS_BUCKET)
    .getPublicUrl(storagePath);

  return data.publicUrl;
}

/**
 * Best-effort cleanup of an old avatar stored in the `avatars` bucket.
 */
export async function deleteUserAvatarByUrl(
  admin: SupabaseClient,
  avatarUrl: string | null | undefined
): Promise<void> {
  if (!avatarUrl) return;
  const marker = `/storage/v1/object/public/${AVATARS_BUCKET}/`;
  const idx = avatarUrl.indexOf(marker);
  if (idx === -1) return;

  const storagePath = decodeURIComponent(avatarUrl.slice(idx + marker.length).split('?')[0]);
  if (!storagePath) return;

  const { error } = await admin.storage
    .from(AVATARS_BUCKET)
    .remove([storagePath]);

  if (error) {
    console.warn('[storage] Failed to remove old avatar:', storagePath, error.message);
  }
}

type QuestionImageLike = {
  image_url?: string | null;
  option_images?:
    | {
        A?: string | null;
        B?: string | null;
        C?: string | null;
        D?: string | null;
        E?: string | null;
      }
    | Record<string, string | null | undefined>
    | null;
};

/**
 * Extracts all public `question-images` storage paths referenced by a list of questions.
 */
export function collectQuestionImagePaths(
  questions: QuestionImageLike[]
): string[] {
  const marker = `/storage/v1/object/public/${QUESTION_IMAGES_BUCKET}/`;
  const paths = new Set<string>();

  const extractPath = (url: string | null | undefined) => {
    if (!url || typeof url !== 'string') return;
    const idx = url.indexOf(marker);
    if (idx === -1) return;
    const path = decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
    if (path) paths.add(path);
  };

  for (const q of questions) {
    extractPath(q.image_url);
    if (q.option_images && typeof q.option_images === 'object') {
      for (const optUrl of Object.values(q.option_images)) {
        extractPath(optUrl);
      }
    }
  }

  return [...paths];
}

/**
 * Best-effort cleanup of all question/option images stored in `question-images`
 * for a deleted tryout (removes both URL-referenced images and any folder files).
 */
export async function deleteTryoutQuestionImages(
  admin: SupabaseClient,
  tryoutId: string,
  questions: QuestionImageLike[]
): Promise<void> {
  const pathsToDelete = new Set(collectQuestionImagePaths(questions));

  try {
    const folder = `tryouts/${tryoutId}`;
    const { data: listed } = await admin.storage
      .from(QUESTION_IMAGES_BUCKET)
      .list(folder, { limit: 500 });

    if (Array.isArray(listed)) {
      for (const file of listed) {
        if (file.name) {
          pathsToDelete.add(`${folder}/${file.name}`);
        }
      }
    }
  } catch {
    // Ignore listing errors if bucket/folder does not exist
  }

  const allPaths = [...pathsToDelete];
  if (allPaths.length === 0) return;

  // Supabase storage remove supports batches cleanly
  const BATCH_SIZE = 100;
  for (let i = 0; i < allPaths.length; i += BATCH_SIZE) {
    const chunk = allPaths.slice(i, i + BATCH_SIZE);
    const { error } = await admin.storage
      .from(QUESTION_IMAGES_BUCKET)
      .remove(chunk);
    if (error) {
      console.warn(
        '[storage] Failed to remove tryout images:',
        tryoutId,
        error.message
      );
    }
  }
}

/**
 * Best-effort cleanup of abandoned temporary upload files older than `maxAgeMs`
 * (default 2 hours) inside `tryout-uploads/{userId}/`.
 */
export async function cleanupStaleTempUploads(
  admin: SupabaseClient,
  userId: string,
  maxAgeMs = 2 * 60 * 60 * 1000
): Promise<void> {
  try {
    const { data: files, error } = await admin.storage
      .from(TRYOUT_UPLOADS_BUCKET)
      .list(userId, { limit: 100 });

    if (error || !Array.isArray(files) || files.length === 0) return;

    const cutoff = Date.now() - maxAgeMs;
    const stalePaths: string[] = [];

    for (const file of files) {
      if (!file.name) continue;
      // File names begin with `${Date.now()}-...`; fall back to created_at
      const prefixTs = Number(file.name.split('-')[0]);
      const createdTs =
        Number.isFinite(prefixTs) && prefixTs > 1_600_000_000_000
          ? prefixTs
          : file.created_at
            ? Date.parse(file.created_at)
            : NaN;

      if (Number.isFinite(createdTs) && createdTs < cutoff) {
        stalePaths.push(`${userId}/${file.name}`);
      }
    }

    if (stalePaths.length > 0) {
      await admin.storage.from(TRYOUT_UPLOADS_BUCKET).remove(stalePaths);
    }
  } catch {
    // Best-effort only
  }
}

export type DetectedImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp';

/**
 * Inspects binary magic bytes to determine the true image format, ignoring
 * spoofable client `Content-Type` headers or file extensions.
 */
export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array
): DetectedImageMime | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/** Verifies `%PDF-` signature within the first 8 bytes. */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/** Verifies PK\x03\x04 ZIP local file header signature (required for .docx). */
export function hasZipMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Strictly validates that an image URL belongs to this project's own public
 * `question-images` Supabase Storage bucket — preventing SSRF against internal
 * networks, cloud metadata services, or arbitrary third-party hosts.
 */
export function isTrustedStorageImageUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) return false;

  try {
    const expectedOrigin = new URL(supabaseUrl).origin.toLowerCase();
    const candidate = new URL(trimmed);

    if (candidate.origin.toLowerCase() !== expectedOrigin) {
      return false;
    }
    if (candidate.username || candidate.password) {
      return false;
    }

    const decodedPath = decodeURIComponent(candidate.pathname);
    if (decodedPath.includes('..') || decodedPath.includes('\\')) {
      return false;
    }

    const requiredPrefix = `/storage/v1/object/public/${QUESTION_IMAGES_BUCKET}/`;
    return (
      decodedPath.startsWith(requiredPrefix) &&
      decodedPath.length > requiredPrefix.length
    );
  } catch {
    return false;
  }
}

/**
 * Best-effort cleanup of explicit `question-images` public URLs (e.g. rolling back
 * embedded DOCX images if generation subsequently fails).
 */
export async function deleteQuestionImagesByUrls(
  admin: SupabaseClient,
  urls: string[]
): Promise<void> {
  if (urls.length === 0) return;
  const paths = collectQuestionImagePaths(
    urls.map((url) => ({ image_url: url }))
  );
  if (paths.length === 0) return;

  try {
    await admin.storage.from(QUESTION_IMAGES_BUCKET).remove(paths);
  } catch {
    // Best-effort only
  }
}
