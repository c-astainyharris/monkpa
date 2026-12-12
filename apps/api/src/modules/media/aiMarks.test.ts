import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiMarkMessage, findAiMarks } from './aiMarks.js';

const enc = (text: string) => new TextEncoder().encode(text);
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
};
const be16 = (n: number) => new Uint8Array([(n >> 8) & 255, n & 255]);
const be32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const le32 = (n: number) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);

/** A JPEG made of APP segments, then image data that may contain any text. */
const jpeg = (segments: Array<[number, string]>, imageData = 'pixels') =>
  cat(
    new Uint8Array([0xff, 0xd8]),
    ...segments.map(([marker, body]) => cat(new Uint8Array([0xff, marker]), be16(enc(body).length + 2), enc(body))),
    new Uint8Array([0xff, 0xda]),
    be16(8),
    enc('\0\0\0\0\0\0'),
    enc(imageData),
    new Uint8Array([0xff, 0xd9]),
  );
const png = (chunks: Array<[string, string]>) =>
  cat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks.map(([type, body]) => cat(be32(enc(body).length), enc(type), enc(body), be32(0))), be32(0), enc('IEND'), be32(0));
const webp = (chunks: Array<[string, string]>) => {
  const body = cat(enc('WEBP'), ...chunks.map(([type, data]) => cat(enc(type), le32(enc(data).length), enc(data), enc(data.length % 2 ? '\0' : ''))));
  return cat(enc('RIFF'), le32(body.length), body);
};

const IPTC = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
const xmp = (inner: string) => `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description ${inner}/></x:xmpmeta>`;

test('C2PA manifest saying the image is AI-generated (OpenAI style) is caught', () => {
  const manifest = `jumb\0\0c2pa\0c2pa.actions\0action c2pa.created digitalSourceType ${IPTC}trainedAlgorithmicMedia softwareAgent GPT-4o`;
  const mark = findAiMarks(jpeg([[0xeb, `JP\0\0${manifest}`]]));
  assert.equal(mark?.kind, 'generated');
});

test('IPTC XMP digital source type is caught; AI-edited real photos are marked as edited', () => {
  assert.equal(findAiMarks(jpeg([[0xe1, xmp(`Iptc4xmpExt:DigitalSourceType="${IPTC}trainedAlgorithmicMedia"`)]]))?.kind, 'generated');
  assert.equal(findAiMarks(jpeg([[0xe1, xmp(`Iptc4xmpExt:DigitalSourceType="${IPTC}compositeWithTrainedAlgorithmicMedia"`)]]))?.kind, 'edited');
});

test('Stable Diffusion and ComfyUI PNG settings are caught', () => {
  assert.ok(findAiMarks(png([['tEXt', 'parameters\0a cosy bedroom\nNegative prompt: blurry\nSteps: 30, Sampler: DPM++ 2M, CFG scale: 7, Seed: 1']])));
  assert.ok(findAiMarks(png([['tEXt', 'prompt\0{"3":{"class_type":"KSampler","inputs":{}}}']])));
});

test('generator names in software fields are caught (JPEG EXIF, WebP XMP)', () => {
  assert.match(findAiMarks(jpeg([[0xe1, 'Exif\0\0MM\0*Software\0Midjourney v6']]))!.evidence, /Midjourney/);
  assert.match(findAiMarks(webp([['XMP ', xmp('xmp:CreatorTool="Adobe Firefly"')]]))!.evidence, /Firefly/);
});

test('real photos are not flagged', () => {
  // A camera that signs with C2PA records a digital capture, not an AI source type.
  assert.equal(findAiMarks(jpeg([[0xeb, `JP\0\0jumb c2pa digitalSourceType ${IPTC}digitalCapture`]])), null);
  assert.equal(findAiMarks(jpeg([[0xe1, 'Exif\0\0MM\0*Software\0Adobe Photoshop Lightroom; Make\0TECNO; Model\0CAMON 20']])), null);
  assert.equal(findAiMarks(png([['tEXt', 'Software\0GIMP 2.10']])), null);
  // Only metadata is read, never the image data.
  assert.equal(findAiMarks(jpeg([], 'Midjourney trainedAlgorithmicMedia')), null);
  // The repository's sample room photos.
  for (const name of ['room1.jpg', 'room2.jpg']) {
    try {
      assert.equal(findAiMarks(new Uint8Array(readFileSync(`/tmp/testimgs/${name}`))), null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
});

test('messages are plain', () => {
  assert.equal(aiMarkMessage({ kind: 'generated', evidence: '' }), 'This photo looks AI-generated. Please use a real photo of the place.');
});

test('the phone copy of the check matches this one', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const web = path.resolve(here, '../../../../web/src/ui/aiMarks.ts');
  let copy: string;
  try {
    copy = readFileSync(web, 'utf8');
  } catch {
    return; // the web app is not next to the API (for example in a deploy image)
  }
  assert.equal(copy.replace(/\r\n/g, '\n'), readFileSync(path.join(here, 'aiMarks.ts'), 'utf8').replace(/\r\n/g, '\n'));
});
