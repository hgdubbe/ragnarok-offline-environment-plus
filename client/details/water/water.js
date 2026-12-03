import SceneCopy from './scene-copy.js';
import * as Reflection from './reflection.js';

export const VERTEX = `#version 300 es
precision highp float;

in vec3 aPosition;
in vec2 aTextureCoord;
out vec2 vUv;
out vec2 vWorld;
out vec3 vEye;
out vec2 vSlope;
uniform mat4 uModelView;
uniform mat4 uProjection;
uniform float uClock;
uniform float uAmplitude;
uniform float uFrequency;

void main() {
    vUv = aTextureCoord;
    vWorld = aPosition.xz;
    vec2 first = vec2(0.42, 0.21);
    vec2 second = vec2(-0.24, 0.51);
    float a = dot(vWorld, first) * uFrequency + uClock;
    float b = dot(vWorld, second) * uFrequency - uClock * 0.73;
    float height = uAmplitude * (sin(a) * 0.65 + sin(b) * 0.35);
    vSlope = uAmplitude * uFrequency * (cos(a) * first * 0.65 + cos(b) * second * 0.35);
    // The Offline map coordinate system has negative Y up.
    vec4 eye = uModelView * vec4(aPosition - vec3(0.0, height, 0.0), 1.0);
    vEye = eye.xyz;
    gl_Position = uProjection * eye;
}`;

export const FRAGMENT = `#version 300 es
precision highp float;

in vec2 vUv;
in vec2 vWorld;
in vec3 vEye;
in vec2 vSlope;
out vec4 fragColor;

uniform mat4 uModelView;
uniform mat4 uProjection;
uniform sampler2D uFrame;
uniform sampler2D uNextFrame;
uniform sampler2D uDepth;
uniform sampler2D uScene;
uniform sampler2D uMirror;
uniform bool uHasDepth;
uniform bool uHasColor;
uniform bool uHasMirror;
uniform vec2 uScreen;
uniform float uClock;
uniform float uFrameBlend;
uniform float uOpacity;
uniform float uRipple;
uniform float uRefraction;
uniform float uSunGloss;
uniform float uLightShafts;
uniform float uTransparency;
uniform float uDepthFalloff;
uniform float uReflection;
uniform vec3 uLight;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform bool uFogUse;
uniform vec2 uFogRange;
uniform vec3 uFogColor;

float wave_hash(vec2 point) {
	vec3 p = fract(vec3(point.xyx) * 0.1031);
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

// Value noise with analytic derivatives. Independent advected scales avoid the
// lattice of aligned highlights produced by crossing two periodic sine slopes.
vec3 noise_slope(vec2 point) {
	vec2 cell = floor(point);
	vec2 f = fract(point);
	vec2 blend = f*f*f*(f*(f*6.0-15.0)+10.0);
	vec2 derivative = 30.0*f*f*(f*(f-2.0)+1.0);
	float a = wave_hash(cell);
	float b = wave_hash(cell+vec2(1,0));
	float c = wave_hash(cell+vec2(0,1));
	float d = wave_hash(cell+vec2(1,1));
	float cross_term = a-b-c+d;
	return vec3(a+(b-a)*blend.x+(c-a)*blend.y+cross_term*blend.x*blend.y,
		derivative.x*((b-a)+cross_term*blend.y),
		derivative.y*((c-a)+cross_term*blend.x));
}


float viewDepth(vec2 uv) {
    float ndc = texture(uDepth, uv).r * 2.0 - 1.0;
    return uProjection[3][2] / (ndc + uProjection[2][2]);
}

vec2 screenUv(vec3 p) {
    vec4 clip = uProjection * vec4(p, 1.0);
    return clip.xy / clip.w * 0.5 + 0.5;
}

// Integrate soft sunlight along the camera ray below the surface. Each
// sample follows the sun back to the surface, so the light stays anchored
// in world space and the bands slope with the map's sunlight.
vec3 underwaterShafts(float thickness, mat3 eye) {
    vec3 eyeRay = normalize(vEye);
    vec3 waterRay = transpose(eye) * eyeRay;
    vec3 sun = transpose(eye) * uSun;
    float elevation = -sun.y;
    if (uLightShafts <= 0.0 || !uHasDepth || thickness <= 0.05 || elevation <= 0.05 || waterRay.y <= 0.0) return vec3(0.0);

    float travel = min(thickness / max(-eyeRay.z, 0.25), 18.0);
    vec2 surfaceSlope = waterRay.xz + sun.xz * (waterRay.y / max(elevation, 0.25));
    vec2 drift = vec2(0.13, -0.11) * uClock;
    float scattering = 0.0;
    for (int i = 0; i < 4; i++) {
        float distance = (float(i) + 0.5) * (travel / 4.0);
        vec2 source = vWorld + surfaceSlope * distance;
        float broad = noise_slope(source * 0.38 + drift).x;
        float fine = noise_slope(source * 0.92 - drift * 0.7 + vec2(7.1, 19.3)).x;
        float opening = smoothstep(0.34, 0.8, broad * 0.78 + fine * 0.22);
        scattering += opening * exp(-distance * (0.075 + waterRay.y * 0.10));
    }
    float strength = scattering * 0.25 * (1.0 - exp(-travel * 0.18)) * smoothstep(0.05, 0.38, elevation);
    return vec3(0.57, 0.83, 0.82) * uSunColor * (strength * 0.115 * uLightShafts);
}

void main() {
    if (uOpacity <= 0.0) discard;
    vec3 broad = noise_slope(vWorld * 0.65 + vec2(uClock * 0.37, -uClock * 0.26));
    vec3 fine = noise_slope(vWorld * 1.47 + vec2(-uClock * 0.29, uClock * 0.43) + vec2(19.3, 7.1));
    vec3 detail = noise_slope(vWorld * 3.13 + vec2(uClock * 0.53, uClock * 0.31) + vec2(3.7, 41.9));
    vec2 slope = vSlope + (broad.yz * 0.65 + fine.yz * 0.38 + detail.yz * 0.16) * (0.24 * uRipple);
    mat3 eye = mat3(uModelView);
    vec3 normal = normalize(eye * vec3(-slope.x, -1.0, -slope.y));
    vec3 flatNormal = normalize(eye * vec3(0.0, -1.0, 0.0));
    vec2 distortion = (normal - flatNormal).xy * 0.055;
    vec2 uv = gl_FragCoord.xy / uScreen;

    float thickness = uHasDepth ? max(0.0, viewDepth(uv) + vEye.z) : 8.0;
    vec2 refracted = clamp(uv + distortion * uRefraction * smoothstep(0.0, 1.5, thickness), 0.001, 0.999);
    if (uHasDepth && viewDepth(refracted) < -vEye.z + 0.025) refracted = uv;

    vec2 waveUv = vUv + slope * 0.018;
    vec3 animated = mix(texture(uFrame, waveUv).rgb, texture(uNextFrame, waveUv).rgb, uFrameBlend);
    float crest = clamp(dot(animated, vec3(0.2126, 0.7152, 0.0722)) - 0.5, -0.5, 0.5);
    float swell = broad.x * 0.7 + fine.x * 0.3 - 0.5;
    vec3 tint = vec3(0.32, 0.65, 0.69);
    vec3 dyed = mix(tint, animated * tint, 0.35) * uLight;
    vec3 transmitted = uHasColor ? texture(uScene, refracted).rgb : dyed;
    float waterAmount = 1.0 - exp(-thickness * (0.22 * uDepthFalloff));
    vec3 color = mix(transmitted, dyed, waterAmount * mix(0.55, 1.0, uOpacity));
    // The moving surface is visible on its own, even with no scenery to mirror.
    float rippleLight = crest * 0.16 + swell * (0.075 * uRipple);
    float shore = uHasDepth ? smoothstep(0.03, 0.3, thickness) * exp(-thickness * 1.1) : 0.0;
    vec3 surfaceLight = tint * (rippleLight + shore * (0.13 + fine.x * 0.10));

    vec3 view = normalize(-vEye);
    vec3 ray = reflect(-view, normal);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
    float reflectance = mix(0.18, 1.0, fresnel);
    if (uHasMirror) {
        // The reflected WebGL camera aligns with the main screen at the water plane.
        vec3 reflected = texture(uMirror, clamp(uv + distortion * 0.7, 0.001, 0.999)).rgb;
        color = mix(color, reflected, reflectance * uReflection);
    } else if (uHasDepth && uHasColor && uReflection > 0.0) {
        vec3 origin = vEye + normal * 0.08;
        float previousGap = -1.0;
        for (int i = 1; i <= 32; i++) {
            float travel = float(i) * (35.0 / 32.0);
            vec3 p = origin + ray * travel;
            if (p.z > -0.1) break;
            vec2 q = screenUv(p);
            if (any(lessThan(q, vec2(0.002))) || any(greaterThan(q, vec2(0.998)))) break;
            float gap = -viewDepth(q) - p.z;
            if (previousGap < 0.0 && gap >= 0.0 && gap < 1.5) {
                float low = travel - 35.0 / 32.0;
                float high = travel;
                for (int j = 0; j < 5; j++) {
                    float mid = (low + high) * 0.5;
                    vec3 candidate = origin + ray * mid;
                    if (-viewDepth(screenUv(candidate)) >= candidate.z) high = mid;
                    else low = mid;
                }
                q = screenUv(origin + ray * high);
                vec2 edge = min(q, 1.0 - q);
                float hit = smoothstep(0.0, 0.07, min(edge.x, edge.y));
                color = mix(color, texture(uScene, q).rgb, hit * reflectance * uReflection);
                break;
            }
            previousGap = gap;
        }
    }

    vec3 dx = dFdx(normal);
    vec3 dy = dFdy(normal);
    float roughness = sqrt(0.12 * 0.12 + min(dot(dx, dx) + dot(dy, dy), 0.15));
    float angle = max(dot(reflect(-uSun, normal), view), 0.0);
    float highlight = pow(angle, 2.0 / (roughness * roughness));
    vec3 shafts = underwaterShafts(thickness, eye);
    color += uSunColor * (highlight * 0.32 + pow(angle, 12.0) * 0.07) * uSunGloss + surfaceLight + shafts;
    if (uFogUse) {
        float fog = smoothstep(uFogRange.x, uFogRange.y, gl_FragCoord.z / gl_FragCoord.w);
        color = mix(color, uFogColor, fog);
    }
    float coverage = smoothstep(0.0, 0.18, thickness) * (1.0 - uTransparency);
    if (uHasColor) {
        // The scene is already in color via transmission. Composite it once so
        // the undistorted framebuffer does not wash out the refracted image.
        vec3 original = texture(uScene, uv).rgb;
        fragColor = vec4(mix(original, color, coverage), 1.0);
    } else {
        fragColor = vec4(color, coverage * uOpacity);
    }
}`;

export function createWater(settings) {
    let map, program, mirror, lastView, lastProjection;
    let frameCount = 0;
    let mapStartTick;

    function draw(ctx, water) {
        const { gl, modelView, projection, fog, light, tick } = ctx;
        program ??= ctx.createProgram(VERTEX, FRAGMENT);
        if (!program) return;
        gl.activeTexture(gl.TEXTURE0);
        const depth = SceneCopy.depth(gl);
        const color = SceneCopy.color(gl);
        const viewport = gl.getParameter(gl.VIEWPORT);
        // Keep both clocks local to the map. The stock texture and the
        // procedural surface intentionally have separate speed controls.
        mapStartTick ??= tick;
        const elapsed = Math.max(0, tick - mapStartTick) / 1000;
        const frame = elapsed * 60 * settings.textureSpeed / Math.max(1, water.animSpeed);
        const count = water.textures.length;
        const index = Math.floor(frame) % count;
        const current = water.textures[index];
        const next = water.textures[(index + 1) % count] || current;
        if (!current) return;

        const u = program.uniform;
        const a = program.attribute;
        gl.useProgram(program);
        gl.uniformMatrix4fv(u.uModelView, false, modelView);
        gl.uniformMatrix4fv(u.uProjection, false, projection);
        gl.uniform2f(u.uScreen, viewport[2], viewport[3]);
        gl.uniform1f(u.uClock, elapsed * (0.4 + Math.abs(water.waveSpeed) * 0.15));
        gl.uniform1f(u.uAmplitude, Math.min(0.45, Math.abs(water.waveHeight)) * settings.ripple);
        gl.uniform1f(u.uFrequency, Math.max(0.1, Math.min(4, Math.abs(water.wavePitch) / 50)));
        gl.uniform1f(u.uFrameBlend, frame % 1);
        gl.uniform1f(u.uOpacity, water.opacity);
        gl.uniform1f(u.uReflection, settings.reflection);
        gl.uniform1f(u.uRipple, settings.ripple);
        gl.uniform1f(u.uRefraction, settings.refraction);
        gl.uniform1f(u.uSunGloss, settings.sunGloss);
        gl.uniform1f(u.uLightShafts, settings.lightShafts);
        gl.uniform1f(u.uTransparency, settings.transparency);
        gl.uniform1f(u.uDepthFalloff, settings.depthFalloff);
        gl.uniform1i(u.uHasDepth, Boolean(depth));
        gl.uniform1i(u.uHasColor, Boolean(color));
        gl.uniform1i(u.uHasMirror, Boolean(mirror));
        gl.uniform1i(u.uFogUse, Boolean(fog.use && fog.exist));
        gl.uniform2f(u.uFogRange, fog.near, fog.far);
        gl.uniform3fv(u.uFogColor, fog.color);

        const ambient = light?.ambient || [0.3, 0.3, 0.3];
        const diffuse = light?.diffuse || [1, 1, 1];
        gl.uniform3fv(u.uLight, [0, 1, 2].map(i => Math.min(1, Math.max(0, ambient[i] + diffuse[i]))));
        const [x, y, z] = light?.direction || [0, -1, 0];
        const sun = [0, 1, 2].map(i => modelView[i] * x + modelView[i + 4] * y + modelView[i + 8] * z);
        const length = Math.hypot(...sun) || 1;
        gl.uniform3fv(u.uSun, sun.map(value => value / length));
        gl.uniform3fv(u.uSunColor, diffuse);

        const inputs = [[u.uFrame, current], [u.uNextFrame, next], [u.uDepth, depth], [u.uScene, color], [u.uMirror, mirror]];
        inputs.forEach(([uniform, texture], index) => {
            gl.activeTexture(gl.TEXTURE0 + index);
            gl.bindTexture(gl.TEXTURE_2D, texture || current);
            gl.uniform1i(uniform, index);
        });
        gl.activeTexture(gl.TEXTURE0);
        gl.bindBuffer(gl.ARRAY_BUFFER, water.buffer);
        gl.enableVertexAttribArray(a.aPosition);
        gl.enableVertexAttribArray(a.aTextureCoord);
        gl.vertexAttribPointer(a.aPosition, 3, gl.FLOAT, false, 20, 0);
        gl.vertexAttribPointer(a.aTextureCoord, 2, gl.FLOAT, false, 20, 12);

        const depthTest = gl.isEnabled(gl.DEPTH_TEST);
        const blend = gl.isEnabled(gl.BLEND);
        const depthMask = gl.getParameter(gl.DEPTH_WRITEMASK);
        const blendFunc = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(param => gl.getParameter(param));
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, water.vertCount);
        gl.depthMask(depthMask);
        gl.blendFuncSeparate(...blendFunc);
        if (!depthTest) gl.disable(gl.DEPTH_TEST);
        if (!blend) gl.disable(gl.BLEND);
        gl.disableVertexAttribArray(a.aPosition);
        gl.disableVertexAttribArray(a.aTextureCoord);
    }

    return {
        name: 'Enhanced Water',
        replaces: ['water'],
        hasWater: () => settings.transparency < 1 && Boolean(map?.water()),
        init(_gl, nextMap) { map = nextMap; },
        render(stage, ctx) {
            const water = map?.water();
            if (!water || settings.transparency >= 1) return;
            if (stage === 'water') {
                draw(ctx, water);
            } else if (stage === 'begin' && settings.reflection > 0) {
                const { gl, modelView, projection } = ctx;
                const moved = !lastView || modelView.some((v, i) => v !== lastView[i])
                    || projection.some((v, i) => v !== lastProjection[i]);
                if (!moved && mirror && (++frameCount & 1)) return;
                lastView = Float32Array.from(modelView);
                lastProjection = Float32Array.from(projection);
                const depthMask = gl.getParameter(gl.DEPTH_WRITEMASK);
                try {
                    mirror = Reflection.render(gl, modelView, projection, water.level, ctx.drawScene);
                } finally {
                    ctx.restoreTarget();
                    gl.depthMask(depthMask);
                }
            }
        },
        free(gl) {
            if (program) gl.deleteProgram(program);
            Reflection.free(gl);
            SceneCopy.free(gl);
            map = program = mirror = lastView = lastProjection = null;
            frameCount = 0;
            mapStartTick = undefined;
        },
    };
}
