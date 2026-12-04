/**
 * Adapted from Painted Grass for Details+. Opacity masks supply the
 * grass and fern silhouettes. Placement, filtering and culling are retained.
 * Foreground grass writes depth;
 * this renderer supplies the meadow colors and wind.
 */

import { grassSnowGLSL, settledSnow } from '../../weather/scenery-snow.js';

import {nifSoil} from './nif-soil.js';
import {desertSoil,darkSoil} from './desert-soil.js';
import {styles,resolveGrassStyle} from './archetypes.js';
import {contactFrame,LIMIT} from './contact.js';
const footprints=new Map(), packed=new Float32Array(LIMIT*3);
function textureUrl(name) {
	const path = 'data/texture/' + String(name).replace(/\\/g, '/');
	let encoded = '';
	for (const ch of path) {
		const code = ch.charCodeAt(0) & 0xff;
		encoded += /[A-Za-z0-9._\-\/]/.test(ch) && code < 0x80 ? ch : '%' + code.toString(16).toUpperCase().padStart(2, '0');
	}
	return new URL('/' + encoded, location.href).href;
}

export const GRASS_TEXTURES = ['풀', '잔디', '초원', '들판', '숲', 'grass', '게펜필드-', 'gef_0'];

const VERTEX = `#version 300 es
precision highp float;
in vec3 aBlade;       // x across the clump -0.5..0.5, y up 0..1, z which of the three crossed planes
in vec4 aInstance;    // xyz the root on the ground, w a random number for this clump
in vec4 aUv;          // xy the tile in the ground atlas, zw in the lightmap
uniform mat4 uModelViewMat;
uniform mat4 uProjectionMat;
uniform float uTime;
uniform float uHeight;
uniform float uWidth;
uniform bool uLayeredTuft;
uniform float uWind;
uniform int uFootCount;
uniform vec3 uFeet[${LIMIT}];
uniform float uFadeFar;
// The ground's own texture: the clump reads the spot it grows from (aUv.xy),
// fixed for the clump, so nothing about it changes as the camera moves.
uniform sampler2D uAtlas;
out vec3 vGround;
out vec3 vRoot;
out float vVariant;
out vec2 vTex;
out float vY;
out float vRand;
out float vFade;
out vec4 vUv;
void main() {
	float r = aInstance.w;
	// Three cards per clump, each facing the camera like the game's own
	// sprites, turned a little and set a little apart, so a clump is full
	// from any angle the camera takes.
	float card = aBlade.z - 1.0;
	vVariant = floor(fract(r * 91.7 + card * .37) * 6.0);
	float big = fract(r * 13.7);
	float scale = (0.75 + 0.6 * big + .14 * sin(aInstance.x * .37 + sin(aInstance.z * .29))) * (0.9 + 0.2 * fract(r * 29.3 + card * 0.31));
	float turn = card * 0.16 + (fract(r * 3.7) - 0.5) * 0.16;
	float wave = sin(uTime * 0.85 + aInstance.x * 0.11 + aInstance.z * 0.07);
	float sway = (wave * 0.9 + sin(uTime * 1.7 + r * 6.0 + card) * 0.12) * uWind * aBlade.y * aBlade.y;
	vec2 local = vec2(aBlade.x * uWidth, aBlade.y * uHeight) * scale;
	local = vec2(local.x * cos(turn) - local.y * sin(turn), local.x * sin(turn) + local.y * cos(turn));
	local.x += sway;
	vec3 offset = vec3(cos(r * 40.0 + card * 2.1), 0.0, sin(r * 40.0 + card * 2.1)) * 0.35 * abs(card);
	if (uLayeredTuft) {
        // A shared crown: side fans sit lower and spread away from its axis.
        offset *= .33;
        local.y *= mix(1.30, .71, abs(card));
        float az=r*40.0+(card+1.0)*2.0944;
        offset.xz += vec2(cos(az),sin(az)) * abs(card) * .32 * aBlade.y*aBlade.y;
    }
    vec4 rootEye0 = uModelViewMat * vec4(aInstance.xyz + offset, 1.0);
	vec2 bend=vec2(0.0); float pressure=0.0;
 for(int i=0;i<${LIMIT};++i){if(i>=uFootCount)break;
  vec2 away=aInstance.xz-uFeet[i].xy; float d=length(away);
  float weight=(1.0-smoothstep(0.0,1.25,d))*uFeet[i].z;
  if(weight>pressure){pressure=weight;bend=away/max(d,.08)*weight;}
 }
 float tip=aBlade.y*aBlade.y*uHeight;
 rootEye0+=uModelViewMat*vec4(bend.x*tip*.8,0.0,bend.y*tip*.8,0.0);
 local.y-=pressure*tip*.48;
 vec4 eye = rootEye0 + vec4(local, 0.0, 0.0);
	gl_Position = uProjectionMat * eye;
	float u = fract(r * 7.1 + card * 0.5) > 0.5 ? 0.5 - aBlade.x : aBlade.x + 0.5;
	vTex = vec2(clamp(u, 0.01, 0.99), 1.0 - aBlade.y);
	vY = aBlade.y;
	vRand = fract(r + card * 0.37);
	vUv = aUv;
	vFade = 1.0 - smoothstep(uFadeFar * 0.6, uFadeFar, -eye.z);
	// The colour of the ground it grows from (the green test was done once,
	// when the clumps were placed).
	vGround = textureLod(uAtlas, aUv.xy, 0.0).rgb;
	vRoot = aInstance.xyz;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vTex;
in float vY;
in float vRand;
in float vFade;
in vec4 vUv;
in vec3 vGround;
in vec3 vRoot;
in float vVariant;
out vec4 fragColor;
uniform sampler2D uAtlas;
uniform sampler2D uLightmap;
uniform highp sampler2DArray uBlades;
uniform bool uLightMapUse;
uniform vec3 uLightAmbient;
uniform vec3 uLightDiffuse;
uniform vec3 uLightDirection;
uniform vec3 uLightEnv;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMat;
uniform bool uHasShadowMap;
uniform float uShadowTexel;
uniform float uShadowStrength;
uniform vec3 uTint;
uniform vec3 uDryColor;
uniform bool uLayeredTuft;
uniform float uSettledSnow;
${grassSnowGLSL}
uniform bool uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uFogColor;
float hash(float n) { return fract(sin(n) * 43758.5453); }
// Smooth world-space patches stay fixed when the camera or wind moves.
float meadow(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(dot(cell, vec2(17.13, 91.7)));
    float b = hash(dot(cell + vec2(1, 0), vec2(17.13, 91.7)));
    float c = hash(dot(cell + vec2(0, 1), vec2(17.13, 91.7)));
    float d = hash(dot(cell + vec2(1, 1), vec2(17.13, 91.7)));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float sunVisibility() {
    if (!uHasShadowMap) return 1.0;
    // Sample above the root so the ground's own depth does not shadow grass.
    vec4 q = uShadowMat * vec4(vRoot + vec3(0.0, -0.08, 0.0), 1.0);
    vec3 p = q.xyz / q.w * 0.5 + 0.5;
    if (any(lessThan(p, vec3(0))) || any(greaterThan(p, vec3(1)))) return 1.0;
    float visible = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        float z = texture(uShadowMap, p.xy + vec2(x, y) * uShadowTexel).r;
        visible += p.z - 0.0015 <= z ? 1.0 : 0.0;
    }
    return mix(1.0, visible / 9.0, uShadowStrength);
}
void main() {
	float coverage = texture(uBlades, vec3(vTex, vVariant)).r;
	if (coverage < 0.45) discard;
	// Fades are dithered in the blade's own space: on screen pixels they
	// would crawl as the camera moves.
	if (vY < 0.18 && vY / 0.18 < hash(floor(vTex.x * 64.0) * 1.7 + floor(vTex.y * 64.0) * 0.63 + vRand * 31.0)) discard;
	if (vFade < fract(vRand * 7.31)) discard;
	// The colour of the ground it grows from, lit as the ground is, a
	// little richer: the clump belongs to the painting under it.
	vec3 rich = clamp(mix(vec3(dot(vGround, vec3(0.299, 0.587, 0.114))), vGround, 1.35), 0.0, 1.0);
	float meadowTone = meadow(vRoot.xz * 0.07);
	vec3 own = mix(vec3(0.30, 0.46, 0.15), vec3(0.48, 0.60, 0.22), meadowTone);
	vec3 base = mix(rich, own, 0.42) * uTint;
    if (uDryColor.r > 0.0) {
        // Dead blades follow ground value, not the hue of living grass.
        float groundValue = dot(vGround, vec3(.299,.587,.114));
        base = uDryColor * (.72 + .42 * groundValue + .18 * meadowTone);
    }
	// Keep local contrast small; the broad patch establishes the color group.
	float tone = 0.96 + 0.08 * fract(vRand * 17.1);
	vec3 color = base * tone * mix(0.70, 1.17, smoothstep(0.0, 1.0, vY));
	if (uLayeredTuft) {
        color *= mix(.64,1.05,smoothstep(.04,.64,vY));
        color = mix(color, vec3(.83,.71,.46), .32*smoothstep(.55,.95,vY));
    }
    color = snowOnGrass(color, vY, vRand, uSettledSnow);
	if (uLightMapUse) {
		vec4 baked = texture(uLightmap, vUv.zw);
		// RO lightmap RGB adds colored light; alpha stores brightness.
		float sun = smoothstep(-0.15, 0.8, dot(vec3(0, -1, 0), normalize(uLightDirection)));
		vec3 direct = uLightDiffuse * sun;
		float visible = sunVisibility();
		vec3 lighting = clamp(uLightAmbient + direct, 0.0, 1.0);
		lighting *= mix(vec3(0.72, 0.80, 0.94), vec3(1.0), visible);
		color *= lighting;
		color = color * baked.a + baked.rgb;
	}
	color *= clamp(uLightEnv, 0.0, 1.0);
	fragColor = vec4(color, 1.0);
	if (uFogUse) {
		float depth = gl_FragCoord.z / gl_FragCoord.w;
		fragColor.rgb = mix(fragColor.rgb, uFogColor, smoothstep(uFogNear, uFogFar, depth));
	}
}`;
// Three cards, two triangles each: x across, y up, which card.
const BLADES = new Float32Array([
	-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 0, 0, .5, 1, 0, -.5, 1, 0,
	-.5, 0, 1, .5, 0, 1, .5, 1, 1, -.5, 0, 1, .5, 1, 1, -.5, 1, 1,
	-.5, 0, 2, .5, 0, 2, .5, 1, 2, -.5, 0, 2, .5, 1, 2, -.5, 1, 2
]);

let _program = null;
let _bladeBuffer = null;
let _bladeTexture = null;
let _maskRequest = null;
const maskImages = new Map();
let _instanceBuffer = null;
let _uvBuffer = null;
let _count = 0;
let _data = null;
let _builtFor = null;
let _alt = null;
let _settings = null;
let _createProgram = null;
let _timeOrigin = null;

/** Texture names come from the map as CP949 bytes in a binary string. */
function decodeName(name) {
	try {
		return new TextDecoder("euc-kr").decode(Uint8Array.from(name, (c) => c.charCodeAt(0) & 255)).toLowerCase();
	} catch {
		return String(name).toLowerCase();
	}
}
/** A repeatable random number for cell i, clump k. */
function random(i, k) {
	const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
	return x - Math.floor(x);
}
function loadGrassMasks(style) {
	if (maskImages.has(style)) return maskImages.get(style);
	const folder = styles[style].mask;
	const urls = [0, 1, 2, 3, 4, 5].map(i => new URL(`./masks/${folder}/GrassMask${i}.png`, import.meta.url).href);
	const request = Promise.all(urls.map(url => new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Could not load grass mask: ${url}`));
		image.src = url;
	}))).then(images => {
		if (images.some(image => image.width !== 512 || image.height !== 512)) {
			throw new Error('Grass masks must both be 512x512');
		}
		return images;
	});
	maskImages.set(style, request);
	return request;
}

/** Keep the previous texture until the selected pair is ready. */
function updateBladeTexture(gl, style) {
	if (_maskRequest?.style === style) return;
	const request = _maskRequest = { style };
	loadGrassMasks(style).then(images => {
		// Switching style or leaving the map can obsolete a pending load.
		if (_maskRequest !== request) return;
		const texture = gl.createTexture();
		const binding = gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY);
		const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
		const premultiply = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
		const previous = _bladeTexture;
		try {
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, 512, 512, images.length);
			images.forEach((image, layer) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 512, 512, 1, gl.RGBA, gl.UNSIGNED_BYTE, image));
			gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			_bladeTexture = texture;
		} catch (error) {
			gl.deleteTexture(texture);
			throw error;
		} finally {
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, binding);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
		}
		if (previous) gl.deleteTexture(previous);
	}).catch(error => {
		if (_maskRequest === request) console.error('[Grass] Grass masks unavailable', error);
	});
}
/**
 * Where the clumps go, for these settings: grass tiles, on open ground.
 */
/**
 * Each grassy ground texture, small (64x64: the downsampling averages it),
 * as pixels -- to ask, once per map, whether the ground under a clump is
 * green. Null until they have loaded.
 */
let _swatches = null;
let _swatchesFor = null;
function loadSwatches(urls, grassy) {
	_swatchesFor = urls;
	_swatches = null;
	const size = 64;
	Promise.all(urls.map((url, index) => {
		if (!grassy[index] || !url) return null;
		return new Promise(resolve => {
			const image = new Image();
			image.onload = () => {
				const canvas = document.createElement('canvas');
				canvas.width = canvas.height = size;
				const g = canvas.getContext('2d', { willReadFrequently: true });
				g.drawImage(image, 0, 0, size, size);
				resolve(g.getImageData(0, 0, size, size).data);
			};
			image.onerror = () => resolve(null);
			image.src = url;
		});
	})).then(list => {
		if (_swatchesFor === urls) _swatches = list;
		const loaded = list.filter(Boolean).length;
		if (!loaded && grassy.some(Boolean)) console.warn('[Details+] grass: could not read the ground textures; growing on every grassy tile');
	});
}

/** 0..1: how green the ground texture is at its own (u, v). */
function greenness(texture, u, v) {
	const px = _swatches && _swatches[texture];
	if (!px) return 1;
	const x = Math.min(63, Math.max(0, Math.floor(u * 64))), y = Math.min(63, Math.max(0, Math.floor(v * 64)));
	const o = (y * 64 + x) * 4;
	// Measured on the client's textures: lawn is clearly greener than red
	// (green/red 1.3-1.5); field grass only a little (about 1.05) but well
	// greener than blue (2.4); dirt (0.87) and mossy rock and roots (green/red
	// about 1.0, green/blue 1.5, greyish) are neither.
	const r = Math.max(px[o], 1), g = px[o + 1], b = Math.max(px[o + 2], 1);
	const step = (x, lo, hi) => Math.min(Math.max((x - lo) / (hi - lo), 0), 1);
	return Math.max(step(g / r, 1.15, 1.25), step(g / r, 0.97, 1.01) * step(g / b, 1.8, 1.95));
}

const CHUNK = 16;   // ground cells per side of a culling chunk
let _chunks = [];   // { first, count, min: [x, y, z], max: [x, y, z] }

/**
 * Where the clumps go, for these settings: grass tiles, on open ground that
 * is green, sorted into chunks so only the ones in view are drawn.
 */
function build(gl, settings, style) {
	_count = 0;
	_chunks = [];
	if (!_data || !settings) return;
	// The walk data comes with the map, the textures load after it: until
	// both are here, try again next frame.
	if (!_alt.width()) return;
	const patterns = (Array.isArray(settings.textures) ? settings.textures : []).map((p) => String(p).toLowerCase()).filter(Boolean);
	if (!patterns.length) { _builtFor = settings; return; }
	const soil = _data.textureNames.map(n => desertSoil(_data.name,decodeName(n)));
	const litter = _data.textureNames.map(n => nifSoil(_data.name,decodeName(n)));
	const grassy = _data.textureNames.map((name,index) => {
        if (soil[index] || litter[index]) return true;
		const decoded = decodeName(name);
		return patterns.some((pattern) => decoded.includes(pattern));
	});
	const urls = _data.textureNames.map(textureUrl);
	if (urls.length && (!_swatchesFor || _swatchesFor.join() !== urls.join())) loadSwatches(urls, grassy);
	if (urls.length && !_swatches) return;
	_builtFor = settings;

	const density = settings.density ?? .5;
	const perCell = Math.max(1, Math.round(density * 40 * (styles[style].density ?? 1)));
	const { width, height, cellTexture, cellHeights, cellUv, cellAtlas, cellLight } = _data;
	// The atlas layout (Loaders/Ground.js): to turn atlas coordinates back
	// into the texture's own.
	const cols = Math.round(Math.sqrt(_data.textureNames.length));
	const rows = Math.ceil(Math.sqrt(_data.textureNames.length));
	const factorU = (cols * 258) / 2 ** Math.ceil(Math.log2(cols * 258));
	const factorV = (rows * 258) / 2 ** Math.ceil(Math.log2(rows * 258));
	const local = (a, n, factor) => { const t = (a * n) / factor; return ((t - Math.floor(t)) - 1 / 258) / (1 - 2 / 258); };
	const lerp = (p, q, t) => p + (q - p) * t;

	const chunks = new Map();   // chunk key -> { instances: [], uvs: [], min, max }
	for (let y = 0; y < height; ++y) for (let x = 0; x < width; ++x) {
		const i = x + y * width;
		const texture = cellTexture[i];
		if (texture < 0 || !grassy[texture]) continue;
		const dry=soil[texture] || litter[texture];
        if (dry && (Math.sin(x*.48+Math.sin(y*.35)*2)+Math.cos(y*.55+x*.18)<.35 || !cellAtlas)) continue;
		const h = cellHeights.subarray(i * 4, i * 4 + 4);
		const key = Math.floor(x / CHUNK) + ',' + Math.floor(y / CHUNK);
		for (let k = 0; k < (dry ? Math.max(1,Math.round(perCell*.24)) : perCell); ++k) {
			const fx = random(i, k * 2);
			const fy = random(i, k * 2 + 1);
			const gx = (x + fx) * 2, gz = (y + fy) * 2;
			const type = _alt.cellType(Math.floor(gx), Math.floor(gz));
			// Not in water. Cells you can't walk on are fine (raised lawns,
			// gardens): the green and height checks keep grass off the rest.
			if (type & _alt.TYPE.WATER) continue;
			const ground = h[0] * (1 - fx) * (1 - fy) + h[1] * fx * (1 - fy) + h[2] * (1 - fx) * fy + h[3] * fx * fy;
			if (Math.abs(-_alt.cellHeight(gx - .5, gz - .5) - ground) > .6) continue;
			let uv;
			if (cellAtlas) {
				// The exact spot in the ground's texture and lightmap, as the
				// ground itself interpolates them: fixed for this clump.
				const a = cellAtlas.subarray(i * 8, i * 8 + 8), l = cellLight.subarray(i * 4, i * 4 + 4);
				uv = [lerp(lerp(a[0], a[2], fx), lerp(a[4], a[6], fx), fy), lerp(lerp(a[1], a[3], fx), lerp(a[5], a[7], fx), fy),
					lerp(l[0], l[2], fx), lerp(l[1], l[3], fy)];
				// Only where the ground is green: not on the dirt or stone a
				// grassy tile also shows. Decided here, once.
				const u=local(uv[0], cols, factorU), v=local(uv[1], rows, factorV);
                if (dry) {
                    const pixel=t=>Math.max(0,Math.min(63,Math.floor(t*64)));
                    if (soil[texture] && !darkSoil(_swatches?.[texture],4*(pixel(v)*64+pixel(u)))) continue;
                } else if (greenness(texture,u,v)<.5) continue;
			} else {
				uv = [cellUv[i * 4], cellUv[i * 4 + 1], cellUv[i * 4 + 2], cellUv[i * 4 + 3]];
			}
			let chunk = chunks.get(key);
			if (!chunk) chunks.set(key, chunk = { instances: [], uvs: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
			chunk.instances.push(gx, ground, gz, random(i, k + 97));
			chunk.uvs.push(...uv);
			const p = [gx, ground, gz];
			for (let a = 0; a < 3; a++) { chunk.min[a] = Math.min(chunk.min[a], p[a]); chunk.max[a] = Math.max(chunk.max[a], p[a]); }
		}
	}
	const instances = [], uvs = [];
	for (const chunk of chunks.values()) {
		// Grass rises up to a few units (up is -y), and its cards reach out
		// past their roots: grow the box so edge clumps never drop out early.
		chunk.min[1] -= 6;
		chunk.min[0] -= 3; chunk.min[2] -= 3; chunk.max[0] += 3; chunk.max[2] += 3; chunk.max[1] += 1;
		_chunks.push({ first: instances.length / 4, count: chunk.instances.length / 4, min: chunk.min, max: chunk.max });
		for (const v of chunk.instances) instances.push(v);
		for (const v of chunk.uvs) uvs.push(v);
	}
	_count = instances.length / 4;
	if (!_count) return;
	if (!_program) _program = _createProgram(VERTEX, FRAGMENT);
	if (!_bladeBuffer) {
		_bladeBuffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, _bladeBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, BLADES, gl.STATIC_DRAW);
	}
	_instanceBuffer = _instanceBuffer || gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, _instanceBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(instances), gl.STATIC_DRAW);
	_uvBuffer = _uvBuffer || gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, _uvBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
}

/** Whether any of a box is inside the view (clip-space test of its corners). */
function inView(m, min, max) {
	let left = 0, right = 0, bottom = 0, top = 0, near = 0, far = 0;
	for (let c = 0; c < 8; c++) {
		const x = c & 1 ? max[0] : min[0], y = c & 2 ? max[1] : min[1], z = c & 4 ? max[2] : min[2];
		const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
		const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
		const cz = m[2] * x + m[6] * y + m[10] * z + m[14];
		const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
		if (cx < -cw) left++; if (cx > cw) right++;
		if (cy < -cw) bottom++; if (cy > cw) top++;
		if (cz < -cw) near++; if (cz > cw) far++;
	}
	return left < 8 && right < 8 && bottom < 8 && top < 8 && near < 8 && far < 8;
}

function multiply(a, b) {
	const out = new Float32Array(16);
	for (let col = 0; col < 4; col++)
		for (let row = 0; row < 4; row++) {
			let sum = 0;
			for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
			out[col * 4 + row] = sum;
		}
	return out;
}
function render(ctx, style) {
	const { gl, modelView, projection, fog, light, tick } = ctx;
	const lightmapOn = ctx.lightmap;
	const settings = _settings;
	if (!settings || !_data || typeof WebGL2RenderingContext === "undefined" || !(gl instanceof WebGL2RenderingContext)) return;
	_createProgram = ctx.createProgram;
	if (settings !== _builtFor) {
		try {
			build(gl, settings, style);
		} catch (error) {
			// Never take the rest of the frame down: no grass on this map.
			console.error('[Grass] could not build, grass is off for this map', error);
			_builtFor = settings;
			_count = 0;
		}
	}
	if (!_count || !_program) return;
	updateBladeTexture(gl, style);
	if (!_bladeTexture) return;
	const textures = _data.groundTextures();
	const uniform = _program.uniform;
	const attribute = _program.attribute;
	gl.useProgram(_program);
	gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
	gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);
	if (_timeOrigin === null) _timeOrigin = tick;
	gl.uniform1f(uniform.uTime, (tick - _timeOrigin) / 1e3);
	const points=contactFrame(footprints,ctx,tick,settings.positions?.());
 points.forEach((point,i)=>packed.set(point,i*3));
 gl.uniform1i(uniform.uFootCount,points.length);
 gl.uniform3fv(uniform['uFeet[0]'] ?? uniform.uFeet,packed);
 gl.uniform1f(uniform.uHeight, settings.height ?? styles[style].height);
	gl.uniform1f(uniform.uWidth, settings.width ?? styles[style].width);
	gl.uniform1f(uniform.uWind, settings.wind ?? .25);
	gl.uniform1f(uniform.uFadeFar, settings.distance ?? 220);
	const tint = Array.isArray(settings.tint) && settings.tint.length === 3 ? settings.tint : styles[style].tint;
	gl.uniform1f(uniform.uSettledSnow, settledSnow);
	gl.uniform3fv(uniform.uTint, tint);
    gl.uniform1i(uniform.uLayeredTuft,styles[style].layeredTuft ? 1 : 0);
    gl.uniform3fv(uniform.uDryColor, styles[style].dryColor ?? [0,0,0]);
	gl.uniform3fv(uniform.uLightAmbient, light.ambient);
	gl.uniform3fv(uniform.uLightDiffuse, light.diffuse);
	gl.uniform3fv(uniform.uLightDirection, light.direction || [0, -1, 0]);
	gl.uniform3fv(uniform.uLightEnv, light.env || [1, 1, 1]);
	gl.uniform1i(uniform.uLightMapUse, lightmapOn ? 1 : 0);
	gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
	gl.uniform1f(uniform.uFogNear, fog.near);
	gl.uniform1f(uniform.uFogFar, fog.far);
	gl.uniform3fv(uniform.uFogColor, fog.color);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, textures.atlas);
	gl.uniform1i(uniform.uAtlas, 0);
	gl.activeTexture(gl.TEXTURE1);
	gl.bindTexture(gl.TEXTURE_2D, textures.lightmap);
	gl.uniform1i(uniform.uLightmap, 1);
	gl.activeTexture(gl.TEXTURE2);
	gl.bindTexture(gl.TEXTURE_2D_ARRAY, _bladeTexture);
	gl.uniform1i(uniform.uBlades, 2);
	// This standalone hook can render with the map's baked lighting alone.
	gl.activeTexture(gl.TEXTURE3);
	gl.bindTexture(gl.TEXTURE_2D, textures.lightmap);
	gl.uniform1i(uniform.uShadowMap, 3);
	gl.uniform1i(uniform.uHasShadowMap, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindBuffer(gl.ARRAY_BUFFER, _bladeBuffer);
	gl.enableVertexAttribArray(attribute.aBlade);
	gl.vertexAttribPointer(attribute.aBlade, 3, gl.FLOAT, false, 0, 0);
	gl.vertexAttribDivisor(attribute.aBlade, 0);
	gl.enableVertexAttribArray(attribute.aInstance);
	gl.vertexAttribDivisor(attribute.aInstance, 1);
	gl.enableVertexAttribArray(attribute.aUv);
	gl.vertexAttribDivisor(attribute.aUv, 1);
	// Short grass writes depth so foreground blades hide feet rather than
	// every sprite painting over the field. Restore the caller's GL state.
	const previousDepthMask = gl.getParameter(gl.DEPTH_WRITEMASK);
	const cull = gl.isEnabled(gl.CULL_FACE);
	gl.disable(gl.CULL_FACE);
	gl.depthMask(true);
	// Only the chunks in view. WebGL 2 has no base instance, so each chunk
	// points the per-clump attributes at its own part of the buffers.
	const viewProjection = multiply(projection, modelView);
	for (const chunk of _chunks) {
		if (!inView(viewProjection, chunk.min, chunk.max)) continue;
		gl.bindBuffer(gl.ARRAY_BUFFER, _instanceBuffer);
		gl.vertexAttribPointer(attribute.aInstance, 4, gl.FLOAT, false, 0, chunk.first * 16);
		gl.bindBuffer(gl.ARRAY_BUFFER, _uvBuffer);
		gl.vertexAttribPointer(attribute.aUv, 4, gl.FLOAT, false, 0, chunk.first * 16);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, chunk.count);
	}
	gl.depthMask(previousDepthMask);
	if (cull) {
		gl.enable(gl.CULL_FACE);
	}
	gl.vertexAttribDivisor(attribute.aInstance, 0);
	gl.vertexAttribDivisor(attribute.aUv, 0);
	gl.disableVertexAttribArray(attribute.aBlade);
	gl.disableVertexAttribArray(attribute.aInstance);
	gl.disableVertexAttribArray(attribute.aUv);
}
function free(gl) {
	for (const buffer of [_instanceBuffer, _uvBuffer, _bladeBuffer]) {
		if (buffer) gl.deleteBuffer(buffer);
	}
	if (_bladeTexture) gl.deleteTexture(_bladeTexture);
	if (_program) gl.deleteProgram(_program);
	_instanceBuffer = _uvBuffer = _bladeBuffer = _bladeTexture = _program = null;
	_maskRequest = null;
	_timeOrigin = null;
	_data = _alt = null;
	_swatches = _swatchesFor = null;
	_chunks = [];
	_builtFor = null;
	_count = 0;
}

/**
 * The grass as a map hook. settings: { textures, density, height, width,
 * wind, distance, tint } (textures: substrings of the ground texture names
 * that are grass).
 */
export function grassHook(settings) {
	_settings = settings;
	let density = settings.density, style = settings.style, rebuildAt = 0;
	return {
		name: 'Grass',
		setDensity(value) {
			density = value;
			rebuildAt = performance.now() + 90;
		},
		setStyle(value) {
            settings.style=value;
            const next=resolveGrassStyle(value,_data?.name,_data?.textureNames);
            if(styles[next]?.density !== styles[style]?.density) _builtFor=null;
            style=next;
        },
		init(gl, map) {
			_data = map && map.cellTexture ? map : null;
			_alt = map ? map.altitude : null;
            footprints.clear();
            style=resolveGrassStyle(settings.style,map?.name,map?.textureNames?.map(decodeName));
			_builtFor = null;
			_count = 0;
		},
		render(stage, ctx) {
			if (stage !== 'models') return;
			if (density !== _settings.density && performance.now() >= rebuildAt) {
				_settings = { ..._settings, density };
			}
			render(ctx, style);
		},
		free,
	};
}
