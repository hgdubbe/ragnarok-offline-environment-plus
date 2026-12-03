import { clamp01, lerp, mapId, regionFor } from './climate.js';

export function parseIndoorMaps(text) {
    const ids = text.split(/\r?\n/).map(line => line.trim().match(/^([a-z0-9_@-]+)\.(?:rsw|gat)\s*#/i)?.[1]);
    return new Set(ids.filter(Boolean).map(mapId));
}

export async function readIndoorMaps() {
    const url = new URL('/data/indoorrswtable.txt', import.meta.url);
    const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return null;
    const maps = parseIndoorMaps(await response.text());
    return maps.size ? maps : null;
}

export function outdoorRegion(map, indoorMaps) {
    if (map.indoors === true || indoorMaps?.has(mapId(map.name))) return null;
    if (map.indoors !== false && !indoorMaps) return null;
    return regionFor(map.name);
}

const MOODY_MAP = /^(?:niflheim|nif_fild0[12]|glast_01|nameless_[in])$/;
const SPACING = 14;
const RECIPROCAL_SIZE = 1 / (SPACING * 3);

function terrainAt(map, x, z, datum) {
    const gx = Math.max(0, Math.min(map.width - .001, x * .5));
    const gz = Math.max(0, Math.min(map.height - .001, z * .5));
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const cell = iz * map.width + ix;
    if (map.cellTexture?.[cell] < 0) return datum;
    const i = cell * 4;
    const h = map.cellHeights;
    const low = lerp(h[i], h[i + 1], gx - ix);
    const high = lerp(h[i + 2], h[i + 3], gx - ix);
    const point = lerp(low, high, gz - iz);
    return Number.isFinite(point) ? point : datum;
}

export function mistField(map, datum) {
    if (!MOODY_MAP.test(mapId(map.name)) || !map.width || !map.height || !map.cellHeights?.length) return null;
    const heights = new Float32Array(16);
    const rect = new Float32Array(4);
    let originX, originZ;
    return {
        heights, rect,
        update(player, intensity) {
            const startX = Math.floor(player[0] / SPACING) * SPACING - SPACING;
            const startZ = Math.floor(player[1] / SPACING) * SPACING - SPACING;
            if (startX !== originX || startZ !== originZ) {
                originX = startX;
                originZ = startZ;
                for (let z = 0; z < 4; z++) {
                    for (let x = 0; x < 4; x++) {
                        heights[z * 4 + x] = terrainAt(map, startX + x * SPACING, startZ + z * SPACING, datum);
                    }
                }
                rect.set([startX, startZ, RECIPROCAL_SIZE]);
            }
            rect[3] = clamp01(intensity) * .145;
        },
    };
}
