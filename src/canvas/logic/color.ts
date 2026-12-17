/** Parses a "r g b" channel string into out[0..2] without allocating. */
export function parseRgbInto(s: string, out: Float32Array): void {
  let ch = 0;
  let cur = 0;
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      cur = cur * 10 + (c - 48);
      has = true;
    } else if (has) {
      if (ch < 3) out[ch] = cur;
      ch++;
      cur = 0;
      has = false;
    }
  }
  if (has && ch < 3) out[ch] = cur;
}

export function rgbCss(r: number, g: number, b: number): string {
  return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
}

/** Deterministic PRNG for static silhouettes. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
