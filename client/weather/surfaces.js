import { clamp01 } from './climate.js';

// Deposits integrate toward a target with a fixed time constant, so a slow
// frame and many short frames settle on the same value.
const SNOW_FILL = 17;
const SNOW_MELT = 38;
// Below this nothing is drawn, so draining can snap to a clean off state
// instead of trailing an invisible residue for another minute.
const EPSILON = 0.004;

function approach(value, target, seconds, tau) {
    return target + (value - target) * Math.exp(-seconds / tau);
}

// Only snap when a deposit is draining to nothing. Snapping while it fills
// would discard each frame's small increment and freeze the deposit at zero.
function settle(value, target) {
    if (target === 0 && value < EPSILON) return 0;
    return value;
}

export function depositState() {
    return { snow: 0 };
}

export function stepDeposits(state, weather, seconds) {
    const rain = clamp01(weather?.rain ?? 0);
    const snow = clamp01(weather?.snow ?? 0);
    const sun = clamp01(weather?.sun ?? 0);
    const dt = Math.min(120, Math.max(0, Number.isFinite(seconds) ? seconds : 0));

    let snowTarget = 0;
    if (snow > .02) {
        // Flurries dust the surface. Steadier snow keeps adding to the pack;
        // a drop in snowfall slows deposition rather than melting old snow.
        const flurry = clamp01(weather?.naturalSnow ?? snow) <= .25;
        snowTarget = flurry ? Math.min(snow, .25) : 1;
        if (state.snow < snowTarget)
            state.snow = approach(state.snow, snowTarget, dt * snow, SNOW_FILL);
    } else {
        const warmth = sun * .85 + rain * 2.4 + .05;
        state.snow = approach(state.snow, 0, dt, SNOW_MELT / warmth);
    }
    state.snow = clamp01(settle(state.snow, snowTarget));
    return state;
}

export const TRACK_LIMIT = 24;
export function createSnowTracks() {
    const marks = [], stride = .67;
    let lastX, lastZ, carry = 0, side = 1;
    function clear() {
        marks.length = 0; lastX = lastZ = undefined; carry = 0; side = 1;
    }
    function step(x, z, deposit, snowfall, seconds) {
        if (!(deposit > .015) || !Number.isFinite(x) || !Number.isFinite(z)) { clear(); return; }
        const refill = Math.max(0, seconds) * (.004 + .048 * clamp01(snowfall));
        for (const mark of marks) mark.strength -= refill;
        while (marks.length && marks[0].strength <= 0) marks.shift();
        const dx = x-lastX, dz = z-lastZ, distance = Math.hypot(dx,dz);
        lastX = x; lastZ = z;
        if (!Number.isFinite(distance) || distance > 3) { carry=0; side=1; return; }
        if (!distance) return;
        const ux=dx/distance, uz=dz/distance;
        for (let d=stride-carry; d<=distance; d+=stride) {
            marks.push({x:x-ux*(distance-d)-side*.14*uz, z:z-uz*(distance-d)+side*.14*ux,
                angle:Math.atan2(uz,ux), strength:1});
            if (marks.length>TRACK_LIMIT) marks.shift();
            side=-side;
        }
        carry=(carry+distance)%stride;
    }
    return { marks, step, clear };
}

export function depositProfile(state) {
    return { snow: clamp01(state?.snow ?? 0) };
}
