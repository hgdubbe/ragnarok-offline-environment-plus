import { mesh, triangle, random, textureName, surface, dryWalkable } from './scene.js';

const TAU = Math.PI * 2;

// Texture pattern, spawn chance at full density, scale, shapes, and colors.
const MATERIALS = [
    [/눈바닥|설원|snow/i, 0.08, 0.78, ['rounded', 'flat'], [[0.74, 0.78, 0.81], [0.59, 0.63, 0.67], [0.48, 0.52, 0.57]]],
    [/얼음|glacier|\bice/i, 0.15, 0.94, ['shard', 'flat'], [[0.49, 0.67, 0.81], [0.57, 0.76, 0.86], [0.37, 0.55, 0.72]]],
    [/토르동굴|토르화산|volcanic|basalt|obsidian/i, 0.19, 1.12, ['shard', 'block'], [[0.34, 0.26, 0.22], [0.25, 0.22, 0.22], [0.45, 0.28, 0.20]]],
    [/폐광|^i_?dun\d|\bmine|\bslate/i, 0.20, 1.03, ['flat', 'shard', 'block'], [[0.39, 0.41, 0.43], [0.48, 0.43, 0.35], [0.52, 0.52, 0.48]]],
    [/개미지옥|^antflat|^insphinx|moc_맨땅|moc_화석|사막|desert|sandstone/i, 0.19, 1.06, ['flat', 'block', 'shard'], [[0.61, 0.43, 0.25], [0.71, 0.54, 0.34], [0.55, 0.36, 0.20]]],
    [/모래|해안경계바닥|sand|beach/i, 0.14, 0.78, ['rounded', 'flat'], [[0.66, 0.56, 0.42], [0.75, 0.68, 0.53], [0.57, 0.52, 0.44]]],
    [/동굴|움발라던전|^hot-?\d|cave/i, 0.20, 1.08, ['block', 'shard', 'flat'], [[0.42, 0.35, 0.31], [0.46, 0.40, 0.34], [0.34, 0.32, 0.30]]],
    [/숲|이끼|moss|forest|정글|jungle|^russiafield/i, 0.12, 0.89, ['rounded', 'flat', 'block'], [[0.36, 0.37, 0.27], [0.47, 0.44, 0.31], [0.38, 0.40, 0.34]]],
    [/자갈|바위|암석|돌|언덕|gravel|rock|stone/i, 0.20, 1.11, ['block', 'flat', 'shard', 'rounded'], [[0.49, 0.47, 0.43], [0.38, 0.40, 0.42], [0.56, 0.52, 0.46]]],
    [/잔디|초원|풀바닥|grass|meadow|게펜필드|거북필드/i, 0.09, 0.82, ['rounded', 'flat'], [[0.44, 0.46, 0.33], [0.53, 0.49, 0.36], [0.42, 0.42, 0.38]]],
    [/흙|맨땅|라헬필드|^i_fild\d|dirt|earth|soil/i, 0.17, 1, ['rounded', 'block', 'flat'], [[0.52, 0.42, 0.31], [0.59, 0.49, 0.37], [0.43, 0.38, 0.32]]],
];

const EXCLUDED = /벽|도시|성내|카펫|물바닥|용암|wall|brick|pav(e|ing)|tile|marble|carpet|water|lava/i;
const SHAPES = {
    rounded: { sides: 7, aspect: 0.86, height: 0.52, roughness: 0.13, shoulder: 0.68 },
    flat: { sides: 5, aspect: 0.68, height: 0.28, roughness: 0.20, shoulder: 0.80 },
    block: { sides: 5, aspect: 0.89, height: 0.78, roughness: 0.25, shoulder: 0.62 },
    shard: { sides: 4, aspect: 0.47, height: 1.08, roughness: 0.28, shoulder: 0.42 },
};

function stone(out, map, x, z, radius, shape, tint, rng) {
    const crown = surface(map, x, z);
    if (!dryWalkable(map, x, z, crown)) return;
    const { sides, aspect, height, roughness, shoulder } = shape;
    const rise = radius * height * (0.72 + rng() * 0.55);
    const spin = rng() * TAU, cos = Math.cos(spin), sin = Math.sin(spin);
    const stretch = aspect * (0.85 + rng() * 0.20);
    const leanX = (rng() - 0.5) * radius * 0.5;
    const leanZ = (rng() - 0.5) * radius * 0.5;
    const ring = [], ridge = [];

    for (let i = 0; i < sides; i++) {
        const angle = i * TAU / sides + (rng() - 0.5) * 0.35;
        const edge = radius * (1 + (rng() * 2 - 1) * roughness);
        const along = Math.cos(angle) * edge, across = Math.sin(angle) * edge * stretch;
        const dx = along * cos - across * sin, dz = along * sin + across * cos;
        const base = surface(map, x + dx, z + dz);
        if (!dryWalkable(map, x + dx, z + dz, base)) return;
        if (Math.abs(base - crown) > radius * 1.5) return;
        ring.push([x + dx, base - 0.014, z + dz]);
        ridge.push([x + dx * shoulder + leanX * 0.5, crown - rise * (0.61 + rng() * 0.34), z + dz * shoulder + leanZ * 0.5]);
    }

    const top = [x + leanX, crown - rise, z + leanZ];
    for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const light = 0.63 + 0.18 * Math.cos(spin + (i + 0.5) * TAU / sides - 0.7);
        const face = tint.map(t => t * (light + rng() * 0.08));
        const cap = tint.map(t => t * (0.89 + rng() * 0.16));
        triangle(out, ring[i], ring[j], ridge[i], face);
        triangle(out, ridge[i], ring[j], ridge[j], face.map(t => t * 0.96));
        triangle(out, ridge[i], ridge[j], top, cap);
    }
}

export function scatter(map, amount, centerX, centerZ) {
    if (!amount || !map.cellTexture || !map.cellHeights || !map.altitude?.width()) return [];
    const materials = map.textureNames.map(raw => {
        const name = textureName(raw).split(/[\\/]/).at(-1);
        return !EXCLUDED.test(name) && MATERIALS.find(([pattern]) => pattern.test(name));
    });

    let salt = map.width * 7919 + map.height;
    const name = map.name ?? '';
    for (let i = 0; i < name.length; i++) salt = Math.imul(salt, 31) + name.charCodeAt(i);

    const out = [];
    const radius = 24;
    for (let z = Math.max(0, centerZ - radius); z < Math.min(map.height, centerZ + radius + 1); z++) {
        for (let x = Math.max(0, centerX - radius); x < Math.min(map.width, centerX + radius + 1); x++) {
            const material = materials[map.cellTexture[z * map.width + x]];
            if (!material) continue;
            const [, chance, size, shapes, palette] = material;
            const rng = random(x, z, salt);
            if (rng() >= amount * chance) continue;

            const cx = 0.28 + rng() * 1.44, cz = 0.28 + rng() * 1.44;
            const layout = rng();
            const pieces = layout < 0.26 ? 1 : layout < 0.65 ? 2 + Math.floor(rng() * 2) : 4 + Math.floor(rng() * 3);
            const spread = 0.22 + rng() * 0.44;
            const scale = size * (0.77 + rng() * 0.47);
            const color = Math.floor(rng() * palette.length);
            for (let j = 0; j < pieces; j++) {
                const angle = rng() * TAU;
                const distance = j === 0 ? 0 : spread * Math.sqrt(rng());
                const px = cx + Math.cos(angle) * distance, pz = cz + Math.sin(angle) * distance;
                const radius = scale * (j === 0 ? 0.09 + rng() * 0.14 : 0.032 + rng() * 0.081);
                const shape = SHAPES[shapes[Math.floor(rng() * shapes.length)]];
                const tint = palette[rng() < 0.74 ? color : Math.floor(rng() * palette.length)];
                const shade = 0.84 + rng() * 0.29;
                // Keep the footprint on its own material, even beside a road or a shore.
                const margin = radius * 1.3;
                if (Math.min(px, pz, 2 - px, 2 - pz) <= margin) continue;
                stone(out, map, x * 2 + px, z * 2 + pz, radius, shape, tint.map(t => t * shade), rng);
            }
        }
    }
    return out;
}

const DEFAULT_DENSITY = 65;
const MAX_DENSITY = 400;

function clampDensity(value) {
    return Math.max(0, Math.min(MAX_DENSITY, Math.round(value)));
}

function addDensitySlider(panel, density, preview, save) {
    if (!panel) return;
    panel.innerHTML = `<style>
        .rubble-density { box-sizing: border-box; padding: 12px; }
        .rubble-density div { display: flex; justify-content: space-between; align-items: center; }
        .rubble-density label { font-weight: 600; }
        .rubble-density output { font-variant-numeric: tabular-nums; }
        .rubble-density input { box-sizing: border-box; width: 100%; height: 44px; margin: 0; accent-color: #3a567c; }
    </style>
    <div class="rubble-density">
        <div><label for="rubble-density">Rubble density</label><output for="rubble-density"></output></div>
        <input id="rubble-density" type="range" min="0" max="${MAX_DENSITY}" step="1" value="${density}">
    </div>`;

    const slider = panel.querySelector('input');
    const output = panel.querySelector('output');
    const read = () => {
        const value = slider.valueAsNumber;
        output.value = `${value}%`;
        slider.setAttribute('aria-valuetext', output.value);
        return value;
    };
    read();
    slider.addEventListener('input', () => preview(read()));
    slider.addEventListener('change', () => save(read()));
    return value => { slider.value = value; save(read()); };
}

export default function init(settings, api, panel) {
    const configured = Number(settings?.density ?? DEFAULT_DENSITY);
    const base = Number.isFinite(configured) ? clampDensity(configured) : DEFAULT_DENSITY;
    const saved = api.preferences?.get('density', null);
    // A changed desktop setting takes precedence on the next game launch.
    let density = saved?.base === base && Number.isFinite(saved.value) ? clampDensity(saved.value) : base;
    let pendingDensity = density, previewAt = 0;

    const renderer = mesh();
    let map, sectorX, sectorZ, renderedDensity;

    const resetSlider = addDensitySlider(panel, density, value => {
        pendingDensity = value;
        previewAt = performance.now() + 90;
    }, value => {
        density = pendingDensity = value;
        try { api.preferences?.set('density', { base, value }); } catch { /* live preview still applies */ }
    });

    api.graphics.hook({
        name: 'Ground Rubble',
        init(_gl, current) { map = current; sectorX = sectorZ = renderedDensity = undefined; },
        render(stage, ctx) {
            if (stage !== 'models' || !map?.altitude?.width() || !ctx.player) return;
            if (pendingDensity !== density && performance.now() >= previewAt) density = pendingDensity;
            const x = Math.floor(ctx.player[0] / 16) * 8 + 4, z = Math.floor(ctx.player[1] / 16) * 8 + 4;
            if (x !== sectorX || z !== sectorZ || density !== renderedDensity) {
                renderer.upload(ctx, scatter(map, density / 100, x, z));
                sectorX = x;
                sectorZ = z;
                renderedDensity = density;
            }
            renderer.draw(ctx);
        },
        free(gl) { renderer.free(gl); map = null; },
    });
    return () => resetSlider?.(base);
}
