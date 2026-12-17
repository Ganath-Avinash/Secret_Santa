import { MAX_PROOF_BYTES } from './limits';
import { invalid } from './errors';

const DATA_URL = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * Validates a proof-of-purchase data URL and removes metadata (EXIF, GPS, text chunks, comments)
 * from JPEG and PNG files (FR-9.2). Anything else is refused.
 */
export function sanitizeProofDataUrl(dataUrl: unknown): string {
  if (typeof dataUrl !== 'string') throw invalid('proofDataUrl must be text.');
  const m = DATA_URL.exec(dataUrl);
  if (!m) throw invalid('The proof must be a JPEG or PNG image.');
  const bytes = Buffer.from(m[2]!, 'base64');
  if (bytes.length > MAX_PROOF_BYTES) throw invalid('The proof image is too large. Use a smaller screenshot.');
  const clean = m[1] === 'image/jpeg' ? stripJpeg(bytes) : stripPng(bytes);
  return `data:${m[1]};base64,${clean.toString('base64')}`;
}

export function stripJpeg(b: Buffer): Buffer {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw invalid('The file is not a valid JPEG.');
  const parts: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw invalid('The file is not a valid JPEG.');
    let marker = b[i + 1]!;
    while (marker === 0xff) marker = b[++i + 1]!; // fill bytes
    if (marker === 0xda) {
      // Start of scan: the rest is image data up to the end.
      parts.push(b.subarray(i));
      return Buffer.concat(parts);
    }
    if (marker === 0xd9) {
      parts.push(b.subarray(i, i + 2));
      return Buffer.concat(parts);
    }
    if (marker >= 0xd0 && marker <= 0xd8) {
      // Standalone markers have no length.
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) throw invalid('The file is not a valid JPEG.');
    const seg = b.subarray(i, i + 2 + len);
    const isMeta = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe; // APP1..APP15 and comments
    if (!isMeta) parts.push(seg);
    i += 2 + len;
  }
  throw invalid('The file is not a valid JPEG.');
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS']);

export function stripPng(b: Buffer): Buffer {
  if (b.length < 20 || !b.subarray(0, 8).equals(PNG_SIG)) throw invalid('The file is not a valid PNG.');
  const parts: Buffer[] = [PNG_SIG];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString('latin1', i + 4, i + 8);
    const end = i + 12 + len;
    if (end > b.length) throw invalid('The file is not a valid PNG.');
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return Buffer.concat(parts);
  }
  throw invalid('The file is not a valid PNG.');
}
