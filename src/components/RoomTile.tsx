import type { ReactNode } from 'react';
import { christmasTreeFor, type ChristmasTree } from '../ha/christmasTree';
import { useHass } from '../ha/HassProvider';
import { formatHumidity, formatTemp } from '../ha/selectors';
import { toggleClimate, toggleOnOff, toggleRoomLights } from '../ha/services';
import type { Room } from '../ha/types';
import { SnowCap, useFestive } from '../ui/festive';
import { HaIcon } from '../ui/HaIcon';
import { Icon } from '../ui/Icon';
import { HVAC_ICONS, ICONS } from '../ui/icons';
import type { IconName } from '../ui/icons';
import { useLongPress } from '../ui/useLongPress';

interface StateGlyph {
  key: string;
  icon: IconName;
  /** CSS modifier for the active colour, or `''` for the inactive grey. */
  tone: string;
  label: string;
  /** Set on the glyphs that are controls; the rest render as read-only icons. */
  onTap?: () => void;
  /** Only meaningful alongside `onTap` — it is the button's `aria-pressed`. */
  on?: boolean;
  /** The single entity a long hold opens more-info for, when the glyph has one. */
  entityId?: string;
  /** A tap is in flight and its result is not on screen yet — the glyph pulses. */
  busy?: boolean;
  /** Drawn in place of the plain `icon` — the tree's star needs a second colour. */
  face?: ReactNode;
}

/**
 * The tile's icon column, in the v4 priority order: **light › radio › open
 * window › AC**, three at a time. v9 slots the Christmas tree in right after
 * the light, in the one room that has it: it is the other thing in that room
 * you switch by hand every evening. In a room with a radio that pushes the
 * window glyph out — the header's "N ramen open" chip still says so.
 *
 * Anything past the third lives in the room card. In a room with a radio *and*
 * an open window that drops the AC glyph — accepted: the exceptions matter
 * more at a glance than the AC. v7 dropped the AC's setpoint note as clutter:
 * the glyph's mode colour says it is running, the room card says at what.
 *
 * Two of them are controls. The light glyph toggles the room's lights and the
 * AC glyph switches the unit on or off; which mode it comes back in is the room
 * card's business. Radio and window are read-only.
 *
 * The window glyph is the one that comes and goes: a closed window is the
 * normal state of a house and says nothing, so it only appears while something
 * is open. Everything above it in the order keeps its place, so the light glyph
 * never moves under a thumb.
 */
function stateGlyphs(
  room: Room,
  onToggleLights: () => void,
  onToggleClimate: (entityId: string) => void,
  pending: ReadonlySet<string>,
  tree: ChristmasTree | undefined,
  onToggleTree: () => void,
): StateGlyph[] {
  const glyphs: StateGlyph[] = [];

  if (room.lights.length > 0) {
    const multiple = room.lights.length > 1;
    glyphs.push({
      key: 'light',
      // A room with several lights toggles them all together, so the glyph
      // itself switches shape to say so — no separate count to read.
      icon: multiple ? 'bulbMultiple' : 'bulb',
      tone: room.lightsOn ? 'glyph--light' : '',
      // The action, not the state — `aria-pressed` carries the state.
      label: `Lichten ${room.name}${multiple ? ` (${room.lights.length})` : ''} ${
        room.lightsOn ? 'uit' : 'aan'
      }`,
      onTap: onToggleLights,
      on: room.lightsOn,
    });
  }

  if (tree) {
    glyphs.push({
      key: 'tree',
      icon: 'pineTree',
      tone: tree.on ? 'glyph--tree' : '',
      label: tree.available ? `Kerstboom ${tree.on ? 'uit' : 'aan'}` : 'Kerstboom niet bereikbaar',
      // An unreachable plug is shown, but read-only: a tap opens the room card.
      onTap: tree.available ? onToggleTree : undefined,
      on: tree.on,
      entityId: tree.entityId,
      face: <TreeFace />,
    });
  }

  if (room.media) {
    glyphs.push({
      key: 'media',
      icon: 'radio',
      tone: room.media.playing ? 'glyph--warn' : '',
      label: room.media.playing ? `Radio ${room.name} speelt` : `Radio ${room.name} uit`,
      entityId: room.media.entityId,
    });
  }

  if (room.openingOpen) {
    glyphs.push({
      key: 'window',
      icon: 'window',
      tone: 'glyph--warn',
      label: `${room.name} open`,
    });
  }

  if (room.climate) {
    const { entityId, mode } = room.climate;
    const on = mode !== 'off';
    glyphs.push({
      key: 'climate',
      icon: HVAC_ICONS[mode],
      tone: on ? `glyph--${mode}` : '',
      label: `Airco ${room.name} ${on ? 'uit' : 'aan'}`,
      onTap: () => onToggleClimate(entityId),
      on,
      entityId,
      // Switching on waits for the unit to say which mode it resumed.
      busy: pending.has(entityId),
    });
  }

  return glyphs.slice(0, 3);
}

/**
 * One glyph. Its own component, not inlined in the `.map` above, because
 * `useLongPress` needs one hook instance per glyph — holding down a glyph
 * that carries a single entity (the AC, the radio) opens HA's own more-info
 * for it; a short tap still does whatever the glyph already did.
 */
function GlyphView({ glyph, onOpenRoom }: { glyph: StateGlyph; onOpenRoom(): void }) {
  const face = glyph.face ?? <Icon name={glyph.icon} size={16} />;
  const className = `glyph${glyph.tone ? ` ${glyph.tone}` : ''}${glyph.busy ? ' glyph--busy' : ''}`;

  const longPress = useLongPress({
    entityId: glyph.entityId,
    // Read-only glyphs have nothing of their own to do with a tap, so a tap
    // opens the room card, same as tapping anywhere else on the tile. The
    // column sits beside the tile body rather than inside it, so that is an
    // explicit call rather than a click bubbling up.
    onClick: glyph.onTap ? () => glyph.onTap?.() : onOpenRoom,
  });

  if (!glyph.onTap) {
    return (
      <span
        className={className}
        role="img"
        aria-label={glyph.label}
        onPointerDown={longPress.onPointerDown}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        onClick={longPress.onClick}
      >
        {face}
      </span>
    );
  }

  return (
    <button
      type="button"
      // The 8px of padding is not decoration: a bare 16px glyph inside a tile
      // body that is itself a tap target turns every near-miss into an
      // opened room card.
      className={`${className} glyph--control`}
      aria-label={glyph.label}
      aria-pressed={glyph.on}
      aria-busy={glyph.busy || undefined}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
      onClick={longPress.onClick}
    >
      {face}
    </button>
  );
}

/** The tree glyph: `mdiPineTree` plus a star on top that only lights with the tree. */
function TreeFace() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="glyph__tree"
      style={{ width: 16, height: 16, display: 'block', overflow: 'visible' }}
      aria-hidden="true"
      focusable="false"
    >
      <path d={ICONS.pineTree} fill="currentColor" />
      <circle className="glyph__tree-star" cx="12" cy="3" r="2.4" />
    </svg>
  );
}

/**
 * Fairy lights along the top of the tree's tile while it is on — v9. A wire
 * scalloped across the tile (non-scaling stroke, so it stays 1px at any width)
 * with seven bulbs hanging at its peaks and dips. Decoration only.
 */
const GARLAND_BULBS: { left: string; top: number; color: string; delay: string }[] = [
  { left: '12.5%', top: 7, color: 'var(--xm-red)', delay: '0s' },
  { left: '25%', top: 2, color: 'var(--xm-gold)', delay: '0.5s' },
  { left: '37.5%', top: 7, color: 'var(--xm-green)', delay: '1s' },
  { left: '50%', top: 2, color: 'var(--xm-blue)', delay: '0.25s' },
  { left: '62.5%', top: 7, color: 'var(--xm-red)', delay: '0.75s' },
  { left: '75%', top: 2, color: 'var(--xm-gold)', delay: '1.25s' },
  { left: '87.5%', top: 7, color: 'var(--xm-green)', delay: '0.4s' },
];

function Garland() {
  return (
    <div className="garland" aria-hidden="true">
      <svg className="garland__wire" viewBox="0 0 200 12" preserveAspectRatio="none">
        <path
          d="M0 2 Q25 12 50 2 Q75 12 100 2 Q125 12 150 2 Q175 12 200 2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {GARLAND_BULBS.map((bulb) => (
        <span
          key={bulb.left}
          className="garland__bulb"
          style={
            {
              left: bulb.left,
              top: bulb.top,
              '--bulb': bulb.color,
              animationDelay: bulb.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function RoomTile({
  room,
  onOpen,
  capIndex = 0,
}: {
  room: Room;
  onOpen(): void;
  /** Position in the grid — picks this tile's snow layer, so neighbours differ. */
  capIndex?: number;
}) {
  const { entities, call, pending, config } = useHass();
  const festive = useFestive();
  const tree = christmasTreeFor(room, config, entities);

  const glyphs = stateGlyphs(
    room,
    () => void call(toggleRoomLights(room.entities.lights, entities)),
    (entityId) => {
      // A second tap while the first is still in flight would only repeat it.
      if (!pending.has(entityId)) void call(toggleClimate(entityId, entities));
    },
    pending,
    tree,
    () => {
      if (tree) void call(toggleOnOff(tree.entityId, entities));
    },
  );

  const tile = (
    <div className="tile">
      <span className="tile__spine" style={{ background: room.tint }} />
      <HaIcon icon={room.icon} className="tile__glyph-bg" color={room.tint} />
      {tree?.on && <Garland />}

      {/* v7: a column pinned to the top-right corner, out of the flex flow, so
          three glyphs can never push the tile taller or clip at its bottom
          edge. A sibling of the tap area, not a child: a button inside a
          role="button" is nested interactive content. */}
      <div className="tile__glyphs">
        {glyphs.map((glyph) => (
          <GlyphView key={glyph.key} glyph={glyph} onOpenRoom={onOpen} />
        ))}
      </div>

      <div
        className="tile__body"
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen();
          }
        }}
        aria-label={`${room.name}, ${formatTemp(room.temperature)}`}
      >
        <div className="tile__name">{room.name}</div>

        <div className="tile__reading">
          <span className="tile__temp">{formatTemp(room.temperature)}</span>
          <span className="tile__hum">{formatHumidity(room.humidity)}</span>
        </div>
      </div>
    </div>
  );

  // The tile clips its own corners (and the watermark), so the snow that
  // overhangs its top edge sits on a wrapper instead. Only while festive: the
  // rest of the year the tile is the grid item, exactly as before.
  if (!festive) return tile;
  return (
    <div className="snow-slot">
      <SnowCap index={capIndex} />
      {tile}
    </div>
  );
}
