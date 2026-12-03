import legacyLauncher from './launcher-migration.js';
import inGameDefaults from './ingame-defaults.js';
import { weatherOptions } from './weather.js';
import { WEATHER, clamp01, forecast, lerp, strikeAt } from './climate.js';
import { mistField, outdoorRegion, readIndoorMaps } from './maps.js';
import { poolRainComposite } from './pool-rain-composite.js';
import { blizzardForce } from './blizzard.js';
import { precipitation } from './precipitation.js';
import { createSnowTracks, depositProfile, depositState, stepDeposits } from './surfaces.js';
import { GROUND_FRAGMENT, createGround, groundActive } from './snow-cover.js';
import { createScenerySnow, setSettledSnow } from './scenery-snow.js';
import { weatherAudio } from './audio.js';
import { POOL_FRAGMENT, advancePools, clipToWorld, rainPools } from './rain-pools.js';
import { WET_FRAGMENT, advanceWet, wetContacts } from './wet-weather.js';
import { RAIN_IMPACTS_FRAGMENT } from './rain-impacts.js';

export const FRAGMENT = `
uniform float uDensity, uTimeLocal;
uniform vec3 uPlaneY, uOpacity, uCloudColor;
uniform vec4 uProjection, uAtmosphere, uBolt, uCloudStyle, uGroundRect;
uniform vec3 uWeather;
uniform float uRainGrade;
uniform vec3 uBlizzard; // gust strength, player eye depth, drift time
uniform vec2 uGroundCenter;
uniform float uBoltSeed, uRays;
uniform mat4 uViewToWorld, uGroundField;
uniform vec3 uFlash;

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
               mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}

float cloud(vec2 p) {
    float a = noise(p);
    float b = noise(p * 2.06 + vec2(17.2, 4.1));
    float c = noise(p * 4.1 + vec2(3.8, 29.1));
    return a * 0.61 + b * 0.27 + c * 0.12;
}

vec3 applyLayer(vec3 scene, vec3 camera, vec3 ray, float sceneDepth, int layer) {
    float opacity = uOpacity[layer];
    if (opacity < 0.001 || ray.y <= 0.001) return scene;

    // Renderer Y points down. Only draw a sheet when the eye is above it.
    // The unnormalized ray has eye-space Z = -1, so t is linear eye depth.
    float gap = uPlaneY[layer] - camera.y;
    float t = gap / ray.y;
    if (t < uNear || t >= sceneDepth) return scene;
    float visibility = smoothstep(1.0, 8.0, gap) * smoothstep(0.0, 3.0, sceneDepth - t);
    float index = float(layer);
    float coverage = uWeather.x;
    float blanket = uCloudStyle.x;
    float storm = uCloudStyle.y;
    float winter = uCloudStyle.z;
    vec2 p = (camera + ray * t).xz * (0.074 - index * 0.011);
    vec2 drift = vec2(-0.019, 0.006) * uTimeLocal * (1.0 + index * 0.35);
    p += index * vec2(19.3, 38.1) + drift;
    // Snow spreads into broad pillows; storms stack narrower, sheared ridges.
    p *= mix(vec2(1.0), vec2(.70), winter);
    p.x += storm * .58 * p.y;
    float broad = cloud(p);
    float wisps = cloud(p * vec2(1.41, 2.19 + blanket * 1.4) + drift * .35 + vec2(9.0, 3.0));
    float shape = broad * .74 + wisps * .26;
    if (blanket > .001) {
        float sheet = cloud(p * vec2(.67, 1.62) + vec2(11.2, 18.9));
        shape = mix(shape, sheet * .79 + broad * .21, blanket);
    }
    float billows = smoothstep(.31 + uCloudStyle.w * .15 - blanket * .15,
        .77 + uCloudStyle.w * .09 - blanket * .27, shape);
    float veil = smoothstep(.18, .85, wisps);
    billows = mix(billows, .23 + .67 * shape, winter);
    billows = mix(billows, smoothstep(.26, .68, broad + .24 * (wisps - .5)), storm);
    float banks = smoothstep(.61, .96, billows) * .54;
    float amount = opacity * uDensity * visibility * (billows * mix(.63, .86, blanket) + banks * .83 + .03 * veil);
    vec3 shade = mix(vec3(1.0) + uCloudStyle.w * vec3(.07, .05, .02), vec3(.65, .73, .81), storm);
    shade = mix(shade, vec3(.95, 1.0, 1.07), winter * .76);
    vec3 cloudLight = uCloudColor * shade * (.91 + broad * .16 + index * .025);
    cloudLight *= 1.0 - coverage * blanket * .13;
    // Illuminate only a break in the low sheet, using its own cloud mask.
    if (layer == 0 && uRays > .0) {
        float gapLight = 1.0 - smoothstep(.04, .35, billows);
        float shaft = smoothstep(.28, .74, noise(vec2(p.x + p.y * .32, p.y * .12)));
        scene += vec3(1.0,.92,.76) * gapLight * shaft * uRays * visibility * opacity * uDensity;
    }
    // Keep overhead clouds, but do not paint a pale sheet across the rainy foreground.
    float foreground = smoothstep(25.0, 95.0, sceneDepth);
    amount *= mix(1.0, mix(.08, .68, foreground), uRainGrade);
    return mix(scene, cloudLight, clamp(amount, 0.0, 0.68));
}

float mistAt(vec3 world) {
    vec2 local = (world.xz - uGroundRect.xy) * uGroundRect.z;
    if (any(lessThan(local, vec2(0.0))) || any(greaterThan(local, vec2(1.0)))) return 0.0;
    vec2 coord = local * 3.0;
    ivec2 cell = min(ivec2(coord), ivec2(2));
    vec2 f = coord - vec2(cell);
    float a = mix(uGroundField[cell.y][cell.x], uGroundField[cell.y][cell.x+1], f.x);
    float b = mix(uGroundField[cell.y+1][cell.x], uGroundField[cell.y+1][cell.x+1], f.x);
    float height = mix(a, b, f.y) - world.y;
    float layer = smoothstep(-.8, .1, height) * (1.0 - smoothstep(.45, 2.8, height));
    if (layer <= .001) return 0.0;
    vec2 distance = abs(world.xz - uGroundCenter);
    float fade = 1.0 - smoothstep(8.0, 14.0, max(distance.x, distance.y));
    vec2 drift = vec2(.01, -.007) * uTimeLocal;
    float pocket = smoothstep(.30, .73, cloud(world.xz * vec2(.12, .17) + drift));
    return pocket * layer * fade;
}

vec3 groundMist(vec3 scene, vec3 camera, vec3 ray, float depth) {
    if (!uHasDepth || uGroundRect.w <= 0.0 || depth < 4.5 || depth > 220.0) return scene;
    // Sample the visible end of the ray, before the first opaque surface.
    float amount = mistAt(camera + ray * (depth - .6)) * .50 +
        mistAt(camera + ray * (depth - 2.0)) * .32 +
        mistAt(camera + ray * (depth - 4.2)) * .18;
    return mix(scene, vec3(.63, .69, .68), amount * uGroundRect.w * mix(1.0, .08, uRainGrade));
}

float fork(vec2 p, vec2 start, vec2 end, float seed, float wiggle) {
    vec2 along = end - start;
    float span = length(along);
    if (span < .003) return 0.0;
    along /= span;
    vec2 across = vec2(-along.y, along.x);
    vec2 local = p - start;
    float position = dot(local, along) / span;
    if (position < 0.0 || position > 1.0) return 0.0;
    float jag = (noise(vec2(position * 14.0, seed)) - .5) * wiggle * sin(position * 3.141593);
    float d = abs(dot(local, across) - jag);
    return 1.0 - smoothstep(.001, .004, d)
        + .30 * (1.0 - smoothstep(.004, .023, d));
}

void main() {
    vec4 scene = texture(uTexture, vUv);
    vec2 eye = (vUv * 2.0 - 1.0 + uProjection.zw) / uProjection.xy;
    vec3 ray = mat3(uViewToWorld) * vec3(eye, -1.0);
    vec3 camera = uViewToWorld[3].xyz;
    float sceneDepth = uHasDepth ? linearDepth(vUv) : uFar;
    scene.rgb = groundMist(scene.rgb, camera, ray, sceneDepth);
    for (int layer = 0; layer < 3; ++layer) {
        scene.rgb = applyLayer(scene.rgb, camera, ray, sceneDepth, layer);
    }
    if (dot(uAtmosphere, vec4(1.0)) > 0.0) {
        vec3 ambient = mix(vec3(0.68, 0.75, 0.84), vec3(1.09, 1.046, .97), uAtmosphere.y);
        scene.rgb *= mix(vec3(1.0), ambient, uAtmosphere.x * (1.0 - uRainGrade));
        // Grade the composited world consistently, independent of terrain masks.
        float lum = dot(scene.rgb, vec3(.2126, .7152, .0722));
        vec3 rainy = mix(scene.rgb, vec3(lum), .32) * vec3(.73, .78, .76);
        scene.rgb = mix(scene.rgb, rainy, uRainGrade);
        float haze = uAtmosphere.z * smoothstep(4.0, 110.0, sceneDepth);
        vec3 mist = mix(vec3(.60, .69, .76), vec3(.68, .73, .72), uWeather.y);
        mist = mix(mist, vec3(.73, .60, .43), uWeather.z);
        scene.rgb *= mix(vec3(1.0), vec3(1.05, .92, .76), uWeather.z * .48);
        scene.rgb = mix(scene.rgb, mist, haze * mix(1.0, .12 + .30 * smoothstep(45.0, 130.0, sceneDepth), uRainGrade));
        float light = uAtmosphere.w;
        if (light > .001) {
            vec2 aspect = vec2(uResolution.x / max(1.0, uResolution.y), 1.0);
            vec2 start = uBolt.xy * aspect, end = uBolt.zw * aspect;
            vec2 center = mix(start, end, .58);
            vec2 side = center + vec2(.05, -.08);
            float bolt = fork(vUv * aspect, start, end, uBoltSeed, .06);
            bolt += .62 * fork(vUv * aspect, center, side, uBoltSeed + 7.0, .04);
            // Even with no bolt on screen, the strike lights the side it came from.
            vec2 toward = normalize(uFlash.xy + vec2(0.0001));
            float bearing = clamp(.5 + .5 * dot((vUv - vec2(.5)) * aspect, toward), 0.0, 1.0);
            scene.rgb = mix(scene.rgb, vec3(.78,.86,.99), light * .22);
            scene.rgb += vec3(.66,.79,1) * light * (.16 + .42 * bearing * bearing);
            scene.rgb += vec3(.66,.79,1) * bolt * light;
        }
    }
    if (uBlizzard.x > 0.0) {
        // Relative depth keeps the safe zone with the actors as the camera zooms.
        float farField = uHasDepth ? smoothstep(15., 65., sceneDepth - uBlizzard.y) : 0.;
        vec3 base = texture(uTexture, vUv).rgb;
        scene.rgb = mix(base, scene.rgb, .24 + .76 * farField);
        if (farField > 0.) {
            vec3 p = camera + ray * min(sceneDepth, uBlizzard.y + 100.);
            float sheet = noise(vec2(p.x * .043 - uBlizzard.z * .72, p.y * .21 + p.z * .07));
            scene.rgb = mix(scene.rgb, vec3(.71,.78,.83), farField * uBlizzard.x * (.58 + .22 * sheet));
        }
    }
    fragColor = scene;
}
`;

const CLOUD_COLOR = [0.83, 0.87, 0.90];
export function skyProfile({ cover, rain, snow, storm, sun, wind }) {
    const banks = clamp01(storm * .85 + rain * .30);
    return {
        coverage: .08 + .92 * clamp01(cover), banks, softness: snow,
        sheet: clamp01((cover - .42) * 2.15) * (1 - .78 * banks),
        rays: .08 * sun * clamp01((cover - .18) * 5) * clamp01((.78 - cover) * 5)
            * (1 - snow) * (1 - banks),
        speed: .48 + wind * 1.15 + .55 * banks - .22 * snow,
    };
}
const LAYERS = [
    { key: 'low', height: 7, delay: 0, opacity: 0.73 },
    { key: 'mid', height: 17, delay: 18, opacity: 0.62 },
    { key: 'high', height: 27, delay: 36, opacity: 0.54 },
];

function zoomOpacity(start, distance) {
    const t = Math.max(0, Math.min(1, (distance - start) / 32));
    return (t * t * (3 - 2 * t)) ** 1.65;
}

function playerDistance(view, player) {
    const [x, z, height] = player;
    return -(view[2] * (x + 0.5) - view[6] * (height || 0) + view[10] * (z + 0.5) + view[14]);
}

function groundHeight({ cellHeights, cellTexture }) {
    if (!cellHeights?.length) return 0;
    // Sample visible terrain once for a map-wide datum, independent of the player.
    const samples = [];
    const stride = Math.max(1, Math.ceil(cellHeights.length / 4 / 1024));
    for (let i = 0; i * 4 < cellHeights.length; i += stride) {
        const y = cellHeights[i * 4];
        if (Number.isFinite(y) && !(cellTexture?.[i] < 0)) samples.push(y);
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)] ?? 0;
}

function invertView(view, inverse) {
    // roBrowser's view is rigid: transpose its rotation, then apply it to -translation.
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) inverse[i * 4 + j] = view[j * 4 + i];
        inverse[12 + i] = -(view[i * 4] * view[12] + view[i * 4 + 1] * view[13] + view[i * 4 + 2] * view[14]);
    }
}


function project(view, projection, point) {
    const eye = [0, 1, 2, 3].map(i =>
        view[i] * point[0] + view[i + 4] * point[1] + view[i + 8] * point[2] + view[i + 12]);
    const w = -eye[2];
    if (w < 1) return [-5, -5];
    return [0, 1].map(i => (.5 + .5 * (
        projection[i] * eye[0] + projection[i + 4] * eye[1] + projection[i + 8] * eye[2]
    ) / w));
}

const FLASH = [
    [0, 1], [45, .66], [105, 0], [168, .63], [230, .22], [330, 0],
];

function flash(age) {
    const next = FLASH.findIndex(([time]) => time > age);
    if (next <= 0) return 0;
    const [t0, a0] = FLASH[next - 1];
    const [t1, a1] = FLASH[next];
    return lerp(a0, a1, (age - t0) / (t1 - t0));
}

// One strike, one world position. Whether a bolt is drawn depends only on the
// camera; the light and the sound do not.
export function strikeLight({ x, z, camera, player, light = 0, projection }) {
    const eye = [0, 1, 2].map(i =>
        camera[i] * x + camera[i + 4] * 0 + camera[i + 8] * z + camera[i + 12]);
    const depth = -eye[2];
    const near = Math.abs(projection?.[0]) > 1e-4 ? Math.abs(projection[0]) : 2.6;
    const tall = Math.abs(projection?.[5]) > 1e-4 ? Math.abs(projection[5]) : 3.4;
    const ndcX = depth > .01 ? eye[0] * near / depth : (eye[0] < 0 ? -9 : 9);
    const ndcY = depth > .01 ? eye[1] * tall / depth : 0;
    const limit = value => Math.max(-1.25, Math.min(1.25, value));
    return {
        bolt: light > 0 && depth > 1 && Math.abs(ndcX) < 1 && Math.abs(ndcY) < 1,
        light: light > 0 ? light : 0,
        direction: [limit(ndcX), limit(ndcY)],
    };
}

export default function init(parameters, api) {
    parameters = { ...inGameDefaults, ...legacyLauncher, ...parameters };
    const audio = weatherAudio();
    const { settings, showConditions } = weatherOptions(parameters, api, audio.testThunder);
    const particles = precipitation();
    const rainPair = poolRainComposite();
    const surfaces = createGround();
    const scenery = createScenerySnow();
    const snowTracks = createSnowTracks();
    let snowFloorReady = false;
    const pools = rainPools();
    let poolLevel = 0, poolVisible = false, wetLevel = 0, wetAmount = 0, wetGL;
    let impactRain = 0;
    const contacts=wetContacts(), impacts=[], contactUniform=new Float32Array(16);
    const wetInverse=new Float32Array(16), wetRows=Array.from({length:4},()=>new Float64Array(8));
    let wetTime=0;
    const camera = { view: new Float32Array(16), viewToWorld: new Float32Array(16), projection: null, eye: [0, 0, 0] };
    api.cleanup?.(audio.dispose);
    let lastTick, suppressedFog, previousFogUse, region, ground, active;
    let sampled, regional, visual, weather, strike, lastStrike;
    let currentMap, indoorMaps, indoorRequest, mapMist, lastPreview, lastPreviewSince;
    let deposits = depositState();
    let surfaceState;
    const values = {
        uOpacity: [0, 0, 0], uPlaneY: [0, 0, 0],
        uDensity: 0, uTimeLocal: 0, uCloudColor: CLOUD_COLOR,
        uProjection: [0, 0, 0, 0], uViewToWorld: new Float32Array(16),
        uAtmosphere: [0, 0, 0, 0], uWeather: [0, 0, 0], uRainGrade: 0, uBlizzard: [0,0,0], uCloudStyle: [0, 0, 0, 0],
        uGroundCenter: [0, 0], uGroundRect: new Float32Array(4), uGroundField: new Float32Array(16),
        uBolt: [-5, -5, -5, -5], uBoltSeed: 0, uRays: 0,
        uFlash: [0, 0, 0],
    };
    values.uViewToWorld[15] = 1;

    function restoreFog() {
        if (suppressedFog) suppressedFog.use = previousFogUse;
        suppressedFog = null;
    }

    function clearEffects() {
        setSettledSnow(0);
        snowFloorReady = false;
        surfaceState = undefined;
        wetAmount=0;
        impactRain=0;
        active = false;
        weather = null;
        values.uOpacity.fill(0);
        values.uAtmosphere.fill(0);
        values.uWeather.fill(0);
        values.uRainGrade = 0;
        values.uBlizzard[0] = 0;
        values.uCloudStyle.fill(0);
        values.uRays = 0;
        values.uFlash.fill(0);
        values.uBolt = [-5, -5, -5, -5];
        values.uGroundRect[3] = 0;
    }

    function simulate(ctx, elapsed) {
        const now = Date.now();
        const second = Math.floor(now / 1000);
        if (second !== sampled) {
            regional = forecast(region, second * 1000);
            sampled = second;
        }
        const preview = settings.preview && WEATHER[settings.preview];
        if (preview && !settings.previewSince) settings.previewSince = now;
        const climate = preview ? { ...preview, id: settings.preview } : regional;
        showConditions(region, climate);
        visual ??= { ...climate };
        const blend = 1 - Math.exp(-elapsed / 2300);
        for (const key of ['cover', 'rain', 'snow', 'mist', 'storm', 'wind', 'sun', 'dust']) {
            visual[key] = lerp(visual[key] ?? 0, climate[key] ?? 0, blend);
        }
        const intensity = settings.effects / 100;
        const precipitationScale = settings.precipitation / 100 * intensity;
        weather = {
            rain: visual.rain * precipitationScale * settings.rain_intensity / 100,
            snow: visual.snow * precipitationScale * settings.snow_intensity / 100,
            dust: visual.dust * precipitationScale * settings.dust_intensity / 100,
            wind: visual.wind * settings.speed / 100,
        };

        if (lastPreview !== settings.preview || lastPreviewSince !== settings.previewSince) {
            lastPreview = settings.preview;
            lastPreviewSince = settings.previewSince;
            strike = undefined;
            audio.stop();
        }
        const event = strikeAt(region, now, climate, preview ? settings.previewSince : undefined);
        if (event && now - event.at < 3500 && event.at !== lastStrike) {
            lastStrike = event.at;
            const radius = 12 + event.distance * 33;
            const x = ctx.player[0] + Math.cos(event.azimuth) * radius;
            const z = ctx.player[1] + Math.sin(event.azimuth) * radius;
            strike = { ...event, x, z };
        }
        if (!settings.thunder) {
            audio.stop();
        } else if (strike && !strike.audible && now - strike.at < 3500) {
            strike.audible = audio.thunder(strike.distance, strike.azimuth,
                settings.thunder / 100, (now - strike.at) / 1000);
        }

        let light = 0;
        if (strike && settings.lightning) {
            light = flash(now - strike.at) * (0.92 - strike.distance * .33) * intensity;
            if (light > 0) {
                const view = strikeLight({
                    x: strike.x, z: strike.z, camera: ctx.modelView,
                    player: ctx.player, light, projection: ctx.projection,
                });
                values.uFlash = [view.direction[0], view.direction[1], light];
                if (view.bolt) {
                    const { x, z } = strike;
                    values.uBolt = [
                        ...project(ctx.modelView, ctx.projection, [x - 6, ground - 42, z - 4]),
                        ...project(ctx.modelView, ctx.projection, [x, ground - 1, z]),
                    ];
                    values.uBoltSeed = strike.seed % 997;
                } else {
                    values.uBolt = [-5, -5, -5, -5];
                }
            }
        }

        poolLevel = advancePools(poolLevel, weather.rain, elapsed / 1000);
        wetLevel = advanceWet(wetLevel,weather.rain,elapsed/1000);
        wetTime=ctx.tick*.001;
        weather.gust = blizzardForce(visual.snow, weather.snow, wetTime);
        values.uBlizzard = [weather.gust, playerDistance(ctx.modelView,ctx.player), wetTime];
        audio.wind(weather.gust, settings.rain_volume / 100);
        audio.rain(weather.rain,settings.rain_volume/100);
        const actorList=[{id:'local',x:ctx.player[0]+.5,z:ctx.player[1]+.5,local:true}];
        // The shipping game does not expose a nearby-actor feed to normal mods.
        // Consume a host feed when present, without enabling or depending on Agent Play.
        for (const actor of (Array.isArray(ctx.actors) ? ctx.actors.slice(0,48) : [])) {
            if (!actor.local && actor.position) actorList.push({id:actor.id,x:actor.position[0]+.5,z:actor.position[1]+.5});
        }
        while(impacts.length && wetTime-impacts[0].at>.85) impacts.shift();
        for (const hit of contacts.step(actorList,wetTime)) {
            const inPool=pools.filledAt(hit.x,hit.z,poolLevel);
            if (hit.local && (wetLevel>.07 || inPool)) audio.footstep(inPool,settings.wet_step_volume/100);
            if (inPool && settings.contact_ripples>0) {
                impacts.push({...hit,at:wetTime});
                if (impacts.length>4) impacts.shift();
            }
        }
        contactUniform.fill(0);
        impacts.forEach((hit,i)=>contactUniform.set([hit.x,hit.z,wetTime-hit.at,hit.local?1:.75],i*4));
        stepDeposits(deposits, {snow:weather.snow, naturalSnow:visual.snow, rain:weather.rain, sun:visual.sun}, elapsed / 1000);
        snowTracks.step(ctx.player[0]+.5, ctx.player[1]+.5, deposits.snow, weather.snow, elapsed/1000);
        const settled = depositProfile(deposits);
        setSettledSnow(settled.snow);
        const fog = ctx.fog;
        const tone = fog?.exist && fog.color?.length === 3
            ? 0.8 * (fog.color[0] + fog.color[1] + fog.color[2]) / 3 : 0.6;
        surfaceState = {
            ...settled, marks:snowTracks.marks,
            sky: [0.44 * tone + 0.10, 0.50 * tone + 0.11, 0.56 * tone + 0.12],
        };

        const haunted = region.climate === 'haunted';
        const dust = visual.dust * intensity;
        values.uAtmosphere = [(.28 + visual.cover * .55) * intensity, visual.sun,
            visual.mist * intensity * (haunted ? .43 : .74) + dust * .53, light];
        values.uWeather = [visual.cover, haunted ? 1 : 0, dust];
        values.uRainGrade = clamp01(visual.rain * 1.18 * intensity);
        const sky = skyProfile(visual);
        values.uCloudStyle = [sky.sheet, sky.banks, sky.softness, clamp01((.58 - visual.cover) * 1.72)];
        values.uRays = sky.rays;
        if (mapMist && settings.ground_fog) {
            const drift = (1 - visual.wind * .42) * (.70 + visual.mist * .30);
            mapMist.update(ctx.player, settings.ground_fog / 100 * intensity * drift);
            values.uGroundRect = mapMist.rect;
            values.uGroundField = mapMist.heights;
            values.uGroundCenter[0] = ctx.player[0] + .5;
            values.uGroundCenter[1] = ctx.player[1] + .5;
        }
        return sky;
    }

    function enterOutdoor(map) {
        region = outdoorRegion(map, indoorMaps);
        if (!region) {
            visual = undefined;
            showConditions();
            return;
        }
        ground = groundHeight(map);
        mapMist = mistField(map, ground);
        values.uPlaneY = LAYERS.map(layer => ground - layer.height);
    }

    api.graphics.hook({
        name: 'Regional weather',
        init(_gl, map) {
            clearEffects();
            surfaces.attach(_gl, map);
            pools.attach(_gl, map);
            poolLevel = 0;
            wetLevel = 0;
            wetGL = _gl;
            contacts.clear(); impacts.length=0;
            poolVisible = false;
            lastTick = undefined;
            sampled = undefined;
            strike = undefined;
            deposits = depositState();
            snowTracks.clear();
            values.uTimeLocal = 0;
            currentMap = map;
            mapMist = undefined;
            enterOutdoor(map);
            if (map.indoors === undefined && !indoorRequest) {
                indoorRequest = readIndoorMaps().then(maps => {
                    indoorMaps = maps;
                    if (currentMap && currentMap.indoors === undefined) enterOutdoor(currentMap);
                }).catch(() => {});
            }
        },
        render(stage, ctx) {
            const { fog, modelView, projection, player, tick } = ctx;
            if (stage === 'end') {
                restoreFog();
                if (weather) particles.draw(ctx, weather, tick * .001, ground,
                    poolVisible && settings.puddle_opacity > 0 ? rainPair : null);
                return;
            }
            if (stage === 'models') {
                scenery.draw(ctx, surfaceState?.snow);
                return;
            }
            if (stage === 'ground') {
                if (weather) {
                    const needSnowFloor = surfaces.available && groundActive(surfaceState);
                    pools.capture(ctx, poolLevel, needSnowFloor || (impactRain>0 && settings.rain_splash_size>0));
                    snowFloorReady = needSnowFloor && pools.enabled();
                    poolVisible = poolLevel>.001 && pools.enabled();
                }
                return;
            }
            if (stage !== 'begin') return;
            rainPair.reset();
            poolVisible = false;
            clearEffects();
            const elapsed = Math.min(250, Math.max(0, tick - (lastTick ?? tick)));
            lastTick = tick;
            if (!region || !player || !settings.enabled || !settings.effects) {
                snowTracks.clear(); deposits.snow=0;
                showConditions();
                audio.wind(0,0); audio.rain(0,0);
                contacts.clear(); impacts.length=0;
                audio.stop();
                return;
            }

            const regionalMode = settings.mode === 'regional' || settings.preview;
            if (!regionalMode) { snowTracks.clear(); deposits.snow=0; }
            const cloudsEnabled = settings.density && LAYERS.some(layer => settings[layer.key]);
            if (!regionalMode && !cloudsEnabled) {
                showConditions(region);
                audio.wind(0,0); audio.rain(0,0);
                contacts.clear(); impacts.length=0;
                audio.stop();
                return;
            }

            if (fog) {
                suppressedFog = fog;
                previousFogUse = fog.use;
                fog.use = false;
            }

            const state = regionalMode ? simulate(ctx, elapsed) : null;
            if (!state) {
                showConditions(region);
                audio.wind(0,0); audio.rain(0,0);
                contacts.clear(); impacts.length=0;
                audio.stop();
                strike = undefined;
                visual = undefined;
            }
            values.uTimeLocal += elapsed * 0.00001 * settings.speed * (state?.speed ?? 1);
            const distance = playerDistance(modelView, player);
            const coverage = state?.coverage ?? 1;
            for (let i = 0; i < LAYERS.length; i++) {
                const { key, delay, opacity } = LAYERS[i];
                const zoom = zoomOpacity(settings.zoom_start + delay, distance);
                const cover = coverage ** (i === 2 ? .76 : 1.12);
                values.uOpacity[i] = zoom * cover * opacity * settings[key] / 100;
            }
            active = !!state || (cloudsEnabled && values.uOpacity.some(opacity => opacity >= 0.001));
            if (!active) return;

            values.uDensity = settings.density * settings.effects / 10_000;
            if (!values.uDensity) values.uOpacity.fill(0);
            values.uProjection[0] = projection[0];
            values.uProjection[1] = projection[5];
            values.uProjection[2] = projection[8];
            values.uProjection[3] = projection[9];
            invertView(modelView, values.uViewToWorld);
            const sheen=wetLevel>.004 ? wetLevel*settings.surface_wetness/100 : 0;
            const rain=weather?.rain ?? 0; // Same effective amount as falling particles, including boosted rain.
            if (state && (sheen>0 || rain>.005) && wetGL &&
                clipToWorld(modelView,projection,wetInverse,wetRows)) {
                wetAmount=sheen;
                // Contact marks stop when visible rain particles stop.
                impactRain=rain>=.008 ? rain : 0;
            }
            camera.view = modelView;
            camera.projection = projection;
            invertView(modelView, camera.viewToWorld);
            camera.eye = [camera.viewToWorld[12], camera.viewToWorld[13], camera.viewToWorld[14]];
            values.uCloudColor = fog?.exist && fog.color?.length === 3
                ? Array.from(fog.color, (value, i) => Math.max(0.55, Math.min(0.99, 0.28 * value + [0.61, 0.64, 0.67][i])))
                : CLOUD_COLOR;
        },
        free(gl) {
            currentMap = null;
            clearEffects();
            restoreFog();
            rainPair.free(gl);
            particles.free(gl);
            scenery.free(gl);
            surfaces.free();
            snowTracks.clear();
            pools.free();
            poolVisible = false;
            surfaceState = undefined;
            wetGL=undefined;
            contacts.clear(); impacts.length=0;
            audio.wind(0,0); audio.rain(0,0);
            audio.stop();
        },
    });
    // Wet surfaces before pools, snow and atmosphere. Use the same scene-depth
    // unit as the game but with explicitly high precision for reconstruction.
    api.graphics.registerPass({
        name:'Wet surfaces', fragment:WET_FRAGMENT,
        enabled:()=>wetAmount>0,
        uniforms:()=>{
            const program=wetGL.getParameter(wetGL.CURRENT_PROGRAM);
            wetGL.uniform1i(wetGL.getUniformLocation(program,'uWetDepth'),1);
            return {uWetAmount:wetAmount,uWetInverse:wetInverse,uWetEye:camera.eye};
        },
    });
    api.graphics.registerPass({
        name:'Rain impacts', fragment:RAIN_IMPACTS_FRAGMENT,
        enabled:()=>impactRain>.005 && (settings.rain_splash_size>0 || pools.hasWater()),
        uniforms:()=>({...pools.impactUniforms(poolLevel,impactRain,settings.puddle_opacity),
            uImpactRain:impactRain,uImpactSize:settings.rain_splash_size/100,uImpactInverse:wetInverse}),
    });
    // Deposit on the scene first; mist, lightning and grading affect it too.
    api.graphics.registerPass({
        name: 'Rain pools',
        fragment: POOL_FRAGMENT,
        enabled: () => poolVisible && settings.puddle_opacity > 0,
        uniforms: () => {
                    rainPair.uniforms(wetGL);
                    return pools.uniforms(poolLevel, impactRain, settings.puddle_opacity,
                        settings.puddle_shimmer, contactUniform, settings.contact_ripples);
                },
    });
    api.graphics.registerPass({
        name: 'Snow cover',
        fragment: GROUND_FRAGMENT,
        enabled: () => Boolean(settings.enabled && snowFloorReady && groundActive(surfaceState)),
                uniforms: () => {
                    // Reuse the ground-stage depth copy and its exact inverse projection.
                    const {uPoolClipToWorld} = pools.uniforms(0,0,0,0);
                    return {...surfaces.uniforms(surfaceState), uPoolClipToWorld};
                },
    });
    api.graphics.registerPass({
        name: 'Regional weather',
        fragment: FRAGMENT,
        enabled: () => Boolean(active),
        uniforms: () => values,
    });
}
