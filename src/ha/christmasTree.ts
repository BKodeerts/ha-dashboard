import type { DashboardConfig } from '../config/config';
import type { HassEntities, Room } from './types';

/** The room the tree goes in when the card YAML doesn't say. */
export const DEFAULT_TREE_AREA = 'living';

export interface ChristmasTree {
  entityId: string;
  on: boolean;
  /** `false` while the plug is `unavailable`/`unknown`: drawn off, and not tappable. */
  available: boolean;
}

/**
 * The tree, if it stands in `room` — v9.
 *
 * Driven entirely by `christmasTree` in the card YAML. Nothing configured, an
 * entity HA doesn't know, or a different room: `undefined`, and the tile and
 * room card look exactly as they did before. The area matches on id first and
 * on name as a fallback, so `area: Living` works as well as `area: living`.
 */
export function christmasTreeFor(
  room: Room,
  config: DashboardConfig,
  states: HassEntities,
): ChristmasTree | undefined {
  const tree = config.christmasTree;
  const entityId = typeof tree?.entity === 'string' ? tree.entity.trim() : '';
  if (!entityId) return undefined;

  const state = states[entityId];
  if (!state) return undefined;

  const area = (typeof tree?.area === 'string' && tree.area.trim()) || DEFAULT_TREE_AREA;
  const wanted = area.toLowerCase();
  if (room.id.toLowerCase() !== wanted && room.name.toLowerCase() !== wanted) return undefined;

  const available = state.state !== 'unavailable' && state.state !== 'unknown';
  return { entityId, on: available && state.state === 'on', available };
}
