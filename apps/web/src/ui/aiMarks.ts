/**
 * AI-image marks (free check, no outside service).
 *
 * Some image generators label what they make: a Content Credentials (C2PA) manifest or IPTC
 * metadata whose "digital source type" is trainedAlgorithmicMedia, the generator's name in the
 * file's software fields, or the prompt and settings that Stable Diffusion tools write into PNG
 * files. This module looks for those labels in a photo's metadata only (not its pixels).
 *
 * Limits: a label proves the image was made (or edited) with AI, but no label proves nothing.
 * Labels disappear when an image is screenshotted, re-saved by many apps, or sent through
 * WhatsApp. Real photos from cameras that sign with C2PA are not flagged: only the AI source
 * types and generator names below are.
 *
 * The same file is copied to apps/web/src/ui/aiMarks.ts (a test checks the two match), because
 * the phone must read the original photo before shrinking it, and shrinking removes metadata.
 */

export type AiMark = {
  /** generated: made by AI. edited: a real image changed with generative AI. */
  kind: 'generated' | 'edited';
  /** What was found, for logs and staff. */
  evidence: string;
};

/** IPTC digital source types (used by IPTC metadata and C2PA). */
const SOURCE_GENERATED = /trainedAlgorithmicMedia/i;
const SOURCE_EDITED = /compositeWithTrainedAlgorithmicMedia/i;

/** Generator names written into software, creator-tool or C2PA claim-generator fields. */
const GENERATORS: Array<[RegExp, string]> = [
  [/\bDALL[·•.\- ]?E\b/i, 'DALL·E'],
  [/\bOpenAI\b/i, 'OpenAI'],
  [/\bMidjourney\b/i, 'Midjourney'],
  [/\bStable[ _-]?Diffusion\b/i, 'Stable Diffusion'],
  [/\bAdobe Firefly\b/i, 'Adobe Firefly'],
  [/\bNovelAI\b/i, 'NovelAI'],
  [/\bLeonardo\.?Ai\b/i, 'Leonardo.Ai'],
  [/\bIdeogram\b/i, 'Ideogram'],
  [/\bBing Image Creator\b/i, 'Bing Image Creator'],
  [/\bMicrosoft Designer\b/i, 'Microsoft Designer'],
  [/\bGoogle Imagen\b|\bImagen [234]\b/i, 'Imagen'],
  [/\bFLUX\.1\b/i, 'FLUX'],
  [/\bInvokeAI\b|\binvokeai_metadata\b|\bsd-metadata\b/i, 'InvokeAI'],
  [/\bComfyUI\b/i, 'ComfyUI'],
  [/\bAUTOMATIC1111\b/i, 'Stable Diffusion WebUI'],
];

/** The settings block Stable Diffusion WebUI writes into a PNG "parameters" text chunk. */
const SD_PARAMETERS = /Steps:\s*\d+.*Sampler:.*CFG scale:/is;
/** ComfyUI stores its graph as JSON in "prompt"/"workflow" text chunks. */
const COMFY_GRAPH = /"class_type"\s*:\s*"(KSampler|CheckpointLoaderSimple|CLIPTextEncode)/;

const latin1 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return text;
};

const ascii = (bytes: Uint8Array, start: number, length: number) => latin1(bytes.subarray(start, start + length));
const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u32le = (b: Uint8Array, i: number) => b[i] + (b[i + 1] << 8) + (b[i + 2] << 16) + ((b[i + 3] << 24) >>> 0);

/** Metadata parts of a JPEG: APP segments (EXIF, XMP, C2PA/JUMBF) and comments, up to the image data. */
function jpegMetadata(b: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = [];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // start of image data / end
    const length = u16be(b, i + 2);
    if (length < 2) break;
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) parts.push(b.subarray(i + 4, Math.min(b.length, i + 2 + length)));
    i += 2 + length;
  }
  return parts;
}

/** Text chunks of a PNG (tEXt, iTXt, eXIf, and caBX for C2PA). Compressed zTXt is skipped. */
function pngMetadata(b: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = [];
  let i = 8;
  while (i + 12 <= b.length) {
    const length = u32be(b, i);
    const type = ascii(b, i + 4, 4);
    if (['tEXt', 'iTXt', 'eXIf', 'caBX'].includes(type)) parts.push(b.subarray(i + 8, Math.min(b.length, i + 8 + length)));
    if (type === 'IEND') break;
    i += 12 + length;
  }
  return parts;
}

/** EXIF, XMP and C2PA chunks of a WebP. */
function webpMetadata(b: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4);
    const length = u32le(b, i + 4);
    if (['EXIF', 'XMP ', 'C2PA'].includes(type)) parts.push(b.subarray(i + 8, Math.min(b.length, i + 8 + length)));
    i += 8 + length + (length % 2);
  }
  return parts;
}

/** Which metadata parts to read for a file, by its signature. Unknown formats (HEIC) are read whole. */
export function metadataParts(bytes: Uint8Array): Uint8Array[] {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return jpegMetadata(bytes);
  if (bytes.length > 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return pngMetadata(bytes);
  if (bytes.length > 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return webpMetadata(bytes);
  // HEIC and others keep metadata in boxes; the marks are long text, so reading the file is safe.
  return [bytes];
}

/** Look for AI labels in an image file's metadata. Returns null when none is found. */
export function findAiMarks(bytes: Uint8Array): AiMark | null {
  const text = metadataParts(bytes).map(latin1).join('\n');
  if (!text) return null;
  if (SOURCE_EDITED.test(text)) return { kind: 'edited', evidence: 'IPTC/C2PA source type: compositeWithTrainedAlgorithmicMedia' };
  // (No look-behind in the pattern: older phone browsers do not support it.)
  if (SOURCE_GENERATED.test(text.replace(/compositeWithTrainedAlgorithmicMedia/gi, ''))) return { kind: 'generated', evidence: 'IPTC/C2PA source type: trainedAlgorithmicMedia' };
  if (SD_PARAMETERS.test(text)) return { kind: 'generated', evidence: 'Stable Diffusion generation settings' };
  if (COMFY_GRAPH.test(text)) return { kind: 'generated', evidence: 'ComfyUI workflow' };
  for (const [pattern, name] of GENERATORS) {
    if (pattern.test(text)) return { kind: 'generated', evidence: `Generator named in metadata: ${name}` };
  }
  return null;
}

/** The message a lister sees. Plain, and the same on the phone and from the server. */
export const aiMarkMessage = (mark: AiMark) =>
  mark.kind === 'edited'
    ? 'This photo was changed with an AI tool. Please use a real, unedited photo of the place.'
    : 'This photo looks AI-generated. Please use a real photo of the place.';
