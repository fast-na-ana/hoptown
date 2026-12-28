// Map registry.
import * as maple from './maple.js';
import * as sunstone from './sunstone.js';
import * as drill from './drill.js';
import * as frostline from './frostline.js';
import * as saltworks from './saltworks.js';
import * as hollowpines from './hollowpines.js';
import { STAIR_LOG } from '../mapkit.js';

export const MAPS = { maple, sunstone, drill, frostline, saltworks, hollowpines };
export const MAP_LIST = [maple.info, sunstone.info, drill.info, frostline.info, saltworks.info, hollowpines.info];

// Which maps a mode may use. A map can list the modes it was built for (Hollow Pines: Infection only)
// and a mode can be tied to its own maps (Infection: Hollow Pines only).
export const MODE_MAPS = { infect: ['hollowpines'] };
export function mapAllowed(mapId, mode) {
  const info = MAPS[mapId] && MAPS[mapId].info;
  if (!info) return false;
  if (MODE_MAPS[mode]) return MODE_MAPS[mode].includes(mapId);
  if (info.modes && !info.modes.includes(mode)) return false;
  if (mode === 'plant') return PLANT_MAPS.includes(mapId);
  return true;
}
export function defaultMapFor(mode, current) {
  if (mapAllowed(current, mode)) return current;
  if (MODE_MAPS[mode]) return MODE_MAPS[mode][0];
  if (mode === 'plant') return PLANT_MAPS[0];
  return MAP_LIST.find(m => mapAllowed(m.id, mode)).id;
}

export function buildMap(id, world, scene) {
  const m = MAPS[id] || MAPS.maple;
  STAIR_LOG.length = 0;
  const built = m.build(world, scene);
  built.stairs = STAIR_LOG.slice();
  built.id = m.info.id; built.info = m.info; built.light = built.group.userData;   // sun casters + light probe
  return built;
}

// maps that have plant sites (the first is the default for plant & defuse)
export const PLANT_MAPS = ['saltworks', 'sunstone'];
