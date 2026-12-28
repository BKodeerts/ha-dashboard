import {
  isRecord,
  normalizePowerDevice,
  roomMedia,
  type ConfigLayer,
  type LovelaceCardConfig,
  type MediaPreset,
  type PowerDeviceEntry,
  type RoomConfig,
} from './config';

/** What the clean-up needs to know about an area: its media players, auto-pick first. */
export interface CardArea {
  id: string;
  name: string;
  players: string[];
}

/** Nothing reads these any more, so the editor doesn't keep them alive. */
const DEAD_KEYS = ['car', 'theme', 'palette'];

/** The keys this dashboard owns, in the order they are written. */
const OWN_KEYS = [
  'favouriteAreas',
  'roomOrder',
  'areaTint',
  'tracked',
  'alarmEntity',
  'weatherEntity',
  'staleDevicesEntity',
  'recorderKeepDays',
  'kioskEntity',
  'rooms',
  'power',
  'christmasTree',
  'mediaEntity',
  'mediaPresets',
  'mediaMaxVolume',
];

/** Drops everything that says nothing: `''`, `null`, `[]`, `{}`, and what becomes empty by it. */
function prune(value: unknown): unknown {
  if (value === null || value === '') return undefined;
  if (Array.isArray(value)) return value.length > 0 ? value : undefined;
  if (!isRecord(value)) return value;
  const entries = Object.entries(value)
    .map(([key, child]) => [key, prune(child)] as const)
    .filter(([, child]) => child !== undefined);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? { ...value } : {});

/**
 * The card config the way it should be written: one block per room instead of
 * the three pre-`rooms` maps, no empty leftovers, no keys nothing reads.
 *
 * Only ever changes how a choice is spelled, never the choice: a preset list
 * for a player no room uses has no room to move to, so it stays where it is,
 * and keys that aren't ours (`grid_options`, `visibility`, …) pass untouched.
 */
export function tidyCardConfig(config: LovelaceCardConfig, areas: CardArea[]): LovelaceCardConfig {
  const { type, ...source } = config;
  const legacy = {
    mediaEntity: recordOf(source.mediaEntity),
    mediaPresets: recordOf(source.mediaPresets),
    mediaMaxVolume: recordOf(source.mediaMaxVolume),
  };
  const before = { rooms: recordOf(source.rooms), ...structuredClone(legacy) } as Pick<
    ConfigLayer,
    'rooms' | 'mediaEntity' | 'mediaPresets' | 'mediaMaxVolume'
  >;
  const rooms = recordOf(source.rooms);

  for (const area of areas) {
    const { player, presets, maxVolume } = roomMedia(before, area.id, area.players[0]);
    if (!player) continue;
    // `undefined` after the spread clears a key that turned out to say nothing.
    const room: RoomConfig = {
      ...(before.rooms?.[area.id] ?? {}),
      player: before.rooms?.[area.id]?.player || before.mediaEntity?.[area.id] || undefined,
      maxVolume: maxVolume === 100 ? undefined : maxVolume,
      presets: presets.filter((preset) => preset.media_content_id),
    };
    rooms[area.id] = room;
    // Read from `before`, so a player two rooms share reaches both of them.
    delete legacy.mediaEntity[area.id];
    delete legacy.mediaPresets[player];
    delete legacy.mediaMaxVolume[player];
  }

  const power = recordOf(source.power);
  if (power.minWatts === 0) delete power.minWatts;
  if (Array.isArray(power.devices)) {
    power.devices = (power.devices as PowerDeviceEntry[])
      .map(normalizePowerDevice)
      .filter((device) => device?.entityId)
      .map((device) => (device.name ? device : device.entityId));
  }

  // The tree's area may be written as a name; the area picker only knows ids.
  const tree = recordOf(source.christmasTree);
  if (typeof tree.area === 'string') {
    const wanted = tree.area.trim().toLowerCase();
    const match =
      areas.find((area) => area.id.toLowerCase() === wanted) ??
      areas.find((area) => area.name.toLowerCase() === wanted);
    if (match) tree.area = match.id;
  }

  const own: Record<string, unknown> = {
    ...source,
    ...legacy,
    rooms,
    power,
    christmasTree: tree,
  };
  const next: LovelaceCardConfig = { type };
  for (const key of OWN_KEYS) {
    const value = prune(own[key]);
    if (value !== undefined) next[key] = value;
  }
  for (const [key, value] of Object.entries(source)) {
    if (!OWN_KEYS.includes(key) && !DEAD_KEYS.includes(key)) next[key] = value;
  }
  return next;
}

/** A room as the form sees it: its config plus two fields that are never stored. */
export interface RoomForm extends RoomConfig {
  /** The player in effect, auto-pick included — what the media browser opens on. */
  effectivePlayer?: string;
  /** Whatever was just picked in the media browser; becomes a preset. */
  pick?: MediaPick | undefined;
}

/** What HA's media selector reports. */
export interface MediaPick {
  media_content_id?: string;
  media_content_type?: string;
  metadata?: { title?: string };
}

/** Card config → form data. */
export function toForm(config: LovelaceCardConfig, areas: CardArea[]): Record<string, unknown> {
  const tidy = tidyCardConfig(config, areas);
  const layer = tidy as ConfigLayer;
  const rooms: Record<string, RoomForm> = {};
  for (const area of areas) {
    const { player } = roomMedia(layer, area.id, area.players[0]);
    rooms[area.id] = { ...layer.rooms?.[area.id], ...(player ? { effectivePlayer: player } : {}) };
  }
  return {
    ...tidy,
    rooms: { ...layer.rooms, ...rooms },
    power: {
      ...layer.power,
      ...(layer.power?.devices ? { devices: layer.power.devices.map(normalizePowerDevice) } : {}),
    },
  };
}

/** Form data → card config, tidied. */
export function fromForm(form: Record<string, unknown>, areas: CardArea[]): LovelaceCardConfig {
  const rooms: Record<string, RoomConfig> = {};
  for (const [id, value] of Object.entries(recordOf(form.rooms))) {
    if (!isRecord(value)) continue;
    const { effectivePlayer: _player, pick, ...room } = value as RoomForm;
    if (pick?.media_content_id && pick.media_content_type) {
      const preset: MediaPreset = {
        name: pick.metadata?.title || pick.media_content_id,
        media_content_id: pick.media_content_id,
        media_content_type: pick.media_content_type,
      };
      room.presets = [...(room.presets ?? []), preset];
    }
    rooms[id] = room;
  }
  return tidyCardConfig({ ...form, rooms } as unknown as LovelaceCardConfig, areas);
}
