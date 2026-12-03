import { terrainCell, terrainHeight } from './terrain.js';

import { TRACK_LIMIT } from './surfaces.js';

// Snow cover composited before the regional weather pass.
const FRAGMENT = `
uniform highp sampler2D uGvGround;
uniform vec2 uGvMapSize;
uniform highp sampler2D uPoolFloor, uPoolSceneDepth;
uniform mat4 uPoolClipToWorld;
uniform vec4 uTracks[${TRACK_LIMIT}];
uniform int uTrackCount;
uniform float uGvSnow;
uniform vec3 uGvSky;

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

float snowField(vec2 xz) {
    return noise(xz * .08 + vec2(71.0, 12.0)) * .52 + noise(xz * .29 + vec2(13.0, 5.0)) * .33 +
        noise(xz * 1.6 + vec2(5.0, 41.0)) * .15;
}


// One continuous relief field for both the advancing hem and buried banks.
float drift(vec2 p, out float ridge) {
    vec2 bend=vec2(noise(p*.31),noise(p.yx*.26+17.))-.5;
    float field=snowField(p+2.*bend);
    ridge=noise(vec2(p.x*.19+p.y*.12,p.y*.65)+field*1.7);
    return field+.12*(ridge-.5);
}

bool dryFloor(ivec2 cell) {
    if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(uGvMapSize)))) return false;
    vec4 ground = texelFetch(uGvGround, cell, 0);
    return ground.g < 0.5 && ground.b > 0.5;
}

// Distance to a non-floor edge or corner in the nearest quadrant. Keep the
// cell centre fully treated even on a narrow path, never paint its neighbors.
float floorCoverage(vec2 pos) {
    ivec2 cell = ivec2(floor(pos));
    vec2 offset = fract(pos) - 0.5;
    ivec2 side = ivec2(sign(offset));
    vec2 gap = 0.5 - abs(offset);
    float d = 0.5;
    if (!dryFloor(cell + ivec2(side.x, 0))) d = min(d, gap.x);
    if (!dryFloor(cell + ivec2(0, side.y))) d = min(d, gap.y);
    if (!dryFloor(cell + side)) d = min(d, length(gap));
    return smoothstep(0.0, 0.5, d);
}

// Fetch the two corners of each bank at a GND side seam. In this world
// increasing Y goes downhill. A vertical normal alone is not a ledge.
float bankHeight(ivec2 cell, ivec2 along, float t) {
    return mix(texelFetch(uGvGround, cell, 0).r,
               texelFetch(uGvGround, cell + along, 0).r, t);
}
float ledgeLip(vec3 world, vec3 normal, float depth, float brush) {
    ivec2 across = abs(normal.x) > abs(normal.z) ? ivec2(1,0) : ivec2(0,1);
    ivec2 along = across.yx;
    vec2 grid = world.xz * .5;
    float a = dot(grid, vec2(across)), b = dot(grid, vec2(along));
    if (abs(a-round(a)) > .012) return 0.;
    ivec2 bank = 2*(int(round(a))*across + int(floor(b))*along);
    ivec2 sub = int(fract(b)*2.)*along;
    if (!dryFloor(bank+sub) || !dryFloor(bank-across+sub)) return 0.;
    float h0 = bankHeight(bank, along, fract(b));
    float h1 = bankHeight(bank-across, along, fract(b));
    float drop = world.y-min(h0,h1);
    if (abs(h1-h0)<.10 || drop<-.015 || drop>abs(h1-h0)) return 0.;
    float hem = depth * (.09+.50*brush);
    return 1.-smoothstep(hem-.035,hem+.035,drop);
}

void main() {
    // This pass replaces the frame, so anything it does not treat is copied
    // straight through instead of discarded.
    vec4 source = texture(uTexture, vUv);
    vec3 src = source.rgb;
    ivec2 size = textureSize(uPoolFloor, 0);
    if (!uHasDepth || any(notEqual(size, textureSize(uPoolSceneDepth,0)))) { fragColor=source; return; }
    ivec2 px=ivec2(vUv*vec2(size));
    float d=texelFetch(uPoolFloor,px,0).r;
    vec2 uvCenter=(vec2(px)+.5)/vec2(size);
    vec4 point=uPoolClipToWorld*vec4(uvCenter*2.-1.,d*2.-1.,1.);
    vec3 world=point.xyz/point.w;
    vec3 n=normalize(cross(dFdx(world),dFdy(world))+vec3(1e-9));
    if(n.y>0.) n=-n;
    float up=-n.y;
    if(d>=1. || d!=texelFetch(uPoolSceneDepth,px,0).r) { fragColor=source; return; }
    vec2 uv = world.xz / uGvMapSize;
    bool inside = uv.x >= 0.0 && uv.y >= 0.0 && uv.x < 1.0 && uv.y < 1.0;
    vec4 ground = inside ? texture(uGvGround, uv) : vec4(0.0, 0.0, 0.0, 0.0);
    ivec2 tile = ivec2(floor(world.xz * 0.5)) * 2;
    vec4 heights = vec4(texelFetch(uGvGround, tile, 0).r,
        texelFetch(uGvGround, tile + ivec2(1,0), 0).r,
        texelFetch(uGvGround, tile + ivec2(0,1), 0).r,
        texelFetch(uGvGround, tile + ivec2(1,1), 0).r);
    vec2 f = fract(world.xz * 0.5);
    float terrainY = f.x >= f.y ? heights.x + (heights.y-heights.x)*f.x + (heights.w-heights.y)*f.y
        : heights.x + (heights.w-heights.z)*f.x + (heights.z-heights.x)*f.y;
    float above = abs(world.y - terrainY);
    if (!inside || ground.g > 0.5 || ground.b < 0.5) { fragColor = source; return; }
    bool wall = up < .08;
    if (!wall && above > .18) { fragColor=source; return; }
    // Height and the two depth buffers identify the surface. Do not use the
    // triangle's constant normal as opacity: let a continuous drift contour
    // cross the fold. A domain warp bends the banks without softening them.
    float ridge;
    float relief=drift(world.xz,ridge);
    float depth=clamp(uGvSnow,0.,1.);
    float shore=mix(.66,.09,depth);
    float terrainMatch = wall ? ledgeLip(world,n,depth,ridge) : 1.-smoothstep(.06,.18,above);
    float blanket=smoothstep(.55,.95,depth);
    float snow=mix(smoothstep(shore,shore+.065,relief),1.,blanket)*terrainMatch;
    if(snow<.001) { fragColor=source; return; }
    float printDepth=0.;
    for(int i=0;i<uTrackCount;i++) {
        vec4 mark=uTracks[i]; vec2 delta=world.xz-mark.xy;
        if(dot(delta,delta)>.13) continue;
        vec2 axis=vec2(cos(mark.z),sin(mark.z));
        vec2 foot=vec2(dot(delta,axis),dot(delta,vec2(-axis.y,axis.x)));
        float toe=length((foot-vec2(.085,0.))/vec2(.18,.115));
        float heel=length((foot+vec2(.14,0.))/vec2(.095,.092));
        printDepth=max(printDepth,mark.w*(1.-smoothstep(.73,1.14,min(toe,heel))));
    }
    float lum=dot(src,vec3(.299,.587,.114));
    float crest=smoothstep(.36,.79,ridge)*smoothstep(.32,.89,depth);
    vec3 powder=mix(vec3(.76,.81,.87),vec3(.97,.98,.99),crest)
        *(.78+.27*lum)*clamp(uGvSky.b/.56,.8,1.06);
    // Paint a second shoulder above the advancing hem: once the drifts
    // meet, its lee face still falls onto snow, not onto exposed terrain.
    float bank=relief-max(shore,.36);
    float body=smoothstep(-.07,.15,bank);
    float shoulder=4.*body*(1.-body);
    float unused;
    float rise=relief-drift(world.xz-vec2(.24),unused);
    float facing=clamp(rise*19.,-1.,1.);
    float lee=max(-facing,0.);
    float roll=shoulder*(.11*max(facing,0.)-.28*lee);
    float toe=1.-smoothstep(.012,.065,abs(bank+.042));
    float broken=smoothstep(.32,.68,noise(world.xz*1.42+9.));
    float contact=toe*broken*lee;
    float paint=smoothstep(.28,.82,depth);
    powder+=paint*(vec3(1.,.92,.78)*(roll+.045*body)
        -vec3(.18,.15,.11)*contact);
    vec3 color=mix(src,powder,snow*(.22+.56*depth)*(1.-.60*printDepth));
    // At depth the boot compresses snow rather than exposing the dirt below.
    color=mix(color,powder*(1.-.16*printDepth),blanket*snow);
    color*=1.-.11*printDepth*snow;
    fragColor = vec4(mix(src, color, floorCoverage(world.xz)), source.a);
}
`;

export const GROUND_FRAGMENT = FRAGMENT;

// Pack terrain corner heights, native water and valid ground.
export function buildGround(gl, map) {
    if (!map?.cellHeights?.length || !(map.width > 0) || !(map.height > 0)) return null;
    const width = map.width * 2, height = map.height * 2;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (width > limit || height > limit) return null;
    const grid = Array.from({ length: map.width * map.height }, (_, i) => terrainCell(map, i % map.width, Math.floor(i / map.width)));
    const data = new Float32Array(width * height * 4);
    const cellType = typeof map.altitude?.cellType === 'function';
    for (let z = 0; z < map.height; z++) for (let x = 0; x < map.width; x++) {
        const cell = grid[z * map.width + x];
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
            const at = ((z * 2 + j) * width + x * 2 + i) * 4;
            const bits = map.altitude?.cellType?.(x * 2 + i, z * 2 + j) || 0;
            data[at] = cell.valid ? cell.heights[j * 2 + i] : 0;
            const native = typeof map.water === 'function' ? map.water() : null;
            const y = terrainHeight(cell.heights || [0,0,0,0], (i + .5) * .5, (j + .5) * .5);
            data[at + 1] = (bits & (map.altitude?.TYPE?.WATER ?? 4)) ||
                (Number.isFinite(native?.level) && y >= native.level - Math.abs(native.waveHeight || 0)) ? 1 : 0;
            data[at + 2] = cell.valid ? 1 : 0;
        }
    }
    const texture = gl.createTexture();
    const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, data);
    // Flags are categorical; the shader feathers only the dry side of an edge.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    return { texture, width, height, floor: cellType ? 'altitude' : 'texture' };
}

// Whether the pass has anything to paint; the engine skips it entirely when not.
export function groundActive(state) {
    return (state?.snow ?? 0) > .004;
}

export function createGround() {
    const trackData = new Float32Array(TRACK_LIMIT*4);
    let gl = null, ground = null, mapKey;
    const stats = { reason: 'new', draws: 0, map: 'none', keys: '' };

    return {
        attach(context, map) {
            gl = context;
            const key = map?.name ? String(map.name) : '';
            if (key === mapKey && ground) return;
            if (ground) gl.deleteTexture(ground.texture);
            ground = buildGround(gl, map);
            mapKey = key;
            stats.map = ground ? `${ground.width}x${ground.height} floor:${ground.floor}` : 'unavailable';
            stats.keys = Object.keys(map || {}).join(',');
            // Read-only map totals make coverage regressions diagnosable without
            // exposing player state or requiring a screenshot guess.
            let textured = 0, blocked = 0;
            for (let z = 0; z < (map?.height || 0); z++) for (let x = 0; x < map.width; x++) {
                const c = terrainCell(map, x, z);
                if (c.valid && !c.water) {
                    textured++;
                    if (map.altitude?.cellType && !(map.altitude.cellType(x * 2, z * 2) & (map.altitude.TYPE?.WALKABLE ?? 2))) blocked++;
                }
            }
            stats.coverage = { textured, blocked };
        },
        // Called from the pass's uniforms(): bind the map ground to unit 2 and
        // hand the engine the values the fragment expects.
        uniforms(state) {
            if (!ground || !gl) { stats.reason = 'no map ground'; return {}; }
            if (!state) { stats.reason = 'no state'; return {}; }
            if (!groundActive(state)) { stats.reason = 'dry'; return {}; }
            // The pass engine sets plain numbers as floats, so a sampler has to
            // be pointed at its unit here; the program is the one in use.
            const unit = 7;
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, ground.texture);
            const program = gl.getParameter(gl.CURRENT_PROGRAM);
            const sampler = program ? gl.getUniformLocation(program, 'uGvGround') : null;
            if (sampler) gl.uniform1i(sampler, unit);
            gl.uniform1i(gl.getUniformLocation(program,'uTrackCount'),state.marks.length);
            for (let i=0;i<state.marks.length;i++) {
                const m=state.marks[i], at=4*i;
                trackData[at]=m.x; trackData[at+1]=m.z; trackData[at+2]=m.angle; trackData[at+3]=m.strength;
            }
            if(state.marks.length) gl.uniform4fv(gl.getUniformLocation(program,'uTracks[0]'),trackData,0,state.marks.length*4);
            gl.activeTexture(gl.TEXTURE0);
            stats.reason = 'drawn';
            stats.draws++;
            return {
                uGvMapSize: [ground.width, ground.height],

                uGvSnow: state.snow,
                uGvSky: state.sky,
            };
        },
        get available() { return Boolean(ground); },
        get stats() { return stats; },
        free() {
            if (ground && gl) gl.deleteTexture(ground.texture);
            ground = null;
            mapKey = undefined;
        },
    };
}