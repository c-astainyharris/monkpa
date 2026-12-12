import type { PreparedMedia } from '../api';
import { aiMarkMessage, findAiMarks } from './aiMarks';

/** REQ-MED-001: photos are shrunk on the phone to 1,600 px before upload. */
export const MAX_EDGE = 1600;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];

/**
 * Difference hash: 9×8 greyscale, one bit per "left pixel brighter than right". Similar photos
 * (re-saved, resized) get hashes a few bits apart, which the API uses to spot reused photos.
 */
function dHash(source: CanvasImageSource): string {
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, 9, 8);
  const { data } = context.getImageData(0, 0, 9, 8);
  const grey = (x: number, y: number) => {
    const index = (y * 9 + x) * 4;
    return data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
  };
  let hex = '';
  for (let y = 0; y < 8; y += 1) {
    let byte = 0;
    for (let x = 0; x < 8; x += 1) byte = (byte << 1) | (grey(x, y) > grey(x + 1, y) ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export class MediaProblem extends Error {}

/**
 * Shrink a photo to at most 1,600 px and re-encode it as JPEG. Drawing to a canvas also drops
 * the photo's metadata, including any GPS location. SVG is refused. A HEIC photo the browser
 * cannot read is sent as it is (Cloudinary converts it).
 */
export async function preparePhoto(file: File): Promise<PreparedMedia> {
  const type = file.type.toLowerCase();
  if (type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) throw new MediaProblem('SVG images are not accepted. Use a photo.');
  if (type && !PHOTO_TYPES.includes(type)) throw new MediaProblem('Use a JPEG, PNG, WebP or HEIC photo.');
  // AI labels are read from the original file: shrinking the photo below removes its metadata.
  const mark = findAiMarks(new Uint8Array(await file.arrayBuffer()));
  if (mark) throw new MediaProblem(aiMarkMessage(mark));
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (type === 'image/heic' || type === 'image/heif') return { blob: file, kind: 'photo' };
    throw new MediaProblem('This photo could not be opened. Try another one.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  const hash = dHash(bitmap);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new MediaProblem('This photo could not be prepared. Try another one.');
  return { blob, kind: 'photo', width, height, hash };
}

/** The walkthrough video: MP4, MOV or WebM, 60 seconds and 100 MB at most. */
export async function prepareVideo(file: File): Promise<PreparedMedia> {
  if (!VIDEO_TYPES.includes(file.type.toLowerCase())) throw new MediaProblem('Use an MP4, MOV or WebM video.');
  if (file.size > 100 * 1024 * 1024) throw new MediaProblem('The video must be 100 MB or smaller.');
  const duration = await new Promise<number>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(video.src);
      resolve(video.duration);
    };
    video.onerror = () => resolve(0);
    video.src = URL.createObjectURL(file);
  });
  if (duration > 60.5) throw new MediaProblem('The walkthrough video must be 60 seconds or shorter.');
  return { blob: file, kind: 'video', duration: duration || undefined };
}
