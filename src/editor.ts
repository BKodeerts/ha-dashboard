import { fromForm, toForm, type CardArea } from './config/cardConfig';
import {
  DEFAULT_CONFIG,
  normalizePowerDevice,
  roomMedia,
  withDerivedDefaults,
  type ConfigLayer,
  type DashboardConfig,
  type LovelaceCardConfig,
} from './config/config';
import { panelBackend } from './ha/backend';
import { DEFAULT_TREE_AREA } from './ha/christmasTree';
import { fetchEnergyPrefs, type EnergyPrefs } from './ha/energyPrefs';
import { bucketEntities, fetchRegistries, resolveAreaEntities } from './ha/registry';
import { friendlyName } from './ha/selectors';
import { DISCONNECTED_SENSOR } from './ha/stale';
import type { HassEntities, HomeAssistant, Registries } from './ha/types';

/**
 * The slice of HA's `ha-form` schema used here. `label` and `helper` are ours:
 * `ha-form` hands the whole node to `computeLabel`/`computeHelper`, so the text
 * can sit next to the field it describes.
 */
interface FormSchema {
  name: string;
  type?: 'expandable';
  title?: string;
  icon?: string;
  flatten?: boolean;
  expanded?: boolean;
  schema?: FormSchema[];
  selector?: Record<string, unknown>;
  context?: Record<string, string>;
  label?: string;
  helper?: string;
}

interface HaForm extends HTMLElement {
  hass: HomeAssistant;
  data: Record<string, unknown>;
  schema: FormSchema[];
  computeLabel(schema: FormSchema): string;
  computeHelper(schema: FormSchema): string | undefined;
}

/** `MediaPlayerEntityFeature.BROWSE_MEDIA` */
const BROWSE_MEDIA = 131072;

/**
 * `ha-form` is part of HA's frontend but loaded on demand, and nothing
 * guarantees some other editor already pulled it in. Asking one of HA's own
 * cards for its editor does.
 */
export async function loadHaForm(): Promise<void> {
  if (customElements.get('ha-form')) return;
  try {
    const helpers = await window.loadCardHelpers?.();
    const card = await helpers?.createCardElement({ type: 'button' });
    const editor = card?.constructor as { getConfigElement?: () => Promise<unknown> } | undefined;
    await editor?.getConfigElement?.();
  } catch {
    /* the element says so itself if the form never shows up */
  }
}

interface EditorData {
  registries: Registries;
  areaEntities: Map<string, string[]>;
  energyPrefs: EnergyPrefs | undefined;
  areas: CardArea[];
  /** What the dashboard picks by itself, for the "automatisch: …" hints. */
  auto: DashboardConfig;
}

async function loadData(hass: () => HomeAssistant): Promise<EditorData> {
  const backend = panelBackend(hass);
  const [registries, energyPrefs] = await Promise.all([
    fetchRegistries(backend),
    fetchEnergyPrefs(backend),
  ]);
  const { states } = hass();
  const areaEntities = resolveAreaEntities(registries);
  return {
    registries,
    areaEntities,
    energyPrefs,
    areas: registries.areas.map((area) => ({
      id: area.area_id,
      name: area.name,
      players: bucketEntities(areaEntities.get(area.area_id) ?? [], area, states).mediaPlayers,
    })),
    auto: withDerivedDefaults(
      DEFAULT_CONFIG,
      registries.areas,
      areaEntities,
      states,
      undefined,
      energyPrefs,
    ),
  };
}

const unique = (ids: (string | undefined)[]): string[] => [
  ...new Set(ids.filter((id): id is string => Boolean(id))),
];

function buildSchema(
  config: LovelaceCardConfig,
  { registries, energyPrefs, areas, auto }: EditorData,
  states: HassEntities,
): FormSchema[] {
  const layer = config as ConfigLayer;
  const autoHint = (id: string | undefined): string =>
    id ? `Leeg = automatisch: ${friendlyName(states, id)}` : 'Leeg = automatisch (nu niets gevonden)';

  const rooms = areas.flatMap((area): FormSchema[] => {
    const { player } = roomMedia(layer, area.id, area.players[0]);
    if (!player) return [];
    const features = Number(states[player]?.attributes?.supported_features ?? 0);
    return [
      {
        name: area.id,
        type: 'expandable',
        title: `${area.name} · ${friendlyName(states, player)}`,
        icon: registries.areas.find((entry) => entry.area_id === area.id)?.icon ?? 'mdi:speaker',
        schema: [
          {
            name: 'player',
            label: 'Speler',
            helper: autoHint(area.players[0]),
            selector: {
              entity: { include_entities: unique([...area.players, player]) },
            },
          },
          {
            name: 'maxVolume',
            label: 'Maximumvolume',
            helper: 'Tot hier loopt de volumebalk. Leeg = 100%',
            selector: { number: { min: 1, max: 100, mode: 'box', unit_of_measurement: '%' } },
          },
          {
            name: 'presets',
            label: 'Presets',
            selector: {
              object: {
                multiple: true,
                label_field: 'name',
                fields: {
                  name: { label: 'Naam', required: true, selector: { text: {} } },
                  media_content_id: {
                    label: 'Media-ID',
                    required: true,
                    selector: { text: {} },
                  },
                  media_content_type: {
                    label: 'Mediatype',
                    required: true,
                    default: 'music',
                    selector: { text: {} },
                  },
                },
              },
            },
          },
          // Without browse support the picker falls back to bare id/type
          // fields, which the preset dialog above already has.
          ...(features & BROWSE_MEDIA
            ? [
                {
                  name: 'pick',
                  label: 'Preset kiezen uit de mediabibliotheek',
                  selector: { media: {} },
                  context: { filter_entity: 'effectivePlayer' },
                },
              ]
            : []),
        ],
      },
    ];
  });

  // A device already chosen by hand stays pickable even if HA's list lacks it.
  const chosen = (layer.power?.devices ?? []).map((entry) => normalizePowerDevice(entry).entityId);
  const energyDevices = energyPrefs?.deviceRates ?? [];
  const powerSensor = { entity: { filter: { domain: 'sensor', device_class: 'power' } } };

  return [
    {
      name: 'rooms',
      type: 'expandable',
      title: 'Media per kamer',
      icon: 'mdi:music',
      expanded: true,
      helper: rooms.length === 0 ? 'Geen enkele kamer heeft een mediaspeler.' : undefined,
      schema: rooms,
    },
    {
      name: 'power',
      type: 'expandable',
      title: 'Energie',
      icon: 'mdi:lightning-bolt',
      helper:
        'Kies je geen apparaten, dan toont de grafiek de hele lijst uit Instellingen → Dashboards → Energie. Kies je ze wel, dan geldt jouw volgorde.',
      schema: [
        {
          name: 'devices',
          label: 'Apparaten in de grafiek',
          selector: {
            object: {
              multiple: true,
              label_field: 'entityId',
              description_field: 'name',
              fields: {
                entityId: {
                  label: 'Apparaat',
                  required: true,
                  selector: {
                    entity:
                      energyDevices.length > 0
                        ? { include_entities: unique([...energyDevices, ...chosen]) }
                        : powerSensor.entity,
                  },
                },
                name: { label: 'Kortere naam (optioneel)', selector: { text: {} } },
              },
            },
          },
        },
        {
          name: 'minWatts',
          label: 'Ondergrens "apparaten nu"',
          helper: 'Wat minder verbruikt, valt uit die lijst',
          selector: { number: { min: 0, mode: 'box', unit_of_measurement: 'W' } },
        },
        {
          name: 'solar',
          label: 'Zonneproductie',
          helper: autoHint(auto.power.solar),
          selector: powerSensor,
        },
        {
          name: 'consumption',
          label: 'Verbruik',
          helper: autoHint(auto.power.consumption),
          selector: powerSensor,
        },
        {
          name: 'grid',
          label: 'Net (positief = afname)',
          helper: autoHint(auto.power.grid),
          selector: powerSensor,
        },
      ],
    },
    {
      name: '',
      type: 'expandable',
      flatten: true,
      title: 'Algemeen',
      icon: 'mdi:cog',
      schema: [
        {
          name: 'favouriteAreas',
          label: 'Favoriete kamers',
          helper: 'Startpunt voor iedereen; wie zelf favorieten kiest, houdt die',
          selector: { area: { multiple: true } },
        },
        {
          name: 'alarmEntity',
          label: 'Alarm',
          helper: autoHint(auto.alarmEntity),
          selector: { entity: { filter: { domain: 'alarm_control_panel' } } },
        },
        {
          name: 'weatherEntity',
          label: 'Weer',
          helper: autoHint(auto.weatherEntity),
          selector: { entity: { filter: { domain: 'weather' } } },
        },
        {
          name: 'kioskEntity',
          label: 'Schakelaar kioskmodus',
          helper: 'Leeg = input_boolean.kiosk_mode',
          selector: { entity: { filter: { domain: 'input_boolean' } } },
        },
        {
          name: 'staleDevicesEntity',
          label: 'Sensor voor stille apparaten',
          helper: `Voedt de Netwerk-tab. Leeg = ${DISCONNECTED_SENSOR}`,
          selector: { entity: { filter: { domain: 'sensor' } } },
        },
        {
          name: 'recorderKeepDays',
          label: 'Bewaartermijn geschiedenis',
          helper: 'Zelfde als purge_keep_days van je recorder. Leeg = 10',
          selector: { number: { min: 1, mode: 'box', unit_of_measurement: 'dagen' } },
        },
      ],
    },
    {
      name: 'christmasTree',
      type: 'expandable',
      title: 'Kerstboom',
      icon: 'mdi:pine-tree',
      schema: [
        {
          name: 'entity',
          label: 'Stekker',
          helper: 'Leeg = geen boom, en geen sneeuw',
          selector: { entity: { filter: { domain: ['switch', 'light', 'input_boolean'] } } },
        },
        {
          name: 'area',
          label: 'Kamer',
          helper: `Leeg = ${DEFAULT_TREE_AREA}`,
          selector: { area: {} },
        },
      ],
    },
  ];
}

/**
 * HA mounts this as the "Edit card" dialog's GUI tab, per Lovelace's
 * `getConfigElement()` contract: it receives `hass` and `setConfig()` the same
 * way the card itself does, and reports changes by dispatching
 * `config-changed` — HA owns writing the result back into the dashboard's
 * storage.
 *
 * It draws nothing itself. Everything on screen is one `ha-form`, so pickers,
 * drag handles, dialogs and the media browser are HA's own, in HA's own theme.
 */
class HaDashboardPanelEditor extends HTMLElement {
  #hass: HomeAssistant | null = null;
  #config: LovelaceCardConfig = { type: 'custom:ha-dashboard-panel' };
  #data: EditorData | null = null;
  #form: HaForm | null = null;
  #loading = false;

  setConfig(config: LovelaceCardConfig): void {
    this.#config = config;
    this.#update();
  }

  set hass(value: HomeAssistant) {
    this.#hass = value;
    if (this.#form) this.#form.hass = value;
    else void this.#load();
  }

  connectedCallback(): void {
    void this.#load();
  }

  async #load(): Promise<void> {
    if (!this.isConnected || !this.#hass || this.#data || this.#loading) return;
    this.#loading = true;
    try {
      await loadHaForm();
      if (!customElements.get('ha-form')) throw new Error('ha-form ontbreekt');
      this.#data = await loadData(() => this.#hass!);
      this.#update();
    } catch {
      // Without the registries there is no telling which room a player belongs
      // to, so there is nothing safe to edit. The YAML tab still works.
      this.textContent =
        'De editor kon niet laden. Heropen dit venster, of gebruik de code-editor.';
    } finally {
      this.#loading = false;
    }
  }

  #update(): void {
    if (!this.#data || !this.#hass) return;
    const form = this.#form ?? this.#createForm();
    form.hass = this.#hass;
    form.schema = buildSchema(this.#config, this.#data, this.#hass.states);
    form.data = toForm(this.#config, this.#data.areas);
    if (!this.#form) {
      this.#form = form;
      this.replaceChildren(form);
    }
  }

  #createForm(): HaForm {
    const form = document.createElement('ha-form') as HaForm;
    form.computeLabel = (schema) => schema.label ?? schema.title ?? schema.name;
    form.computeHelper = (schema) => schema.helper;
    form.addEventListener('value-changed', (event) => {
      event.stopPropagation();
      const { value } = (event as CustomEvent<{ value: Record<string, unknown> }>).detail;
      this.#config = fromForm(value, this.#data!.areas);
      this.#update();
      this.dispatchEvent(
        new CustomEvent('config-changed', {
          detail: { config: this.#config },
          bubbles: true,
          composed: true,
        }),
      );
    });
    return form;
  }
}

if (!customElements.get('ha-dashboard-panel-editor')) {
  customElements.define('ha-dashboard-panel-editor', HaDashboardPanelEditor);
}
