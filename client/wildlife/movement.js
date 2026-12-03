import { dryWalkable, surface } from './scene.js';
import { species } from './sprites.js';

const turn = Math.PI * 2;
export const distance = ([ax, az], [bx, bz]) => Math.hypot(bx - ax, bz - az);

export function nearbyPoint(map, home, angle, radius, accepts) {
    for (let i = 0; i < 12; i++) {
        const heading = angle + i * turn / 12;
        const point = [
            home[0] + Math.cos(heading) * radius,
            home[1] + Math.sin(heading) * radius,
        ];
        if (accepts(...point)) return point;
    }
    return null;
}

function walkableSegment(map, start, end) {
    const steps = Math.ceil(distance(start, end) * 5);
    let previous = surface(map, ...start);
    for (let i = 1; i <= steps; i++) {
        const x = start[0] + (end[0] - start[0]) * i / steps;
        const z = start[1] + (end[1] - start[1]) * i / steps;
        const y = surface(map, x, z);
        if (!dryWalkable(map, x, z) || Math.abs(y - previous) > .35) return false;
        // A diagonal tile transition needs at least one open orthogonal neighbor.
        const beforeX = Math.floor(start[0] + (end[0] - start[0]) * (i-1) / steps);
        const beforeZ = Math.floor(start[1] + (end[1] - start[1]) * (i-1) / steps);
        if (beforeX !== Math.floor(x) && beforeZ !== Math.floor(z) &&
            !dryWalkable(map, beforeX+.5, z) && !dryWalkable(map, x, beforeZ+.5)) return false;
        previous = y;
    }
    return true;
}

export function route(map, type, home, rng) {
    const homeY = surface(map, ...home);
    if (!Number.isFinite(homeY) || !dryWalkable(map, ...home)) return null;
    const spec = species[type];
    const bird = spec.motion === 'bird';
    const airborne = spec.lift > 0 && !bird;
    const ground = !airborne && !bird;
    const direction = rng() * turn;
    const points = [home];
    for (let i = 0; i < 4; i++) {
        const angle = direction + i * turn / 4 + (rng() - .5) * .9;
        const radius = bird ? 8 + rng() * 8 : type === 'bat' ? 5 + rng() * 4 :
            airborne ? 1.2 + rng() * 2.5 : 1.4 + rng() * 3.2;
        const point = nearbyPoint(map, home, angle, radius, (x, z) => {
            const last = points.at(-1);
            const next = [x, z];
            if (points.some(p => distance(p, next) < 1)) return false;
            if (airborne) return Number.isFinite(surface(map, x, z));
            if (!dryWalkable(map, x, z)) return false;
            return !ground || (walkableSegment(map, last, next) && walkableSegment(map, next, home));
        });
        if (point) points.push(point);
    }
    let duration = 0;
    const phase = rng() * turn;
    const legs = points.map((start, i) => {
        const end = points[(i+1) % points.length];
        const dx = end[0] - start[0], dz = end[1] - start[1];
        const heading = Math.atan2(dz, dx);
        const span = Math.hypot(dx, dz);
        const rest = bird ? 1 + rng() * 3 : airborne ? 0 : .6 + rng() * 2.4;
        const height = spec.lift * (.78 + rng() * .44);
        const flight = span ? span / (spec.motion === 'hop' ? .95 : Math.max(.32, spec.speed)) : 0;
        const leg = { start, dx, dz, heading: span ? heading : direction, rest, flight, height,
            glide: bird && span > 6 && (i === 0 || rng() < .66),
            startY: surface(map, ...start), endY: surface(map, ...end), at: duration };
        duration += rest + flight;
        return leg;
    });
    return { type, x: home[0], z: home[1], phase, legs, duration, bird, airborne };
}

export function poseAt(map, animal, time) {
    const { legs, duration, phase, bird, airborne } = animal;
    const spec = species[animal.type];
    const clock = duration ? (time + phase * 9) % duration : 0;
    let index = legs.findLastIndex(leg => clock >= leg.at);
    if (index < 0) index = 0;
    const leg = legs[index];
    const elapsed = clock - leg.at - leg.rest;
    const moving = leg.flight > 0 && elapsed >= 0;
    const t = moving ? Math.min(1, elapsed / leg.flight) : 0;
    const u = bird ? t*t*(3-2*t) : t;
    const x = leg.start[0] + leg.dx*u, z = leg.start[1] + leg.dz*u;
    const ground = surface(map, x, z) ?? leg.startY;
    const mode = airborne || moving ? (leg.glide && t > .36 && t < .76 ? 'glide' : 'move') : 'rest';
    const hop = spec.motion === 'hop' && moving ? Math.abs(Math.sin(Math.PI * elapsed * 2.5)) * .18 : 0;
    // RO heights decrease upwards. Ease into landing from the same floor height as the next rest.
    const lift = bird ? leg.height * Math.sin(Math.PI*t)**1.35 :
        airborne ? spec.lift * (1 + .16 * Math.sin(time*3 + phase)) : hop;
    const floor = bird ? Math.min(ground, leg.startY + (leg.endY-leg.startY)*u) : ground;
    const previous = legs[(index+legs.length-1)%legs.length].heading;
    const change = Math.atan2(Math.sin(leg.heading-previous),Math.cos(leg.heading-previous));
    const turnDuration = Math.min(.24, leg.rest || leg.flight*.2);
    const turnProgress = turnDuration ? Math.min(1,(clock-leg.at)/turnDuration) : 1;
    return { x, z, y: floor - lift - .03, heading: previous+change*turnProgress, mode };
}
