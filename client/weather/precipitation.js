import { RAIN_TINT } from './pool-rain-composite.js';

const GRID = 37;
const LEVELS = 5;
const KINDS = [['rain', .52], ['snow', 3.75], ['dust', .91]];

export function particleProfile(kind, amount) {
    const density = (kind === 'snow' ? Math.min(amount, 1.15) : amount) * (kind === 'rain' ? 1.85 : kind === 'snow' ? 2.1 : 1);
    const width = kind === 'dust' ? 1.55 : (kind === 'rain' ? 1.22 : 1.4) + .68 * Math.min(1, amount);
    return { density, width, instances: GRID * GRID * LEVELS * Math.ceil(density) };
}
const VERTEX = `#version 300 es
precision highp float;
uniform mat4 uView, uProjection;
uniform vec3 uOrigin;
uniform vec2 uTime;
uniform vec2 uViewport;
uniform float uAmount, uKind, uWind, uWidth, uGustPhase, uSnowGust;
out vec2 vParticle;
out float vOpacity;

float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
}

void main() {
    const int side = ${GRID};
    const int levels = ${LEVELS};
    const float cellSize = 4.0;
    int cell = gl_InstanceID;
    int layer = cell / (side * side);
    float level = float(layer % levels);
    float band = float(layer / levels);
    vec2 tile = floor(uOrigin.xz / cellSize) + vec2(cell % side, (cell / side) % side) - float(side / 2);
    vec3 key = vec3(tile, float(layer));
    float seed = hash(key);
    float chance = hash(key + 41.0);
    float density = uAmount - band;
    // Neighbouring tiles share a travelling gust; fade grains at its edges.
    float gust = .5 + .5 * sin(uGustPhase + dot(tile, vec2(.17, .08)));
    if (uKind > 1.5) density *= .25 + .75 * gust;
    if (chance > density) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }
    vec2 xz = (tile + vec2(hash(key + 3.0), hash(key + 9.0))) * cellSize;
    float phase = fract(uTime.x + seed);
    bool dust = uKind > 1.5;
    bool snow = uKind > .5 && !dust;
    float spacing = dust ? 3.4 : 8.6;
    float height = -(level + 1.0 - phase) * spacing;
    vec3 world = vec3(xz.x, uOrigin.y + height + 2.0, xz.y);
    vec3 fall = vec3(uWind * 0.28, 1.0, uWind * 0.16);
    world.xz += fall.xz * height;
    if (dust) {
        fall = vec3(.84 + uWind * .55, .13, .37);
        world.xz += vec2(9.0, 4.1) * phase * (.6 + gust);
        world.y += sin(uTime.y * 2.0 + seed * 12.0) * 1.25;
    }
    if (snow) {
        vec2 drift = vec2(1., .32) * uSnowGust;
        float sweep = 36. + 10. * seed;
        world.xz += drift * (phase - .5) * sweep;
        fall.xz += drift * sweep / spacing;
        world.xz += vec2(sin(uTime.y + seed * 14.0), cos(uTime.y + seed * 9.0)) * 0.65;
    }
    vec4 head = uProjection * uView * vec4(world, 1.0);
    vec4 tail = uProjection * uView * vec4(world - fall, 1.0);
    if (head.w < 1.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    const vec2 corners[6] = vec2[6](
        vec2(-1,-1), vec2(1,-1), vec2(-1,1), vec2(-1,1), vec2(1,-1), vec2(1,1));
    vParticle = corners[gl_VertexID];
    float pixelScale = clamp(uViewport.y / max(480.0, 12.0 * head.w), 0.55, 2.6);
    vec2 axis = vec2(0, 1);
    if ((!snow || uSnowGust > .001) && tail.w > 0.1) {
        vec2 delta = (head.xy / head.w - tail.xy / tail.w) * uViewport;
        axis = normalize(delta + vec2(0.0001, 0.0001));
    }
    vec2 size = snow ? vec2(uWidth + seed * 1.7) : dust
        ? vec2(uWidth + seed * .70, 4.0 + seed * 5.0) : vec2(uWidth, 8.0 + seed * 7.0);
    float snowInk = 1.;
    if (snow) {
        // Keep the soft-edged tufts compact even when the wind turns them sideways.
        size *= mix(vec2(2.82,2.7), vec2(4.5,5.7), uSnowGust)
            * mix(1.,.52,smoothstep(64.,130.,head.w));
        snowInk = .94;
    }
    vec2 offset = axis * vParticle.y * size.y + vec2(axis.y, -axis.x) * vParticle.x * size.x;
    gl_Position = head;
    gl_Position.xy += offset * pixelScale * 2.0 * head.w / uViewport;

    vOpacity = (snow ? snowInk : dust ? .58 : .72) * smoothstep(0.0, 0.12, density - chance) *
        smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.86, 1.0, phase)) *
        (1.0 - smoothstep(132.0, 220.0, head.w));
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform float uKind;
in vec2 vParticle;
in float vOpacity;
out vec4 color;

// Joined, off-center snow lobes; only the outer rim feathers into the scene.
float flake(vec2 p) {
    float d = length((p+vec2(.14,.08))*vec2(1.08,1.))-.64;
    d = min(d,length(p-vec2(.32,.08))-.46);
    d = min(d,length(p-vec2(-.02,.37))-.42);
    return 1.-smoothstep(-.12,.08,d);
}

void main() {
    float shape = abs(uKind - 1.0) > .5
        ? (1.0 - smoothstep(0.05, 1.0, abs(vParticle.x))) * (1.0 - abs(vParticle.y))
        : flake(vParticle);
    if (shape * vOpacity < .002) discard;
    vec3 tint = uKind < .5 ? ${RAIN_TINT} : uKind < 1.5 ? vec3(.93,.97,1) : vec3(.83,.70,.49);
    if (abs(uKind-1.)<.5) tint = mix(vec3(.74,.83,.92),vec3(.99,.99,1.),smoothstep(-.64,.18,vParticle.y));
    color = vec4(tint, shape * vOpacity);
}
`;

export function precipitation() {
    let program, locations, vao;
    const uniforms = ['uView', 'uProjection', 'uOrigin', 'uTime', 'uViewport', 'uAmount', 'uKind', 'uWind', 'uWidth', 'uGustPhase', 'uSnowGust'];
    return {
        draw(ctx, state, time, ground, rainPair) {
            const { gl, modelView, projection, player, createProgram } = ctx;
            if (!gl?.drawArraysInstanced || !createProgram || Math.max(state.rain, state.snow, state.dust) < .008) return;
            if (!program) {
                program = createProgram(VERTEX, FRAGMENT);
                vao = gl.createVertexArray();
                locations = Object.fromEntries(uniforms.map(name => [name, gl.getUniformLocation(program, name)]));
            }
            const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
            const savedVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
            const writeDepth = gl.getParameter(gl.DEPTH_WRITEMASK);
            const depthFunction = gl.getParameter(gl.DEPTH_FUNC);
            const blend = gl.isEnabled(gl.BLEND);
            const depth = gl.isEnabled(gl.DEPTH_TEST);
            const blendFactors = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA]
                .map(name => gl.getParameter(name));

            gl.useProgram(program);
            gl.bindVertexArray(vao);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
            gl.depthMask(false);
            gl.enable(gl.BLEND);
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
            gl.uniformMatrix4fv(locations.uView, false, modelView);
            gl.uniformMatrix4fv(locations.uProjection, false, projection);

            gl.uniform2f(locations.uViewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
            gl.uniform1f(locations.uSnowGust, state.gust ?? 0);
            gl.uniform1f(locations.uWind, state.wind);
            gl.uniform1f(locations.uGustPhase, (time * .81) % (Math.PI * 2));
            for (let kind = 0; kind < KINDS.length; kind++) {
                const [name, period] = KINDS[kind];
                const amount = state[name];
                if (amount < .008) continue;
                const { density, width, instances } = particleProfile(name, amount);
                // The map median can put the entire storm below an elevated trail.
                const storm = name === 'snow' && state.gust > 0;
                const base = storm && Number.isFinite(player[2]) ? -player[2] : ground;
                gl.uniform3f(locations.uOrigin, player[0], base, player[1]);
                gl.uniform1f(locations.uAmount, density);
                gl.uniform1f(locations.uWidth, width);
                gl.uniform1f(locations.uKind, kind);
                gl.uniform2f(locations.uTime, (time % period) / period, time % (Math.PI * 2));
                if (kind === 0) rainPair?.before(gl);
                gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instances);
                if (kind === 0) rainPair?.after(gl);
            }
            gl.blendFuncSeparate(...blendFactors);
            if (!blend) gl.disable(gl.BLEND);
            gl.depthMask(writeDepth);
            gl.depthFunc(depthFunction);
            if (!depth) gl.disable(gl.DEPTH_TEST);
            gl.bindVertexArray(savedVao);
            gl.useProgram(savedProgram);
        },
        free(gl) {
            if (program) gl.deleteProgram(program);
            if (vao) gl.deleteVertexArray(vao);
            program = vao = locations = undefined;
        },
    };
}
