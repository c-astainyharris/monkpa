import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * REQ-MED-001 media rules. Photos: JPEG, PNG, WebP, HEIC up to 10 MB (the phone shrinks them
 * to 1,600 px first); SVG is refused. Video: MP4, MOV, WebM, 60 s and 100 MB at most.
 * A listing holds 3–5 photos and at most 1 video.
 */
export const PHOTO_FORMATS = ['jpg', 'jpeg', 'png', 'webp', 'heic'] as const;
export const VIDEO_FORMATS = ['mp4', 'mov', 'webm'] as const;
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 60;
export const MAX_VIDEOS = 1;

export const PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};
export const VIDEO_TYPES: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export type MediaMode = 'cloudinary' | 'local';

export type MediaConfig = {
  mode: MediaMode;
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  /** Upload presets hold the size, format and metadata rules Cloudinary enforces. */
  photoPreset: string;
  videoPreset: string;
  folder: string;
  /** Local mode: where files are written and the URL they are served from. */
  localDir: string;
  publicBaseUrl: string;
};

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export function mediaConfig(): MediaConfig {
  const env = process.env;
  const production = env.NODE_ENV === 'production';
  const mode: MediaMode = env.MEDIA_MODE === 'cloudinary' || (production && env.MEDIA_MODE !== 'local') ? 'cloudinary' : 'local';
  if (production && mode === 'local') {
    throw new Error('MEDIA_MODE=local is for development only. Configure Cloudinary for production.');
  }
  const config: MediaConfig = {
    mode,
    cloudName: env.CLOUDINARY_CLOUD_NAME ?? '',
    apiKey: env.CLOUDINARY_API_KEY ?? '',
    apiSecret: env.CLOUDINARY_API_SECRET ?? '',
    photoPreset: env.CLOUDINARY_PHOTO_PRESET ?? 'monkpa_listing_photo',
    videoPreset: env.CLOUDINARY_VIDEO_PRESET ?? 'monkpa_listing_video',
    folder: env.CLOUDINARY_FOLDER ?? 'monkpa/listings',
    localDir: path.resolve(currentDir, '../../../uploads'),
    publicBaseUrl: (env.API_PUBLIC_URL ?? `http://localhost:${env.PORT || 8000}`).replace(/\/$/, ''),
  };
  if (mode === 'cloudinary' && (!config.cloudName || !config.apiKey || !config.apiSecret)) {
    throw new Error('MEDIA_MODE=cloudinary needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.');
  }
  return config;
}

/**
 * Cloudinary request signature: the parameters sorted by name as "k=v" joined with "&",
 * then the API secret appended, hashed with SHA-1.
 */
export function signCloudinary(params: Record<string, string | number>, apiSecret: string): string {
  const payload = Object.keys(params)
    .sort()
    .filter((key) => params[key] !== '' && params[key] !== undefined)
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(payload + apiSecret).digest('hex');
}

/** Cloudinary signs each upload result with SHA-1 of "public_id=…&version=…" + secret. */
export function verifyUploadResult(publicId: string, version: string | number, signature: string, apiSecret: string): boolean {
  const expected = createHash('sha1').update(`public_id=${publicId}&version=${version}${apiSecret}`).digest('hex');
  return expected.length === signature.length && expected === signature.toLowerCase();
}

/** Smaller WebP copy for lists (about 20 KB): a Cloudinary transformation, or the file itself locally. */
export function thumbUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.includes('/image/upload/') ? url.replace('/image/upload/', '/image/upload/f_webp,q_auto:eco,c_fill,w_480,h_320/') : url;
}

/** A 64-bit perceptual hash as 16 hex characters. */
export const isPhash = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{16}$/i.test(value);

/** Bits that differ between two 64-bit hex hashes. */
export function hamming(a: string, b: string): number {
  let distance = 0;
  for (let index = 0; index < 16; index += 4) {
    let diff = parseInt(a.slice(index, index + 4), 16) ^ parseInt(b.slice(index, index + 4), 16);
    while (diff) {
      distance += diff & 1;
      diff >>= 1;
    }
  }
  return distance;
}

/** Hashes this close are treated as the same photo (re-saved, resized or slightly cropped). */
export const SAME_PHOTO_DISTANCE = 5;
