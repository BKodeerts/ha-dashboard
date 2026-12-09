import type { ChristmasTree } from '../ha/christmasTree';
import { useHass } from '../ha/HassProvider';
import { toggleOnOff } from '../ha/services';
import { Icon } from '../ui/Icon';
import { useLongPress } from '../ui/useLongPress';

/** Where the snow starts across the card, its size, and when it starts falling. */
const SNOW: { left: string; size: number; delay: string }[] = [
  { left: '8%', size: 3, delay: '0s' },
  { left: '24%', size: 4, delay: '1.2s' },
  { left: '39%', size: 3, delay: '2.4s' },
  { left: '54%', size: 4, delay: '0.6s' },
  { left: '67%', size: 3, delay: '1.8s' },
  { left: '80%', size: 4, delay: '3s' },
  { left: '93%', size: 3, delay: '0.9s' },
];

/** The baubles on the tree: position, colour slot, and twinkle offset. */
const BAUBLES: { cx: number; cy: number; r: number; tone: 'a' | 'b' | 'c'; delay: string }[] = [
  { cx: 24, cy: 20, r: 1.9, tone: 'a', delay: '0.2s' },
  { cx: 17, cy: 30, r: 2.1, tone: 'b', delay: '0.7s' },
  { cx: 29, cy: 30, r: 2.1, tone: 'c', delay: '1.1s' },
  { cx: 23, cy: 36, r: 2, tone: 'a', delay: '0.4s' },
  { cx: 13, cy: 44, r: 2.2, tone: 'c', delay: '0.9s' },
  { cx: 22, cy: 46, r: 2.2, tone: 'b', delay: '0s' },
  { cx: 31, cy: 45, r: 2.2, tone: 'a', delay: '1.3s' },
  { cx: 37, cy: 43, r: 1.8, tone: 'b', delay: '0.55s' },
];

/**
 * The tree's own card in its room sheet — v9. The whole card is the switch:
 * tap anywhere to toggle the plug, hold for HA's more-info on it.
 *
 * On, it goes festive — a pine-green ground, twinkling baubles, a glowing
 * star, a little snow and a candy-cane switch track. Off, it drops back to the
 * sheet's plain control surface, so it sits quietly next to the lamp rows for
 * the other eleven months' worth of evenings it is not lit. Every colour that
 * changes lives in styles.css under `.xmas`, keyed off `data-xmas`.
 */
export function ChristmasTreeCard({ tree }: { tree: ChristmasTree }) {
  const { entities, call } = useHass();
  const longPress = useLongPress({
    entityId: tree.entityId,
    onClick: () => {
      if (tree.available) void call(toggleOnOff(tree.entityId, entities));
    },
  });

  const status = !tree.available
    ? 'niet bereikbaar'
    : tree.on
      ? 'aan · fijne feestdagen'
      : 'uit · tik om te laten stralen';

  return (
    <button
      type="button"
      className="xmas"
      data-xmas={tree.on ? 'on' : 'off'}
      aria-pressed={tree.on}
      aria-disabled={!tree.available || undefined}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
      onClick={longPress.onClick}
    >
      {tree.on &&
        SNOW.map((flake) => (
          <span
            key={flake.left}
            className="xmas__snow"
            aria-hidden="true"
            style={{
              left: flake.left,
              width: flake.size,
              height: flake.size,
              animationDelay: flake.delay,
            }}
          />
        ))}

      <svg className="xmas__tree" viewBox="0 0 48 60" aria-hidden="true" focusable="false">
        <path
          className="xmas__needles"
          d="M24 12 L35 25 H29 L39 37 H32 L43 50 H5 L16 37 H9 L19 25 H13 Z"
        />
        <rect className="xmas__trunk" x="20" y="50" width="8" height="7" rx="1.5" />
        <path className="xmas__tinsel" d="M15 28 Q24 33 32 27 M11 41 Q24 47 37 40" />
        {BAUBLES.map((bauble) => (
          <circle
            key={`${bauble.cx}-${bauble.cy}`}
            className={`xmas__bauble xmas__bauble--${bauble.tone}`}
            cx={bauble.cx}
            cy={bauble.cy}
            r={bauble.r}
            style={{ animationDelay: bauble.delay }}
          />
        ))}
        <path
          className="xmas__star"
          d="M24 2 L26.1 6.8 L31.2 7.2 L27.3 10.5 L28.5 15.5 L24 12.8 L19.5 15.5 L20.7 10.5 L16.8 7.2 L21.9 6.8 Z"
        />
      </svg>

      <span className="xmas__names">
        <span className="xmas__name">Kerstboom</span>
        <span className="xmas__id">{tree.entityId}</span>
        <span className="xmas__status">{status}</span>
      </span>

      <span className="xmas__switch" aria-hidden="true">
        <span className="xmas__knob">
          <Icon name="star" size={12} />
        </span>
      </span>
    </button>
  );
}
