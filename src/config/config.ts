import type { EnergyPrefs } from '../ha/energyPrefs';
import type { AreaRegistryEntry, HassEntities } from '../ha/types';

/**
 * Everything that is a per-user preference rather than Home Assistant state.
 *
 * Stored in Home Assistant itself, against the logged-in account — see
 * `ha/configStore.ts`. It is deliberately not YAML: changing a favourite or a
 * tint should never mean editing a config file and restarting HA. It is no
 * longer browser-local either, so the same account gets the same dashboard on
 * every device, and two accounts sharing a tablet get their own.
 */
export interface DashboardConfig {
  /** Area ids sorted to the front of the room grid. */
  favouriteAreas: string[];
  /** Tint spine colour per area id. */
  areaTint: Record<string, string>;
  /** Explicit ordering of area ids; unknown areas keep registry order after these. */
  roomOrder: string[];
  /** Colour scheme. `auto` follows Home Assistant's own light/dark setting. */
  theme: ThemeSetting;
  /**
   * Where the surfaces and text colours come from. `ha` reads them off Home
   * Assistant's active theme, so the dashboard matches the frontend around it;
   * `design` keeps the v2 handoff's palette regardless of the theme.
   *
   * Outside a panel there is no HA theme to read, and `ha` paints the handoff
   * palette anyway — see the `[data-palette='ha']` block in styles.css.
   */
  palette: PaletteSetting;
  /**
   * The `person.*` entity whose chip sits at the top right — **at most one**:
   * the v5 header (`TopLine`) only ever renders `people[0]`, so a second entry
   * here would be stored but never shown.
   *
   * Who *you* are is not stored — v4 reads it off the logged-in Home Assistant
   * account (see `currentPerson` in `ha/selectors.ts`). A household of five
   * people has five accounts; asking each of them to pick themselves out of a
   * list is a setting that can be wrong.
   */
  tracked: string[];
  /** Entity overrides. Left empty, each is auto-detected from the state machine. */
  alarmEntity?: string;
  weatherEntity?: string;
  /**
   * The sensor the Netwerk tab reads for what's gone quiet — see `ha/stale.ts`.
   * Defaults to `sensor.disconnected_devices`; point it at a differently named
   * template sensor without touching code. Its `entities` attribute must still
   * be a list of entity ids, grouped by device the same way.
   */
  staleDevicesEntity?: string;
  /**
   * Home Assistant's `recorder: purge_keep_days` — HA doesn't expose it over
   * the socket. The Netwerk tab uses it as the floor for a "last seen"
   * tracker whose last timestamp has already been purged. Defaults to HA's
   * own default, 10.
   */
  recorderKeepDays?: number;
  /**
   * The `input_boolean` the Instellingen "Kioskmodus" switch flips. The
   * dashboard doesn't hide HA's header and sidebar itself — the kiosk-mode
   * plugin (HACS) does, keyed on this entity in its own YAML. Defaults to
   * `input_boolean.kiosk_mode`; the section hides when the entity is missing.
   */
  kioskEntity?: string;
  /**
   * v9: the Christmas tree — a string of lights in a plain on/off smart plug,
   * and the area it stands in. Card config only, on purpose: which spare plug
   * the tree hangs off this year is a household fact, not a per-account
   * preference, so it is in the card editor but not in the in-app settings. Absent, empty, or naming
   * an entity HA doesn't have: nothing is shown. See `ha/christmasTree.ts`.
   */
  christmasTree?: ChristmasTreeConfig;
  /**
   * Household choices per room, keyed by area id: which player the room card
   * shows, how loud its slider goes, and its presets. Card YAML only. Read it
   * through `roomMedia` below rather than directly — that also covers the
   * three pre-`rooms` maps further down.
   */
  rooms: Record<string, RoomConfig | null | undefined>;
  /**
   * Superseded by `rooms.<area>.player`; still read, and folded into `rooms` by
   * the card editor on the first edit (see `config/cardConfig.ts`).
   *
   * Media player per area id, overriding the auto-pick (the first
   * `media_player.*` the area's registry happens to list — a TV can easily
   * beat a Sonos this way).
   */
  mediaEntity: Record<string, string | undefined>;
  power: {
    solar?: string;
    consumption?: string;
    /** Positive = importing from grid. Optional: derived from solar − consumption. */
    grid?: string;
    /**
     * The devices tracked by the trend chart and, when they're actually
     * drawing something, "apparaten nu" — an explicit list of live
     * power-sensor entity ids, in the order the trend chart should draw
     * them. Set here to override the default of reading the "Individual
     * devices" set up under Settings → Dashboards → Energy live through
     * `energy/get_prefs` (see `ha/energyPrefs.ts`) — useful for a household
     * that wants a subset of that list tracked, in a different order, on
     * this dashboard specifically. The card's GUI editor only offers
     * entities already in that HA list; any live power sensor is fair game
     * hand-written in the card's own YAML.
     *
     * Being tracked is not the same as being on "apparaten nu" — see
     * `PowerInfo.trend` vs `.loads` in `selectors.ts`: the trend chart shows
     * every tracked device at every wattage, but the "now" list only shows
     * the ones actually drawing something, same as the auto-detected list.
     *
     * An entry is either just the entity id, or `{ entityId, name }` to show
     * something shorter than the entity's own friendly name — "TV" instead of
     * "TV power". There is no icon override: the row already shows whatever
     * icon the entity itself carries (see `PowerLoad.icon` in `selectors.ts`).
     */
    devices?: PowerDeviceEntry[];
    /** Loads reading under this many watts drop off "apparaten nu" — the noise floor. */
    minWatts: number;
  };
  /**
   * What used to feed the Auto tab, removed in v7. Still parsed so an existing
   * card YAML that sets it keeps loading; nothing reads it any more.
   */
  car: {
    name?: string;
    battery?: string;
    range?: string;
  };
  /** Superseded by `rooms.<area>.presets`. Radio presets per media_player entity id. */
  mediaPresets: Record<string, MediaPreset[]>;
  /**
   * Superseded by `rooms.<area>.maxVolume`.
   *
   * Caps the volume slider's usable range per media_player entity id, in
   * percent — a speaker that is plenty loud at 20 shouldn't spend the rest of
   * the track on volume nobody uses. The slider still shows and sends the
   * player's real `volume_level`; only the drag range is scaled down, so the
   * full width covers 0–cap instead of 0–100. Absent — or explicitly
   * `undefined`, which clears a room's override the same way `mediaEntity`
   * does — means 100: the whole range, same as today.
   */
  mediaMaxVolume: Record<string, number | undefined>;
}

export interface ChristmasTreeConfig {
  /** The plug the tree is in: any on/off entity — `switch.*`, `light.*`, `input_boolean.*`. */
  entity?: string;
  /** Area id (or area name) of the room the tree stands in. Defaults to `living`. */
  area?: string;
}

/** One room's block under `rooms:`. Everything left out falls back to auto. */
export interface RoomConfig {
  /** The `media_player.*` on the room card; default: the area's first one. */
  player?: string;
  /** Top of the volume slider, in percent; default 100. */
  maxVolume?: number;
  presets?: MediaPreset[];
}

export interface MediaPreset {
  name: string;
  media_content_id: string;
  media_content_type: string;
}

/** One `power.devices` entry — a bare entity id, or one with its label overridden. */
export type PowerDeviceEntry = string | { entityId: string; name?: string };

/** `PowerDeviceEntry` in its long form, whichever shorthand it was written in. */
export function normalizePowerDevice(entry: PowerDeviceEntry): { entityId: string; name?: string } {
  return typeof entry === 'string' ? { entityId: entry } : entry;
}

export type LovelaceCardConfig = { type: string } & Record<string, unknown>;

export type ThemeSetting = 'auto' | 'light' | 'dark';

export const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'auto', label: 'Volg HA' },
  { value: 'light', label: 'Licht' },
  { value: 'dark', label: 'Donker' },
];

export type PaletteSetting = 'ha' | 'design';

export const PALETTES: { value: PaletteSetting; label: string }[] = [
  { value: 'ha', label: 'Home Assistant' },
  { value: 'design', label: 'Ontwerp' },
];

/**
 * The eight room tints: popping pastels about 45° apart on the hue wheel, so
 * no two rooms share a colour family and blue appears exactly once. One list
 * for both the defaults below and the Instellingen tint picker, so every
 * room's colour is always one the picker can show as selected.
 */
const PASTEL = {
  coral: 'oklch(0.76 0.13 25)',
  apricot: 'oklch(0.82 0.11 70)',
  butter: 'oklch(0.87 0.13 100)',
  mint: 'oklch(0.81 0.13 155)',
  aqua: 'oklch(0.80 0.10 190)',
  cornflower: 'oklch(0.72 0.12 262)',
  lavender: 'oklch(0.74 0.12 305)',
  bubblegum: 'oklch(0.78 0.12 350)',
};

/** Picker order: the hue wheel, 4 × 2. */
export const TINTS: string[] = Object.values(PASTEL);

/**
 * Defaults for the rooms we know by name — personal rooms distinct, wet rooms
 * cool, dry rooms warm. Nine rooms, eight tints: the toilet shares the
 * bathroom's aqua.
 */
const TINT_BY_NAME: Record<string, string> = {
  living: PASTEL.apricot,
  bureau: PASTEL.butter,
  dressing: PASTEL.coral,
  slaapkamer: PASTEL.lavender,
  clara: PASTEL.bubblegum,
  oliver: PASTEL.mint,
  badkamer: PASTEL.aqua,
  waskot: PASTEL.cornflower,
  toilet: PASTEL.aqua,
};

export const DEFAULT_CONFIG: DashboardConfig = {
  favouriteAreas: [],
  tracked: [],
  areaTint: {},
  roomOrder: [],
  rooms: {},
  mediaEntity: {},
  theme: 'auto',
  palette: 'ha',
  power: { minWatts: 0 },
  car: {},
  mediaPresets: {},
  mediaMaxVolume: {},
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * One layer of the config, holding only what was explicitly set on it.
 *
 * The dashboard stacks three: defaults ← the card's own YAML (household-wide,
 * hand-written or the visual editor) ← account. A layer must never materialise
 * the defaults, or setting a favourite on your account would silently shadow
 * the household's power sensors with the default nobody chose. `power` is the
 * only member that is not already all-optional, so it is the only one
 * restated here.
 */
export type ConfigLayer = Omit<Partial<DashboardConfig>, 'power'> & {
  power?: Partial<DashboardConfig['power']>;
};

/** Shallow-merges one layer over a complete config. */
export function mergeConfig(
  base: DashboardConfig,
  patch: ConfigLayer | undefined,
): DashboardConfig {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    areaTint: { ...base.areaTint, ...(patch.areaTint ?? {}) },
    rooms: { ...base.rooms, ...(patch.rooms ?? {}) },
    mediaEntity: { ...base.mediaEntity, ...(patch.mediaEntity ?? {}) },
    power: { ...base.power, ...(patch.power ?? {}) },
    car: { ...base.car, ...(patch.car ?? {}) },
    mediaPresets: { ...base.mediaPresets, ...(patch.mediaPresets ?? {}) },
    mediaMaxVolume: { ...base.mediaMaxVolume, ...(patch.mediaMaxVolume ?? {}) },
  };
}

/**
 * Merges two layers into one, keeping it a layer — the nested objects merge, but
 * nothing absent on both sides is invented. This is what a settings tap does to
 * your account's layer.
 */
export function mergeLayers(base: ConfigLayer, patch: ConfigLayer): ConfigLayer {
  const next: ConfigLayer = { ...base, ...patch };
  if (base.areaTint ?? patch.areaTint) next.areaTint = { ...base.areaTint, ...patch.areaTint };
  if (base.mediaEntity ?? patch.mediaEntity) {
    next.mediaEntity = { ...base.mediaEntity, ...patch.mediaEntity };
  }
  if (base.power ?? patch.power) next.power = { ...base.power, ...patch.power };
  if (base.car ?? patch.car) next.car = { ...base.car, ...patch.car };
  if (base.mediaPresets ?? patch.mediaPresets) {
    next.mediaPresets = { ...base.mediaPresets, ...patch.mediaPresets };
  }
  if (base.mediaMaxVolume ?? patch.mediaMaxVolume) {
    next.mediaMaxVolume = { ...base.mediaMaxVolume, ...patch.mediaMaxVolume };
  }
  return next;
}

/**
 * What a room card plays and how, with every fallback applied: the room's own
 * block, then the pre-`rooms` maps, then the area's first player at full range.
 */
export function roomMedia(
  config: Pick<ConfigLayer, 'rooms' | 'mediaEntity' | 'mediaPresets' | 'mediaMaxVolume'>,
  areaId: string,
  autoPlayer: string | undefined,
): { player?: string; maxVolume?: number; presets: MediaPreset[] } {
  const room = config.rooms?.[areaId];
  const player = room?.player || config.mediaEntity?.[areaId] || autoPlayer;
  if (!player) return { presets: [] };
  const maxVolume = room?.maxVolume ?? config.mediaMaxVolume?.[player];
  return {
    player,
    presets: room?.presets ?? config.mediaPresets?.[player] ?? [],
    ...(maxVolume ? { maxVolume: Math.max(1, Math.min(100, maxVolume)) } : {}),
  };
}

const firstEntityOfDomain = (states: HassEntities, domain: string): string | undefined =>
  Object.keys(states)
    .filter((id) => id.startsWith(`${domain}.`))
    .sort()[0];

const SOLAR_HINT = /(solar|zonnepane?l|pv|omvormer|inverter)/i;
const CONSUMPTION_HINT = /(verbruik|consumption|huis|house|total|totaal|load)/i;
const GRID_HINT = /(grid|net(to)?|injectie|afname|import|export)/i;

/**
 * Solar/consumption/grid are picked by name, because HA has no device class
 * that says "this is the solar production" — `energyPrefs.solarRate` (see
 * `ha/energyPrefs.ts`) is tried first for solar since it is an explicit
 * household choice rather than a guess, but consumption and grid have no
 * equally reliable signal in `energy/get_prefs` (a smart meter often reports
 * grid import/export as several per-phase sources with no single combined
 * sensor), so those stay name-hint only. Override any of it via `power` in
 * the stored config.
 */
function derivePower(
  power: DashboardConfig['power'],
  states: HassEntities,
  energyPrefs: EnergyPrefs | undefined,
): DashboardConfig['power'] {
  const candidates = Object.keys(states).filter(
    (id) => id.startsWith('sensor.') && states[id]?.attributes?.device_class === 'power',
  );

  const nameOf = (id: string): string => {
    const friendly = states[id]?.attributes?.friendly_name;
    return `${id} ${typeof friendly === 'string' ? friendly : ''}`;
  };

  const solar =
    power.solar ?? energyPrefs?.solarRate ?? candidates.find((id) => SOLAR_HINT.test(nameOf(id)));
  const consumption =
    power.consumption ??
    candidates.find((id) => id !== solar && CONSUMPTION_HINT.test(nameOf(id)));
  const grid =
    power.grid ??
    candidates.find((id) => id !== solar && id !== consumption && GRID_HINT.test(nameOf(id)));

  const next: DashboardConfig['power'] = { minWatts: power.minWatts };
  if (solar) next.solar = solar;
  if (consumption) next.consumption = consumption;
  if (grid) next.grid = grid;
  // An empty list is what clearing the last device used to leave behind; it
  // means "not set", not "track nothing".
  if (power.devices?.length) next.devices = power.devices;
  return next;
}

/**
 * How many person chips the header holds. One — `TopLine` only ever renders
 * `people[0]` — so this is what both the settings picker and the default
 * auto-pick cap themselves to.
 */
export const MAX_TRACKED = 1;

/** Every `person.*` entity, sorted so the settings buttons keep a stable order. */
export const personEntities = (states: HassEntities): string[] =>
  Object.keys(states)
    .filter((id) => id.startsWith('person.'))
    .sort();

/** Every `weather.*` entity, for the picker in settings. */
export const weatherEntities = (states: HassEntities): string[] =>
  Object.keys(states)
    .filter((id) => id.startsWith('weather.'))
    .sort();

/**
 * Fills the blanks a fresh install leaves: which areas are favourites, what tint
 * each gets, and which alarm / person / weather entity to watch. Everything here
 * is overridable — this only decides what an unconfigured dashboard shows.
 */
export function withDerivedDefaults(
  config: DashboardConfig,
  areas: AreaRegistryEntry[],
  areaEntities: Map<string, string[]>,
  states: HassEntities,
  /** The `person.*` entity the logged-in account resolves to, when it does. */
  mePerson?: string,
  energyPrefs?: EnergyPrefs,
): DashboardConfig {
  const areaTint = { ...config.areaTint };
  areas.forEach((area, index) => {
    if (areaTint[area.area_id]) return;
    const byName = TINT_BY_NAME[area.name.toLowerCase()];
    areaTint[area.area_id] = byName ?? TINTS[index % TINTS.length]!;
  });

  // Default favourites: the first five areas that actually have something to show.
  let favouriteAreas = config.favouriteAreas;
  if (favouriteAreas.length === 0) {
    favouriteAreas = areas
      .filter((area) => {
        const ids = areaEntities.get(area.area_id) ?? [];
        return ids.some(
          (id) =>
            id.startsWith('light.') ||
            id.startsWith('climate.') ||
            id.startsWith('media_player.'),
        );
      })
      .slice(0, 5)
      .map((area) => area.area_id);
  }

  const alarmEntity = config.alarmEntity ?? firstEntityOfDomain(states, 'alarm_control_panel');
  const weatherEntity = config.weatherEntity ?? firstEntityOfDomain(states, 'weather');

  // Nobody has said who to follow yet: follow everybody else, up to the cap.
  // An empty header is a worse first run than a reasonable guess, and the guess
  // is one tap to change under "Wie volg je bovenaan".
  const tracked =
    config.tracked.length > 0
      ? config.tracked.slice(0, MAX_TRACKED)
      : personEntities(states)
          .filter((id) => id !== mePerson)
          .slice(0, MAX_TRACKED);

  const next: DashboardConfig = {
    ...config,
    areaTint,
    favouriteAreas,
    tracked,
    power: derivePower(config.power, states, energyPrefs),
  };
  if (alarmEntity) next.alarmEntity = alarmEntity;
  if (weatherEntity) next.weatherEntity = weatherEntity;
  return next;
}
