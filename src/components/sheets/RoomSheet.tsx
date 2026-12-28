import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { roomMedia } from '../../config/config';
import { useHass } from '../../ha/HassProvider';
import { fetchSparkline, seriesRange, sparklinePoints } from '../../ha/history';
import { openMoreInfo } from '../../ha/moreInfo';
import {
  formatHumidity,
  formatNumber,
  formatTemp,
  hvacMode,
  numericState,
} from '../../ha/selectors';
import {
  mediaPlayPause,
  mediaPlayPreset,
  mediaStep,
  mediaVolume,
  climateResumes,
  preferredHvacMode,
  setClimateTemperature,
  setHvacMode,
  setLightBrightness,
  toggleClimate,
  toggleLight,
  turnOnClimate,
} from '../../ha/services';
import type { HvacMode, Room, RoomClimate, RoomLight, RoomMedia } from '../../ha/types';
import { Icon } from '../../ui/Icon';
import { HVAC_ICONS, HVAC_ROW_LABELS, hvacLabel } from '../../ui/icons';
import { useLongPress } from '../../ui/useLongPress';
import { Sheet, SheetClose } from '../Sheet';
import { ChristmasTreeCard } from '../ChristmasTreeCard';
import { christmasTreeFor } from '../../ha/christmasTree';

/** A pointer that never travelled this far is a tap, not a drag. */
const TAP_SLOP_PX = 6;
/** Matches the browser's own press-and-hold convention (context menus, etc). */
const LONG_PRESS_MS = 500;

/**
 * The gesture the lamp rows and the climate row share: drag horizontally to set
 * a level, tap to toggle, hold to open HA's own more-info for the row's entity.
 * `value` is the confirmed level in percent; while a drag is in flight the
 * returned `percent` is the finger's instead, so the fill tracks it rather
 * than waiting on the round trip.
 *
 * `draggable` false makes the row tap-only — a lamp that merely switches must
 * never show a fill it can be left in the middle of. `longPressEntityId` is
 * `undefined` for a row that opens a picker instead of toggling directly (the
 * climate glyph does its own thing), never for the row itself.
 */
function useDragRow({
  value,
  draggable,
  longPressEntityId,
  onCommit,
  onTap,
}: {
  value: number;
  draggable: boolean;
  longPressEntityId?: string;
  onCommit(percent: number): void;
  /** Receives the percent under the finger, for rows a tap should jump to. */
  onTap(percent: number): void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; moved: boolean } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  // Drop the local preview once the real value lands — but never mid-drag, or
  // an unrelated state update would yank the fill out from under the finger.
  useEffect(() => {
    if (drag.current === null) setPreview(null);
  }, [value]);

  const percentAt = useCallback((clientX: number): number => {
    const rect = rowRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
  }, []);

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handlers = {
    onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
      // State first: if the capture below throws, the tap must still work.
      drag.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* capture is a nicety — the row still tracks without it */
      }
      if (longPressEntityId) {
        longPressFired.current = false;
        const target = event.currentTarget;
        longPressTimer.current = setTimeout(() => {
          longPressTimer.current = null;
          longPressFired.current = true;
          drag.current = null;
          setPreview(null);
          openMoreInfo(target, longPressEntityId);
        }, LONG_PRESS_MS);
      }
    },

    onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
      const state = drag.current;
      if (!state || state.pointerId !== event.pointerId) return;
      if (!state.moved && Math.abs(event.clientX - state.startX) <= TAP_SLOP_PX) return;
      state.moved = true;
      clearLongPress();
      if (draggable) setPreview(percentAt(event.clientX));
    },

    onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
      clearLongPress();
      const state = drag.current;
      drag.current = null;
      if (longPressFired.current) {
        longPressFired.current = false;
        return;
      }
      if (!state || state.pointerId !== event.pointerId) return;

      if (!state.moved) {
        setPreview(null);
        onTap(percentAt(event.clientX));
        return;
      }
      if (!draggable) {
        setPreview(null);
        return;
      }
      // One call, on release — a drag that wrote per frame would put a cloud
      // round trip behind every pixel.
      const percent = percentAt(event.clientX);
      setPreview(percent);
      onCommit(percent);
    },

    onPointerCancel() {
      clearLongPress();
      drag.current = null;
      setPreview(null);
    },
  };

  return { rowRef, percent: preview ?? value, dragging: preview !== null, handlers };
}

/* ── 24 h temperature line ────────────────────────────────────────────────
   A plain polyline in the room's tint. v1 embedded a Lovelace `history-graph`
   here, which is what made the card slow and unreadable on a phone.        */

function useSeries(entityId: string | undefined): number[] {
  const { backend, entities } = useHass();
  const [values, setValues] = useState<number[]>([]);

  useEffect(() => {
    if (!entityId) {
      setValues([]);
      return;
    }
    let cancelled = false;
    const load = () => {
      fetchSparkline(backend, entityId).then((next) => {
        if (!cancelled) setValues(next);
      });
    };
    load();
    // The fetch is cached for five minutes; re-ask at that cadence.
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [backend, entityId]);

  const current = entityId ? numericState(entities[entityId]) : undefined;

  // The last point is the live reading, so the line never lags the header.
  return useMemo(
    () => (values.length === 0 || current === undefined ? values : [...values.slice(0, -1), current]),
    [values, current],
  );
}

function HistoryLine({ room }: { room: Room }) {
  const series = useSeries(room.entities.temperature);
  const points = sparklinePoints(series);
  const range = seriesRange(series);

  if (!points) return null;

  return (
    <div className="spark">
      <svg
        className="spark__svg"
        viewBox="0 0 100 24"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline
          points={points}
          fill="none"
          stroke={room.tint}
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="spark__stats">
        <span className="spark__hi">{range ? formatTemp(range.max, 1) : ''}</span>
        <span>{range ? formatTemp(range.min, 1) : ''}</span>
        <span>24 u</span>
      </div>
    </div>
  );
}

/* ── per-lamp rows ────────────────────────────────────────────────────────
   Drag sets the level, tap toggles. A lamp that only switches gets neither a
   fill it can land between nor an `ew-resize` cursor promising one.        */

function LampRow({ light }: { light: RoomLight }) {
  const { entities, call } = useHass();

  const commit = (percent: number) => void call(setLightBrightness(light.entityId, percent));
  const toggle = () => void call(toggleLight(light.entityId, entities));

  const { rowRef, percent, handlers } = useDragRow({
    value: light.brightness,
    draggable: light.dimmable,
    longPressEntityId: light.entityId,
    onCommit: commit,
    onTap: toggle,
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
      return;
    }
    if (!light.dimmable) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      commit(light.brightness + (event.key === 'ArrowRight' ? 5 : -5));
    }
  };

  const value = light.on ? (light.dimmable ? `${Math.round(percent)}%` : 'aan') : 'uit';

  return (
    <div
      ref={rowRef}
      className={`lamp${light.dimmable ? ' lamp--dimmable' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`${light.name} ${value}`}
      aria-pressed={light.on}
      onKeyDown={onKeyDown}
      {...handlers}
    >
      <div className="lamp__fill" style={{ width: `${percent}%` }} />
      <div className="lamp__row">
        <span className="lamp__name">{light.name}</span>
        <span className="lamp__kind">{light.dimmable ? 'dimbaar' : 'aan/uit'}</span>
        <span className="lamp__value">{value}</span>
      </div>
    </div>
  );
}

/* ── climate ──────────────────────────────────────────────────────────────  */

/** The order the mode picker offers, ahead of anything else the unit reports. */
const PICKER_MODES = ['cool', 'heat', 'dry', 'fan_only'];

/**
 * The picker's options: the design's four, filtered to what this unit says it
 * can do, then anything else it reports (`auto`, `heat_cool`), and `Uit` last.
 * Offering a mode the unit does not have would send a command it rejects.
 */
function pickerModes(modes: string[]): string[] {
  const has = new Set(modes);
  return [
    ...PICKER_MODES.filter((mode) => has.has(mode)),
    ...modes.filter((mode) => mode !== 'off' && !PICKER_MODES.includes(mode)),
    'off',
  ];
}

/**
 * One row for the whole unit: the fill is the setpoint on the unit's own
 * temperature track, dragging it sets the temperature, tapping the row switches
 * the unit, and the glyph opens the mode picker.
 *
 * Nothing here cycles. Every mode change on this system is a cloud round trip,
 * so the only three things that send a command are a pick in the picker, a tap,
 * and the release of a drag.
 */
function ClimateRow({ climate }: { climate: RoomClimate }) {
  const { entities, call, pending } = useHass();
  const { entityId, mode, modeId, modes, target, min, max, step } = climate;
  // Switching on waits for the unit to say which mode it resumed.
  const busy = pending.has(entityId);
  const [pickerOpen, setPickerOpen] = useState(false);
  const on = mode !== 'off';

  // A unit that reports a degenerate range would divide by zero below.
  const span = max > min ? max - min : 14;
  const toPercent = (celsius: number) => ((celsius - min) / span) * 100;
  const toCelsius = (percent: number) => {
    const raw = min + (percent / 100) * span;
    return Math.min(max, Math.max(min, Math.round(raw / step) * step));
  };

  const commit = (percent: number) => {
    const next = toCelsius(percent);
    void (async () => {
      // A drag on a unit that is off means "run at this" — switch it on first.
      if (!on) await call(turnOnClimate(entityId, entities));
      await call(setClimateTemperature(entityId, next));
    })();
  };

  const toggle = () => {
    // A second tap while the first is still in flight would only repeat it.
    if (!busy) void call(toggleClimate(entityId, entities));
  };

  const { rowRef, percent, dragging, handlers } = useDragRow({
    // Off has no setpoint to show, so the track reads empty until it is on.
    value: on && target !== undefined ? Math.max(0, Math.min(100, toPercent(target))) : 0,
    draggable: true,
    longPressEntityId: entityId,
    onCommit: commit,
    onTap: toggle,
  });

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggle();
      return;
    }
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const from = target ?? min;
    const next = Math.min(max, Math.max(min, from + (event.key === 'ArrowRight' ? step : -step)));
    if (next !== target) void call(setClimateTemperature(entityId, next));
  };

  // While the unit is off, a drag previews the mode it is about to come back in
  // — neutral for a unit that resumes its own, since that is not known yet.
  const fillMode: HvacMode = on
    ? mode
    : climateResumes(entities, entityId)
      ? 'other'
      : hvacMode(preferredHvacMode(entities, entityId));
  const shownTarget = dragging ? toCelsius(percent) : target;

  // The glyph sits on top of the drag surface, so it has to stop the pointer
  // stream as well as the click: stopping `click` alone leaves the row's own
  // handlers firing underneath, and every mode tap would also toggle power.
  const swallow = (event: React.PointerEvent<HTMLButtonElement>) => event.stopPropagation();

  return (
    <div className="climate">
      <div
        ref={rowRef}
        className="climate__row"
        role="button"
        tabIndex={0}
        aria-label={`Airco ${on ? HVAC_ROW_LABELS[mode].toLowerCase() : 'uit'}${
          target === undefined ? '' : `, ${formatTemp(target, 1)}`
        }`}
        aria-pressed={on}
        aria-busy={busy || undefined}
        onKeyDown={onKeyDown}
        {...handlers}
      >
        <div
          className={`climate__fill climate__fill--${fillMode}`}
          style={{ width: `${percent}%` }}
        />
        <div className="climate__body">
          <button
            type="button"
            className={`climate__glyph${on ? ` climate__glyph--${mode}` : ''}${
              busy ? ' climate__glyph--busy' : ''
            }`}
            aria-label="Modus kiezen"
            aria-expanded={pickerOpen}
            onClick={(event) => {
              event.stopPropagation();
              setPickerOpen((open) => !open);
            }}
            onPointerDown={swallow}
            onPointerMove={swallow}
            onPointerUp={swallow}
          >
            <Icon name={HVAC_ICONS[mode]} size={18} />
          </button>

          <span className="climate__mode">{HVAC_ROW_LABELS[mode]}</span>
          <span className="climate__hint">
            {on ? `sleep ${formatNumber(min)}–${formatNumber(max)}°` : 'tik = aan'}
          </span>
          <span className="climate__target">
            {shownTarget === undefined ? '—' : formatTemp(shownTarget, 1)}
          </span>
        </div>
      </div>

      {pickerOpen && (
        <div className="picker picker--climate" role="group" aria-label="Modus">
          {pickerModes(modes).map((value) => {
            const active = value === 'off' ? !on : value === modeId;
            return (
              <button
                key={value}
                type="button"
                className={`picker__option picker__option--${hvacMode(value)}${
                  active ? ' picker__option--on' : ''
                }`}
                aria-pressed={active}
                onClick={() => {
                  setPickerOpen(false);
                  // Picking what it is already doing is not worth a round trip.
                  if (!active) void call(setHvacMode(entityId, value));
                }}
              >
                {hvacLabel(value)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── media ────────────────────────────────────────────────────────────────  */

/**
 * The volume track, in the lamp rows' language: drag the fill to set the
 * level, tap to jump straight to that point — there is nothing here to
 * toggle, so unlike the lamp and climate rows a tap is just a zero-travel
 * drag rather than a switch.
 *
 * `max` caps the *usable* range at less than 100 for a player that is loud
 * enough well before the top of its own scale — the track still spans the
 * full row, just over 0–max instead of 0–100, so a speaker capped at 20 gets
 * the whole width to move in rather than a sliver at the start of it.
 */
function VolumeRow({ entityId, volume, max }: { entityId: string; volume: number; max: number }) {
  const { call } = useHass();

  const setVolume = (next: number) =>
    void call(mediaVolume(entityId, Math.max(0, Math.min(max, Math.round(next)))));

  // The hook's own `percent` is a position on the row, not a volume — it only
  // equals the real value when max is 100.
  const commitTrack = (trackPercent: number) => setVolume((trackPercent / 100) * max);

  const { rowRef, percent, dragging, handlers } = useDragRow({
    value: max > 0 ? Math.max(0, Math.min(100, (volume / max) * 100)) : 0,
    draggable: true,
    onCommit: commitTrack,
    onTap: commitTrack,
  });

  // While dragging, read the finger's position back out as a volume so the
  // number keeps up with the fill instead of lagging a round trip behind it.
  const shown = dragging ? Math.round((percent / 100) * max) : volume;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    setVolume(volume + (event.key === 'ArrowRight' ? 5 : -5));
  };

  return (
    <div
      ref={rowRef}
      className="volume"
      role="slider"
      tabIndex={0}
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={shown}
      onKeyDown={onKeyDown}
      {...handlers}
    >
      <div className="volume__fill" style={{ width: `${percent}%` }} />
      <div className="volume__row">
        <Icon name="volume" size={16} />
        <span className="volume__value">{shown}%</span>
      </div>
    </div>
  );
}

function MediaRow({ areaId, media }: { areaId: string; media: RoomMedia }) {
  const { entities, config, call } = useHass();
  const { entityId, playing, station, volume } = media;
  const { presets, maxVolume = 100 } = roomMedia(config, areaId, entityId);
  const longPress = useLongPress({ entityId });

  return (
    <div className="media">
      <div className="media__row">
        <div
          className="media__names"
          onPointerDown={longPress.onPointerDown}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
        >
          <div className="media__station">{station}</div>
          <div className="media__state">{`${playing ? 'Speelt' : 'Gepauzeerd'} · ${entityId}`}</div>
        </div>
        <button
          type="button"
          className="media__btn"
          aria-label="Vorige"
          onClick={() => void call(mediaStep(entityId, 'previous'))}
        >
          <Icon name="skipPrevious" size={16} />
        </button>
        <button
          type="button"
          className={`media__btn media__btn--play${playing ? ' media__btn--playing' : ''}`}
          aria-label={playing ? 'Pauzeren' : 'Spelen'}
          onClick={() => void call(mediaPlayPause(entityId, entities))}
        >
          <Icon name={playing ? 'pause' : 'play'} size={17} />
        </button>
        <button
          type="button"
          className="media__btn"
          aria-label="Volgende"
          onClick={() => void call(mediaStep(entityId, 'next'))}
        >
          <Icon name="skipNext" size={16} />
        </button>
      </div>

      {volume !== undefined && (
        <VolumeRow entityId={entityId} volume={volume} max={maxVolume} />
      )}

      {presets.length > 0 && (
        <div className="media__presets">
          {presets.map((preset) => (
            <button
              key={preset.media_content_id}
              type="button"
              className={`media__preset${station === preset.name ? ' media__preset--on' : ''}`}
              onClick={() => void call(mediaPlayPreset(entityId, preset))}
            >
              {preset.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Everything the tile cannot hold — and nothing more. No Lovelace embeds: the
 * only chart in here is the room's own temperature line.
 */
export function RoomSheet({ room, onClose }: { room: Room; onClose(): void }) {
  const { config, entities } = useHass();
  const tree = christmasTreeFor(room, config, entities);
  const reading = [
    room.temperature === undefined ? undefined : formatTemp(room.temperature, 1),
    room.humidity === undefined ? undefined : formatHumidity(room.humidity),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Sheet onClose={onClose} labelledBy="room-sheet-title">
      <div className="sheet__head">
        <span className="sheet__bar" style={{ background: room.tint }} />
        <div className="sheet__titles">
          <div className="sheet__title" id="room-sheet-title">
            {room.name}
          </div>
          {reading && <div className="sheet__subtitle">{reading}</div>}
        </div>
        <SheetClose onClose={onClose} />
      </div>

      <HistoryLine room={room} />

      {room.lights.length > 0 && (
        <div className="sheet__list">
          {room.lights.map((light) => (
            <LampRow key={light.entityId} light={light} />
          ))}
        </div>
      )}

      {/* v9: right under the lamps — it is one more light in the room. */}
      {tree && <ChristmasTreeCard tree={tree} />}

      {room.climate && <ClimateRow climate={room.climate} />}
      {room.media && <MediaRow areaId={room.id} media={room.media} />}
    </Sheet>
  );
}
