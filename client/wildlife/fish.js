import { hash, random, surface } from './scene.js';

const SECTOR = 22;
const SPAN = 3.1;

export function fishFor(map, density) {
    const level = map.water?.()?.level;
    if (!Number.isFinite(level) || !(density > 0)) return [];

    const seed = hash(map.name + ':fish');
    const schools = new Map();
    for (let z = 4; z < map.height * 2 - 4; z += 4) {
        for (let x = 4; x < map.width * 2 - 4; x += 4) {
            const key = Math.floor(x / SECTOR) + ',' + Math.floor(z / SECTOR);
            if (random(hash(key, seed))() >= density) continue;
            const rng = random(hash(x + ',' + z, seed));
            const rank = rng();
            if (schools.get(key)?.rank <= rank) continue;

            const wet = (dx, dz) => {
                const floor = surface(map, x + dx, z + dz);
                return Number.isFinite(floor) && floor > level + .95;
            };
            if (!wet(0, 0)) continue;
            const angle = rng() * Math.PI * 2;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            // Check the whole patrol strip, including the width used by followers.
            let clear = true;
            for (let along = -4; along <= 4 && clear; along++) {
                for (let across = -2; across <= 2; across++) {
                    if (!wet(along*cos-across*sin, along*sin+across*cos)) {
                        clear = false;
                        break;
                    }
                }
            }
            if (clear) schools.set(key, {x, z, level, angle, phase:rng()*Math.PI*2, rank});
        }
    }
    return [...schools.values()];
}

export function fishPose(school, time, member) {
    const {x, z, level, angle, phase} = school;
    const clock = time * .55 + phase - member * .29;
    const along = Math.cos(clock) * SPAN;
    const sideways = Math.sin(clock) * .95 + (member - 1) * .65;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return {
        x: x + along*cos - sideways*sin,
        z: z + along*sin + sideways*cos,
        y: level + .43 + .08 * Math.sin(clock*2 + member),
        heading: angle + Math.atan2(.95*Math.cos(clock), -SPAN*Math.sin(clock)),
    };
}
