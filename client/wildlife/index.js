import legacyLauncher from './launcher-migration.js';
import inGameDefaults from './ingame-defaults.js';
import { hash,random,textureName,soilPattern,vegetation,surface,dryWalkable } from './scene.js';
import { treePositions } from './habitat.js';
import { sprites } from './sprites.js';
import { distance, nearbyPoint, poseAt, route } from './movement.js';

import { fishFor, fishPose } from './fish.js';
import { densityFor, densitySettings } from './settings.js';

export { poseAt };

const tau=Math.PI*2;
const encounters = {
    woodland: [['bird','birds',4], ['frog','shore',5], ['firefly','shore',2],
        ['dragonfly','shore',3], ['butterfly','meadow',4], ['mouse','ground',1], ['beetle','ground',1]],
    horror: [['bat','ground',4], ['crow','birds',4], ['spider','ground',2], ['moth','ground',2]],
    snow: [['hare','ground',5], ['fox','ground',2], ['snowbird','birds',4]],
    desert: [['lizard','ground',4], ['scorpion','ground',3], ['vulture','ground',3], ['beetle','ground',1]],
    coast: [['crab','shore',4], ['gull','shore',4], ['turtle','shore',2], ['dragonfly','shore',3]],
    town: [['pigeon','birds',5], ['mouse','ground',1], ['butterfly','meadow',3], ['dragonfly','shore',3]],
};
const groupChance = { bird:.35, pigeon:.5, gull:.55, snowbird:.4, bat:.5, crab:.25, butterfly:.3 };

function shore(map,x,z) {
    const water=map.water?.();
    if (!water) return false;
    for (const [dx,dz] of [[3,0],[-3,0],[0,3],[0,-3],[2,2],[-2,2],[2,-2],[-2,-2]]) {
        const h=surface(map,x+dx,z+dz);
        if (h===null) continue;
        const a=map.altitude;
        const wet=a.cellType(Math.floor(x+dx),Math.floor(z+dz))&a.TYPE.WATER;
        if (wet||(Number.isFinite(water.level)&&h>water.level+0.08)) return true;
    }
    return false;
}

export function habitats(map) {
    const materials=map.textureNames.map(textureName);
    const sites={shore:[],ground:[],meadow:[],birds:[],kind:biome(map.name,materials)};
    for(let z=0;z<map.height;z++) for (let x=0;x<map.width;x++) {
        const gx=x*2+0.6,gz=z*2+0.6;
        if (!dryWalkable(map,gx,gz)) continue;
        const tile=materials[map.cellTexture[x+z*map.width]]||'';
        if (shore(map,gx,gz)) sites.shore.push([gx,gz]);
        if (soilPattern.test(tile)||vegetation.test(tile)||sites.kind==='horror'||
            (sites.kind==='snow'&&/눈|얼음|snow|ice/.test(tile))) sites.ground.push([gx,gz]);
        if (vegetation.test(tile)) sites.meadow.push([gx,gz]);
    }
    return sites;
}


export function biome(name, materials) {
    const id=String(name||'').toLowerCase();
    const land=materials.join(' ');
    if (/nif|gl_chyard|gl_prison|abbey|gef_dun|pay_dun|ein_dun|moc_pryd/.test(id)) return 'horror';
    if (/xmas|lutie|ice_dun|ice_fild|man_fild/.test(id) || /눈밭|snowfield|iceground/.test(land)) return 'snow';
    if (/moc_fild|moc_ruins|morocc|ve_fild|anthell|moc_pry/.test(id)) return 'desert';
    if (/^beach|^mal_|^ayo_|^dew|^cmd_fild|^(alberta|izlude|comodo)(\.|$)/.test(id)) return 'coast';
    if (/^(prontera|geffen|payon|aldebaran|yuno|einbroch|lighthalzen|hugel|rachel|veins|umbala)(\.|$)/.test(id)) return 'town';
    return 'woodland';
}

const SECTOR = 26;
const seconds = () => performance.now() / 1000;

export function residentsFor(map, sites, density) {
    if (!(density > 0)) return [];
    const sectors = new Map();
    const seed = hash(map.name);
    for (const [type, habitat, weight] of encounters[sites.kind]) {
        for (const point of sites[habitat]) {
            const [x, z] = point;
            const key = Math.floor(x / SECTOR) + ',' + Math.floor(z / SECTOR);
            const pointSeed = hash(type + ':' + x + ',' + z, seed);
            const score = random(pointSeed)();
            if (!sectors.has(key)) sectors.set(key, new Map());
            const choices = sectors.get(key);
            const previous = choices.get(type);
            if (!previous || score < previous.score ||
                (score === previous.score && (x < previous.point[0] || (x === previous.point[0] && z < previous.point[1])))) {
                choices.set(type, { type, habitat, weight, point, score, pointSeed });
            }
        }
    }

    // Process lower density thresholds first so increasing the slider only adds wildlife.
    const ordered = [...sectors].map(([key, byType]) => {
        const sectorSeed = hash(key, seed);
        const priority = random(sectorSeed)();
        const choices = [...byType.values()].map(candidate => ({
            ...candidate,
            rank: -Math.log(Math.max(Number.EPSILON, random(hash(candidate.type, sectorSeed))())) / candidate.weight,
        })).sort((a,b) => a.rank-b.rank || a.type.localeCompare(b.type));
        return { key, priority, choices };
    }).sort((a,b) => a.priority-b.priority || a.key.localeCompare(b.key));

    const groups = [];
    const residents = [];
    for (const {priority, choices} of ordered) {
        if (priority >= density) break;
        for (const {type, habitat, point, pointSeed} of choices) {
            if (groups.some(other => distance(other, point) < 13)) continue;
            const rng = random(pointSeed);
            const resident = route(map, type, point, rng);
            if (!resident) continue;
            groups.push(point);
            residents.push(resident);
            if (rng() < (groupChance[type] || 0)) {
                const companion = nearbyPoint(map, point, rng()*tau, 2.2+rng()*2, (x,z) =>
                    dryWalkable(map,x,z) && (habitat !== 'shore' || shore(map,x,z)));
                const second = companion && route(map, type, companion, rng);
                if (second) residents.push(second);
            }
            break;
        }
    }
    return residents;
}

function visible(ctx,x,y,z) {
    const {modelView:v,projection:p}=ctx;
    const a=v[0]*x+v[4]*y+v[8]*z+v[12];
    const b=v[1]*x+v[5]*y+v[9]*z+v[13];
    const c=v[2]*x+v[6]*y+v[10]*z+v[14];
    const clip=i=>p[i]*a+p[i+4]*b+p[i+8]*c+p[i+12];
    const w=clip(3);
    return w>0&&Math.abs(clip(0))<w*1.35&&Math.abs(clip(1))<w*1.35;
}

export default function init(params,api) {
    params = { ...inGameDefaults, ...legacyLauncher, ...params };
    const settings=densitySettings(api,params);
    const renderer=sprites();
    let map,residents,schools,sites,trees,activeDensity,generation=0;
    api.graphics.hook({
        name:'Wildlife+',
        init(_gl,current) {
            map=current;
            residents=schools=null;
            sites=trees=activeDensity=null;
            const token=++generation;
            treePositions(current).then(found=>{if(generation===token) trees=found;});
        },
        render(stage,ctx) {
            if (stage!=='models'||!map||!ctx.player||!map.cellTexture||!map.altitude?.width()) return;
            if (!settings.frequency || !trees) return;
            if (!sites) {
                sites=habitats(map);
                sites.birds=trees.map(([x,z]) =>
                    nearbyPoint(map, [x,z], 0, 2.5, (px,pz) => dryWalkable(map,px,pz))).filter(Boolean);
            }
            const density=densityFor(settings,sites.kind);
            if (!density) return;
            if (density !== activeDensity) {
                const indoors=/(^|_)(dun|in|cave|guild|room)[0-9_]*$|_in\d*|sewer/i.test(map.name||'');
                schools=fishFor(map,density);
                residents=sites.kind==='woodland'&&indoors&&!map.water?.() ? [] : residentsFor(map,sites,density);
                activeDensity=density;
            }
            const time=seconds();
            for (const school of schools || []) {
                if (Math.hypot(school.x-ctx.player[0],school.z-ctx.player[1])>100) continue;
                for (let member=0;member<3;member++) {
                    const pose=fishPose(school,time,member);
                    if (!visible(ctx,pose.x,pose.y,pose.z) || surface(map,pose.x,pose.z)<=pose.y+.16) continue;
                    renderer.draw(ctx,'fish',[pose.x,pose.y,pose.z],time+member*.17,pose.heading,'move');
                }
            }
            for (const animal of residents) {
                if (Math.hypot(animal.x-ctx.player[0],animal.z-ctx.player[1])>100) continue;
                const pose=poseAt(map,animal,time);
                if (!visible(ctx,pose.x,pose.y-.35,pose.z)) continue;
                if (animal.type==='firefly') {
                    for(let i=0;i<4;i++) {
                        const phase=animal.phase+i*tau/4;
                        renderer.draw(ctx,animal.type,[pose.x+Math.cos(time+phase)*.5,
                            pose.y+Math.sin(time*2+phase)*.22,pose.z+Math.sin(time+phase)*.5],time+phase,0,'move');
                    }
                } else {
                    const floor=dryWalkable(map,pose.x,pose.z)?surface(map,pose.x,pose.z):null;
                    renderer.draw(ctx,animal.type,[pose.x,pose.y,pose.z],time+animal.phase,pose.heading,pose.mode,floor);
                }
            }
        },
        free(gl) {
            generation++;
            map=residents=schools=sites=trees=activeDensity=null;
            renderer.free(gl);
        },
    });
}
