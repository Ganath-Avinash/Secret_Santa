import { memo, type ReactElement } from 'react';
import type { WeatherId } from '../contracts/weather';

/** 8x8 pixel maps. '#' solid, 'o' half-tone, '.' empty. Drawn with currentColor only. */
const MAPS: Record<WeatherId, readonly string[]> = {
  clear: [
    '...##...',
    '.#.##.#.',
    '..####..',
    '########',
    '########',
    '..####..',
    '.#.##.#.',
    '...##...',
  ],
  flurry: [
    '........',
    '.#......',
    '......#.',
    '...#....',
    '.#....#.',
    '....#...',
    '#.....#.',
    '........',
  ],
  snowfall: [
    '#..#..#.',
    '.#.#.#..',
    '..###...',
    '#######.',
    '..###...',
    '.#.#.#..',
    '#..#..#.',
    '........',
  ],
  blizzard: [
    '#...#...',
    '.##..##.',
    '#...#...',
    '..##..##',
    '#...#...',
    '.##..##.',
    '#...#...',
    '..##..##',
  ],
  thundersnow: [
    '..####..',
    '.######.',
    '########',
    '...##...',
    '..##....',
    '.####...',
    '...##...',
    '..#.....',
  ],
  aurora: [
    '#...#..#',
    '.oo.oo..',
    'oooooooo',
    '.#oooo#.',
    '..#oo#..',
    '...##...',
    '#......#',
    '..#..#..',
  ],
  sunrise: [
    '...##...',
    '.#.##.#.',
    '..####..',
    '.######.',
    '########',
    '........',
    '########',
    '........',
  ],
};

function build(id: WeatherId) {
  const rects: ReactElement[] = [];
  MAPS[id].forEach((row, y) => {
    [...row].forEach((c, x) => {
      if (c === '.') return;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} opacity={c === 'o' ? 0.55 : undefined} />);
    });
  });
  return rects;
}

/** Built once at module load, never recomputed. */
const PIXELS = Object.fromEntries(
  (Object.keys(MAPS) as WeatherId[]).map((id) => [id, build(id)]),
) as Record<WeatherId, ReactElement[]>;

export const WeatherIcon = memo(function WeatherIcon({ id, size = 24 }: { id: WeatherId; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 8 8"
      width={size}
      height={size}
      fill="currentColor"
      shapeRendering="crispEdges"
      className="shrink-0"
    >
      {PIXELS[id]}
    </svg>
  );
});

const GLYPHS = {
  pause: ['##.##', '##.##', '##.##', '##.##', '##.##'],
  play: ['#....', '##...', '###..', '##...', '#....'],
  check: ['....#', '...##', '#.##.', '.##..', '..#..'],
} as const;

export const Glyph = memo(function Glyph({ name }: { name: keyof typeof GLYPHS }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 5 5" width={12} height={12} fill="currentColor"
      shapeRendering="crispEdges" className="shrink-0">
      {GLYPHS[name].flatMap((row, y) =>
        [...row].map((c, x) => (c === '#' ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} /> : null)),
      )}
    </svg>
  );
});
