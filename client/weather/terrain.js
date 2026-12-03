// GND triangles are TL/TR/BR and BR/BL/TL; world Y increases downwards.
export function terrainHeight(h, x, z) {
    return x >= z ? h[0] + (h[1] - h[0]) * x + (h[3] - h[1]) * z
        : h[0] + (h[3] - h[2]) * x + (h[2] - h[0]) * z;
}

export function terrainCell(map, x, z) {
    if (x < 0 || z < 0 || x >= map.width || z >= map.height) return { valid: false, water: false };
    const i = z * map.width + x, h = Array.from(map.cellHeights.slice(i * 4, i * 4 + 4));
    const texture = map.cellTexture?.[i];
    const typed = Number.isInteger(texture);
    // With no texture metadata, navigation is a conservative fallback only.
    const altitude = map.altitude;
    let wet = false, walk = false;
    for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
        const bits = altitude?.cellType?.(x * 2 + k, z * 2 + j) || 0;
        wet ||= Boolean(bits & (altitude?.TYPE?.WATER ?? 4));
        walk ||= Boolean(bits & (altitude?.TYPE?.WALKABLE ?? 2));
    }
    const nativeWater = typeof map.water === 'function' ? map.water() : null;
    if (Number.isFinite(nativeWater?.level) && h.some(y => y >= nativeWater.level - Math.abs(nativeWater.waveHeight || 0))) wet = true;
    return { valid: h.length === 4 && h.every(Number.isFinite) && (typed ? texture >= 0 : walk),
        water: wet, heights: h };
}
