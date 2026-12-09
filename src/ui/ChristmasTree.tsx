/**
 * The Christmas-tree glyph: MDI's `pine-tree` silhouette (Pictogrammers,
 * Apache-2.0, @mdi/js 7.4.47) with a star on the tip and six baubles laid on
 * the tiers. Not one of `ICONS`, because a single path cannot twinkle: off it
 * is the idle grey like every other glyph; on, the tree goes green, the star
 * gold, and the baubles blink in turn — see `.xmas` in styles.css.
 */
const TREE =
  'M10,21V18H3L8,13H5L10,8H7L12,3L17,8H14L19,13H16L21,18H14V21H10Z';

const STAR =
  'M12,0.6L12.68,2.37L14.57,2.47L13.09,3.66L13.59,5.48L12,4.45L10.41,5.48L10.91,3.66L9.43,2.47L11.32,2.37Z';

/** Every point sits inside the silhouette, one or two per tier. */
const BAUBLES: { cx: number; cy: number }[] = [
  { cx: 12, cy: 7 },
  { cx: 9.6, cy: 11.4 },
  { cx: 14.4, cy: 11.8 },
  { cx: 12, cy: 14.6 },
  { cx: 7.6, cy: 16.6 },
  { cx: 16.2, cy: 16.4 },
];

export function ChristmasTree({ size = 20, on }: { size?: number; on: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`xmas${on ? ' xmas--on' : ''}`}
      style={{ width: size, height: size, display: 'block', overflow: 'visible' }}
      aria-hidden="true"
      focusable="false"
    >
      <path className="xmas__tree" d={TREE} />
      <path className="xmas__star" d={STAR} />
      {BAUBLES.map(({ cx, cy }, index) => (
        <circle key={index} className={`xmas__bauble xmas__bauble--${index % 3}`} cx={cx} cy={cy} r={1.15} />
      ))}
    </svg>
  );
}
