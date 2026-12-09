import { createContext, useContext, type CSSProperties } from 'react';

/**
 * v10's Christmas theme: whether it is on, and the pieces it is made of.
 *
 * `App` decides (see `christmasThemeOn` in `ha/christmasTree.ts`) and provides
 * the answer here, so a card deep in a view can put its own snow on without
 * every component in between passing a flag along.
 */
export const FestiveContext = createContext(false);

export const useFestive = (): boolean => useContext(FestiveContext);

/**
 * Four snow layers, drawn on a 200×16 box that is stretched to the card's
 * width. With seven or more cards on screen one repeated shape reads as a
 * pattern, so each card picks a shape, a mirror and its own insets (`capFor`).
 */
const SNOW_CAPS = [
  // Even, three drips.
  'M4 9 C4 5 8 3.2 14 3.6 C22 1.2 30 2.6 38 2.1 C50 0.6 60 3 72 2.1 C84 1.2 94 2.6 106 1.9 C120 0.9 132 3 146 2.3 C160 1.6 172 2.8 184 2.6 C192 2.6 196 5 196 9 C196 10.4 191 10.5 183 10.2 C177 10.1 175 13.6 172 13.6 C169 13.6 168.5 10.3 161 10.3 L121 10.5 C113 10.5 112 15 108.5 15 C105 15 104.5 10.6 97 10.6 L53 10.4 C45 10.4 44.5 12.8 41.5 12.8 C38.5 12.8 38 10.2 31 10.2 L11 10.4 C6.5 10.4 4 10.6 4 9 Z',
  // A drift heaped up on one side, thinning out — two drips. Always the tab bar's.
  'M3 9 C3 4 9 1 20 1.2 C34 0.4 44 3 56 3.4 C70 4 80 4.6 96 4.4 C116 4.2 130 5 146 4.8 C162 4.6 178 5.2 188 5 C194 5 197 6.6 197 8.6 C197 9.8 193 10 186 9.8 L140 9.8 C132 9.8 131 14.2 127.5 14.2 C124 14.2 123.5 10 116 10 L40 10.2 C32 10.2 31.5 15.4 27.5 15.4 C23.5 15.4 23 10.4 16 10.4 L9 10.4 C5 10.4 3 10.6 3 9 Z',
  // A mound just right of centre, one drip.
  'M5 9.2 C5 6.6 9 5 15 5 C28 4.6 40 3.6 52 3.8 C66 4 76 2.6 90 2.4 C104 2.2 112 0.4 124 0.6 C136 0.8 142 3 152 3.2 C166 3.4 180 3.6 188 4.2 C193 4.6 195 6.6 195 8.8 C195 10.2 190 10.2 182 10 L88 10.4 C80 10.4 79.5 13.6 76.5 13.6 C73.5 13.6 73 10.4 66 10.4 L12 10.4 C7 10.4 5 10.6 5 9.2 Z',
  // Two patches with a bare strip between them.
  'M6 9 C6 5.4 10 3.4 18 3.4 C30 2.6 44 2.4 58 3 C70 3.4 78 5 82 7.6 C84 9.4 82 10.4 76 10.4 L44 10.4 C37 10.4 36.5 13.2 33.5 13.2 C30.5 13.2 30 10.4 24 10.4 L12 10.4 C8 10.4 6 10.6 6 9 Z M112 8.6 C114 5.6 122 3.6 134 3.2 C150 2.6 166 2.6 180 3.2 C190 3.6 194 5.8 194 8.8 C194 10.2 190 10.4 184 10.4 L160 10.4 C153 10.4 152.5 14.6 149 14.6 C145.5 14.6 145 10.4 138 10.4 L118 10.4 C114 10.4 111 10.4 112 8.6 Z',
] as const;

interface CapShape {
  d: string;
  style: CSSProperties;
}

/**
 * Shape, mirror and insets each step through their own cycle (4, 3/5 and
 * 5/4 long), so neighbouring cards never land on the same combination.
 */
function capFor(index: number): CapShape {
  const left = [8, 13, 6, 11, 9][index % 5]!;
  const right = [11, 7, 14, 9][(index + 2) % 4]!;
  const mirrored = index % 3 === 1 || index % 5 === 3;
  return {
    d: SNOW_CAPS[(index * 3) % SNOW_CAPS.length]!,
    style: {
      left,
      right,
      width: `calc(100% - ${left + right}px)`,
      transform: mirrored ? 'scaleX(-1)' : undefined,
    },
  };
}

/** The tab bar always gets the one continuous drift, never a patchy layer. */
const BAR_CAP: CapShape = {
  d: SNOW_CAPS[1],
  style: { left: 10, right: 10, width: 'calc(100% - 20px)' },
};

/**
 * Snow lying on a card's top edge, overhanging it by a few pixels with a
 * drip or two over the front. The parent must be positioned and must not clip
 * (`overflow: hidden` cuts the overhang off) — tiles and Netwerk cards
 * therefore get a wrapper, see `.snow-slot`.
 */
export function SnowCap({ index, bar = false }: { index?: number; bar?: boolean }) {
  const cap = bar ? BAR_CAP : capFor(index ?? 0);
  return (
    <svg
      className="snow-cap"
      viewBox="0 0 200 16"
      preserveAspectRatio="none"
      style={cap.style}
      aria-hidden="true"
      focusable="false"
    >
      <path d={cap.d} />
    </svg>
  );
}

interface Flake {
  left: string;
  size: number;
  drift: 'L' | 'R';
  duration: number;
  delay: number;
  blur?: number;
  opacity?: number;
}

/** Far away: small, sharp, many. Spread by a 37-step stride so no two share a column. */
const BACK_FLAKES: Flake[] = Array.from({ length: 48 }, (_, i) => ({
  left: `${(i * 37 + 5) % 100}%`,
  size: 4 + (i % 3),
  drift: i % 2 ? 'L' : 'R',
  duration: 12 + ((i * 7) % 9),
  delay: -((i * 1.7) % 14),
}));

/** Close to the eye: big, soft, slow and a little see-through — out of focus. */
const FRONT_FLAKES: Flake[] = [
  { left: '14%', size: 13, blur: 2, opacity: 0.7, drift: 'R', duration: 22, delay: -3 },
  { left: '41%', size: 10, blur: 1.5, opacity: 0.75, drift: 'L', duration: 19, delay: -11 },
  { left: '63%', size: 16, blur: 2.5, opacity: 0.6, drift: 'R', duration: 26, delay: -17 },
  { left: '82%', size: 11, blur: 1.8, opacity: 0.72, drift: 'L', duration: 21, delay: -6 },
  { left: '28%', size: 14, blur: 2.2, opacity: 0.65, drift: 'L', duration: 24, delay: -20 },
  { left: '6%', size: 11, blur: 1.6, opacity: 0.72, drift: 'L', duration: 20, delay: -14 },
  { left: '52%', size: 15, blur: 2.4, opacity: 0.62, drift: 'R', duration: 25, delay: -1 },
  { left: '73%', size: 12, blur: 1.8, opacity: 0.7, drift: 'L', duration: 23, delay: -9 },
  { left: '92%', size: 14, blur: 2.2, opacity: 0.65, drift: 'R', duration: 21, delay: -18 },
  { left: '35%', size: 10, blur: 1.5, opacity: 0.75, drift: 'R', duration: 18, delay: -24 },
];

/**
 * Falling snow, in two layers. `back` sits over the header but under the
 * cards; `front` crosses in front of the cards but stays under the tab bar
 * and every sheet. Neither ever takes a tap.
 */
export function Snowfall({ layer }: { layer: 'back' | 'front' }) {
  const flakes = layer === 'back' ? BACK_FLAKES : FRONT_FLAKES;
  return (
    <div className={`snowfall snowfall--${layer}`} aria-hidden="true">
      {flakes.map((flake) => (
        <span
          key={flake.left}
          className="snowfall__flake"
          style={{
            left: flake.left,
            width: flake.size,
            height: flake.size,
            animationName: flake.drift === 'L' ? 'snowDriftL' : 'snowDriftR',
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
            ...(flake.blur !== undefined ? { filter: `blur(${flake.blur}px)` } : {}),
            ...(flake.opacity !== undefined ? { opacity: flake.opacity } : {}),
          }}
        />
      ))}
    </div>
  );
}

/** The header's holly sprig: two leaves, three berries. */
export function Holly() {
  return (
    <svg className="holly" viewBox="0 0 20 16" aria-hidden="true" focusable="false">
      <path
        className="holly__leaf"
        d="M9.4 9.2 C6.6 9.4 4.6 7.2 1.8 8.2 C3 6.2 1.9 4.2 2.7 2.8 C4.8 3.9 6 3 7.2 1.8 C7.3 4 9.3 5.2 9.4 9.2 Z"
      />
      <path
        className="holly__leaf holly__leaf--light"
        d="M10.6 9.2 C13.4 9.4 15.4 7.2 18.2 8.2 C17 6.2 18.1 4.2 17.3 2.8 C15.2 3.9 14 3 12.8 1.8 C12.7 4 10.7 5.2 10.6 9.2 Z"
      />
      <circle className="holly__berry" cx="8.4" cy="10.6" r="2.1" />
      <circle className="holly__berry" cx="11.7" cy="10.6" r="2.1" />
      <circle className="holly__berry holly__berry--deep" cx="10" cy="13.2" r="2.1" />
      <circle className="holly__shine" cx="7.8" cy="10" r="0.6" />
      <circle className="holly__shine" cx="11.1" cy="10" r="0.6" />
    </svg>
  );
}

/** The four-point sparkle on the active tab. */
export function Sparkle() {
  return (
    <svg className="tabbar__sparkle" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12,1 L14.2,9.8 L23,12 L14.2,14.2 L12,23 L9.8,14.2 L1,12 L9.8,9.8 Z" />
    </svg>
  );
}
