import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaConfig, signCloudinary } from '../media/media.js';
import { PROOF_LINK_SECONDS, signProofLink } from './rules.js';

/**
 * Private storage for ownership proof (REQ-VER-001, spec "Data kept": super admin only, each
 * view logged). Production: Cloudinary "authenticated" uploads in their own folder, viewed
 * through download links that expire. Development: a folder outside the public /media route,
 * read only through the API with a signed link that expires.
 */

const currentDir = path.dirname(fileURLToPath(import.meta.url));
export const PRIVATE_DIR = path.resolve(currentDir, '../../../private-uploads');

export const proofFolder = (verificationId: string) => `${(process.env.CLOUDINARY_PROOF_FOLDER ?? 'monkpa/verifications').replace(/\/$/, '')}/${verificationId}`;

/** Development: keep the file under private-uploads and return its storage key. */
export async function saveLocalProof(verificationId: string, name: string, bytes: Buffer): Promise<string> {
  const dir = path.join(PRIVATE_DIR, 'verifications', verificationId);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), bytes);
  return `local/verifications/${verificationId}/${name}`;
}

/** Development: read a stored file back. The key is ours (never from the request). */
export async function readLocalProof(storageKey: string): Promise<Buffer> {
  const relative = storageKey.replace(/^local\//, '');
  const full = path.resolve(PRIVATE_DIR, relative);
  if (!full.startsWith(PRIVATE_DIR + path.sep)) throw new Error('Bad storage key');
  return readFile(full);
}

/** Signed parameters for the browser to upload one proof file straight to Cloudinary. */
export function proofUploadParams(verificationId: string) {
  const media = mediaConfig();
  const params = {
    timestamp: Math.floor(Date.now() / 1000),
    folder: proofFolder(verificationId),
    type: 'authenticated',
    allowed_formats: 'jpg,jpeg,png,webp,heic,pdf',
  };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${media.cloudName}/image/upload`,
    fields: { ...params, api_key: media.apiKey, signature: signCloudinary(params, media.apiSecret) },
  };
}

/** A link to one proof file that works for five minutes. */
export function proofLink(file: { id: string; storageKey: string; format: string }, secret: string, now = new Date()): { url: string; expiresAt: string } {
  const media = mediaConfig();
  const expiresAtSec = Math.floor(now.getTime() / 1000) + PROOF_LINK_SECONDS;
  const expiresAt = new Date(expiresAtSec * 1000).toISOString();
  if (file.storageKey.startsWith('local/')) {
    const sig = signProofLink(secret, file.id, expiresAtSec);
    return { url: `${media.publicBaseUrl}/api/v1/verification-files/${file.id}?exp=${expiresAtSec}&sig=${sig}`, expiresAt };
  }
  // Cloudinary private download link (signed, expires_at).
  const params = {
    public_id: file.storageKey,
    format: file.format,
    type: 'authenticated',
    expires_at: expiresAtSec,
    timestamp: Math.floor(now.getTime() / 1000),
  };
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_key: media.apiKey, signature: signCloudinary(params, media.apiSecret) });
  return { url: `https://api.cloudinary.com/v1_1/${media.cloudName}/image/download?${query}`, expiresAt };
}

/** Remove a proof file from storage (90 days after the decision). */
export async function deleteProof(storageKey: string): Promise<void> {
  if (storageKey.startsWith('local/')) {
    const relative = storageKey.replace(/^local\//, '');
    const full = path.resolve(PRIVATE_DIR, relative);
    if (full.startsWith(PRIVATE_DIR + path.sep)) await rm(full, { force: true });
    return;
  }
  const media = mediaConfig();
  const params = { public_id: storageKey, type: 'authenticated', invalidate: 'true', timestamp: Math.floor(Date.now() / 1000) };
  const body = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_key: media.apiKey, signature: signCloudinary(params, media.apiSecret) });
  const response = await fetch(`https://api.cloudinary.com/v1_1/${media.cloudName}/image/destroy`, { method: 'POST', body });
  if (!response.ok) throw new Error(`Cloudinary destroy failed (${response.status})`);
}
