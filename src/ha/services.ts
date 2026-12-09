import type { MediaPreset } from '../config/config';
import type { HaBackend, HassEntities } from './types';

/**
 * Every write the dashboard makes. Each returns the optimistic patch to apply
 * locally so the UI flips on tap and the incoming `state_changed` only confirms
 * what is already on screen.
 */
export interface OptimisticPatch {
  entityId: string;
  state?: string;
  attributes?: Record<string, unknown>;
}

export interface ServiceCall {
  domain: string;
  service: string;
  data?: Record<string, unknown>;
  target?: Record<string, unknown>;
  optimistic: OptimisticPatch[];
  /**
   * Entities whose outcome cannot be predicted, so there is nothing to flip
   * optimistically. They are marked pending until their state changes instead,
   * so the tap still visibly lands.
   */
  pending?: string[];
}

/** Flips an `input_boolean` — the Instellingen kiosk switch. */
export function toggleInputBoolean(entityId: string, states: HassEntities): ServiceCall {
  return {
    domain: 'input_boolean',
    service: 'toggle',
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: states[entityId]?.state === 'on' ? 'off' : 'on' }],
  };
}

/**
 * Switches any plain on/off entity — the Christmas tree's plug, whichever
 * domain it lives in (`switch`, `light`, `input_boolean` all take
 * `turn_on`/`turn_off`). An explicit on/off rather than `toggle`, so the
 * optimistic flip and what HA is asked to do can never disagree.
 */
export function toggleOnOff(entityId: string, states: HassEntities): ServiceCall {
  const domain = entityId.split('.')[0] ?? 'switch';
  const next = states[entityId]?.state === 'on' ? 'off' : 'on';
  return {
    domain,
    service: next === 'on' ? 'turn_on' : 'turn_off',
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: next }],
  };
}

/** Lights in a room: if any is on, turn them all off; else turn them all on. */
export function toggleRoomLights(lightIds: string[], states: HassEntities): ServiceCall | null {
  if (lightIds.length === 0) return null;
  const anyOn = lightIds.some((id) => states[id]?.state === 'on');
  const next = anyOn ? 'off' : 'on';
  return {
    domain: 'light',
    service: anyOn ? 'turn_off' : 'turn_on',
    target: { entity_id: lightIds },
    optimistic: lightIds.map((entityId) => ({ entityId, state: next })),
  };
}

export function toggleLight(entityId: string, states: HassEntities): ServiceCall {
  const next = states[entityId]?.state === 'on' ? 'off' : 'on';
  return {
    domain: 'light',
    service: next === 'on' ? 'turn_on' : 'turn_off',
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: next }],
  };
}

/**
 * Drag on a per-lamp row. 0 turns the lamp off outright: `brightness_pct: 0` is
 * rejected by some integrations and merely ignored by others.
 */
export function setLightBrightness(entityId: string, percent: number): ServiceCall {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  if (clamped === 0) {
    return {
      domain: 'light',
      service: 'turn_off',
      target: { entity_id: entityId },
      optimistic: [{ entityId, state: 'off', attributes: { brightness: 0 } }],
    };
  }
  return {
    domain: 'light',
    service: 'turn_on',
    data: { brightness_pct: clamped },
    target: { entity_id: entityId },
    optimistic: [
      { entityId, state: 'on', attributes: { brightness: Math.round((clamped / 100) * 255) } },
    ],
  };
}

/** `ClimateEntityFeature.TURN_ON` in a climate entity's `supported_features`. */
const CLIMATE_TURN_ON = 256;

/**
 * Whether the unit takes `climate.turn_on`. Those that do are switched on with
 * it, which leaves the mode to the integration — Daikin Onecta only flips the
 * power, so the unit resumes whatever it was doing before it went off.
 */
export function climateResumes(states: HassEntities, entityId: string): boolean {
  const features = Number(states[entityId]?.attributes?.supported_features);
  return Number.isFinite(features) && (features & CLIMATE_TURN_ON) !== 0;
}

/**
 * The mode to switch on in for a unit without `climate.turn_on`: nothing
 * remembers what it ran last, so `cool` where offered, else its first mode.
 */
export function preferredHvacMode(states: HassEntities, entityId: string): string {
  const modes = states[entityId]?.attributes?.hvac_modes;
  const list = Array.isArray(modes) ? (modes as string[]) : [];
  return list.find((mode) => mode === 'cool') ?? list.find((mode) => mode !== 'off') ?? 'cool';
}

/**
 * Switches a unit that is off back on. No optimistic state for a unit that
 * resumes: the mode it comes back in is not known until HA reports it, so it
 * is marked pending and the glyph pulses until then.
 */
export function turnOnClimate(entityId: string, states: HassEntities): ServiceCall {
  if (!climateResumes(states, entityId)) {
    return setHvacMode(entityId, preferredHvacMode(states, entityId));
  }
  return {
    domain: 'climate',
    service: 'turn_on',
    target: { entity_id: entityId },
    optimistic: [],
    pending: [entityId],
  };
}

/** Straight to a mode — what the sheet's dropdown writes. */
export function setHvacMode(entityId: string, mode: string): ServiceCall {
  return {
    domain: 'climate',
    service: 'set_hvac_mode',
    data: { hvac_mode: mode },
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: mode }],
  };
}

/**
 * The AC chip on a tile, and the power button in its sheet. Off is off for
 * every unit; on is `turnOnClimate`. The dropdown in the sheet is how you
 * change modes.
 */
export function toggleClimate(entityId: string, states: HassEntities): ServiceCall {
  const current = states[entityId]?.state;
  const on = current !== undefined && current !== 'off';
  return on ? setHvacMode(entityId, 'off') : turnOnClimate(entityId, states);
}

export function setClimateTemperature(entityId: string, temperature: number): ServiceCall {
  return {
    domain: 'climate',
    service: 'set_temperature',
    data: { temperature },
    target: { entity_id: entityId },
    optimistic: [{ entityId, attributes: { temperature } }],
  };
}

export function mediaPlayPause(entityId: string, states: HassEntities): ServiceCall {
  const playing = states[entityId]?.state === 'playing';
  return {
    domain: 'media_player',
    service: 'media_play_pause',
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: playing ? 'paused' : 'playing' }],
  };
}

export function mediaStep(entityId: string, direction: 'next' | 'previous'): ServiceCall {
  return {
    domain: 'media_player',
    service: direction === 'next' ? 'media_next_track' : 'media_previous_track',
    target: { entity_id: entityId },
    optimistic: [],
  };
}

export function mediaVolume(entityId: string, percent: number): ServiceCall {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  return {
    domain: 'media_player',
    service: 'volume_set',
    data: { volume_level: clamped / 100 },
    target: { entity_id: entityId },
    optimistic: [{ entityId, attributes: { volume_level: clamped / 100 } }],
  };
}

export function mediaPlayPreset(entityId: string, preset: MediaPreset): ServiceCall {
  return {
    domain: 'media_player',
    service: 'play_media',
    data: {
      media_content_type: preset.media_content_type,
      media_content_id: preset.media_content_id,
    },
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: 'playing', attributes: { media_title: preset.name } }],
  };
}

export type AlarmAction =
  | 'disarm'
  | 'arm_home'
  | 'arm_away'
  | 'arm_night'
  | 'arm_vacation'
  | 'arm_custom_bypass';

/**
 * What the panel is expected to report next. Never the armed state itself: HA
 * runs an exit delay and reports `arming` through it, so painting `armed_away`
 * optimistically would show the house as secured while the door is still open.
 * The chip shows `arming` until the panel says otherwise — and if the panel
 * rejects the call (wrong code, open zone), the overlay is dropped and the
 * previous state comes back with a toast.
 */
const ALARM_PENDING: Record<AlarmAction, string> = {
  disarm: 'disarmed',
  arm_home: 'arming',
  arm_away: 'arming',
  arm_night: 'arming',
  arm_vacation: 'arming',
  arm_custom_bypass: 'arming',
};

export function alarmCommand(entityId: string, action: AlarmAction, code?: string): ServiceCall {
  return {
    domain: 'alarm_control_panel',
    service: `alarm_${action}`,
    data: code ? { code } : {},
    target: { entity_id: entityId },
    optimistic: [{ entityId, state: ALARM_PENDING[action] }],
  };
}

export async function execute(backend: HaBackend, call: ServiceCall): Promise<void> {
  await backend.callService(call.domain, call.service, call.data, call.target);
}
