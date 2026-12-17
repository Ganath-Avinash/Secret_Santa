/** Tiny class joiner (no dependency). */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** 4px pixel-notch corners via clip-path (static shape, no paint cost at runtime). */
export const NOTCH =
  '[clip-path:polygon(4px_0,calc(100%-4px)_0,calc(100%-4px)_4px,100%_4px,100%_calc(100%-4px),calc(100%-4px)_calc(100%-4px),calc(100%-4px)_100%,4px_100%,4px_calc(100%-4px),0_calc(100%-4px),0_4px,4px_4px)]';

/** 3px focus ring, accent on a snow gap: >= 3:1 on both sky and night. */
export const FOCUS =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-snow';

/** Legible over day sky and night: halo uses the weather-driven outline token. */
export const TEXT_HALO = '[text-shadow:0_1px_0_rgb(var(--text-outline)/0.55)]';
