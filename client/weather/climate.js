const minute = 60_000;
export const clamp01 = value => Math.max(0, Math.min(1, value));
export const lerp = (a, b, t) => a + (b - a) * t;

function smooth(low, high, value) {
    const t = clamp01((value - low) / (high - low));
    return t * t * (3 - 2 * t);
}

function random(n) {
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

function wave(time, period, seed) {
    const phase = time / (period * minute);
    const step = Math.floor(phase);
    const t = phase - step;
    return lerp(random(step + seed), random(step + seed + 1), t * t * (3 - 2 * t));
}

const climates = {
    meadow:  { wet: -.08, rainLine: .60, mist: .015, chill: -.2,  bright: .12 },
    forest:  { wet:  .00, rainLine: .53, mist: .07,  chill: -.2,  bright: .06 },
    coast:   { wet:  .05, rainLine: .55, mist: .08,  chill: -.4,  bright: .11 },
    tropical:{ wet:  .09, rainLine: .53, mist: .06,  chill: -1,   bright: .07 },
    arid:    { wet: -.13, rainLine: .67, mist: .015, chill: -1,   bright: .09 },
    alpine:  { wet:  .01, rainLine: .56, mist: .08,  chill: .45,  bright: .06 },
    snow:    { wet:  .06, rainLine: .47, mist: .11,  chill: 1.5,  bright: .06 },
    haunted: { wet:  .21, rainLine: .56, mist: .42,  chill: -.15, bright: -.16 },
};

// A region can contain disconnected outdoor map canvases. Match towns and
// surrounding fields by their actual client map IDs.
const definitions = [
    ['payon', 'Payon Forest', 'forest', 7, /^(?:payon(?:$|_renewal|_s$)|pay_(?:fild|arche)|turbo_payon$)/],
    ['prontera', 'Prontera Plains', 'meadow', 0, /^(?:prontera|prt_(?:fild|monk|q$)|gef_fild00|guild_vs[12]$)/],
    ['geffen', 'Geffen Highlands', 'forest', 16, /^(?:geffen|gef_fild|mjolnir|gef_tower$)/],
    ['izlude', 'Izlude Coast', 'coast', 9, /^(?:izlude|iz_(?:fild|lu2d)|alb2trea|alberta|alb_fild|tur_dun01$)/],
    ['morocc', 'Sograt Desert', 'arid', 32, /^(?:morocc|moc_(?:fild|ruins)|morroc(?:_ruin)?$|cmd_fild0[6789])/],
    ['comodo', 'Comodo Coast', 'tropical', 41, /^(?:comodo|cmd_fild|kokomo|beach)/],
    ['lutie', 'Lutie Snowfields', 'snow', 56, /^(?:xmas(?:$|_fild|_x$)|lutie|snow)/],
    ['aldebaran', 'Aldebaran Lowlands', 'meadow', 35, /^(?:aldebaran|alde_fld|alde_fild)/],
    ['juno', 'Juno Plateau', 'alpine', 62, /^(?:yuno|juno|einbroch|einbech|ein_fild)/],
    ['hugel', 'Hugel and Odin Coast', 'meadow', 69, /^(?:hugel|hu_fild|odin_tem)/],
    ['lighthalzen', 'Lighthalzen Basin', 'forest', 74, /^(?:lighthalzen|lhz_fild)/],
    ['rachel', 'Rachel Highlands', 'alpine', 99, /^(?:rachel|ra_fild|ice_fild)/],
    ['veins', 'Veins Canyon', 'arid', 114, /^(?:veins|ve_fild|thor_camp|thor_fild)/],
    ['niflheim', 'Niflheim', 'haunted', 43, /^(?:niflheim|nif_fild|nif_hel)/],
    ['glast', 'Glast Heim', 'haunted', 23, /^(?:glast_0[12]$|glastheim|gl_fild)/],
    ['nameless', 'Nameless Island', 'haunted', 128, /^(?:nameless|abbey_fild)/],
    ['amatsu', 'Amatsu', 'meadow', 51, /^(?:amatsu|ama_fild)/],
    ['gonryun', 'Gonryun', 'alpine', 83, /^(?:gonryun|gon_fild|gonryun_fild)/],
    ['louyang', 'Louyang', 'forest', 118, /^(?:louyang|lou_fild)/],
    ['ayothaya', 'Ayothaya', 'tropical', 139, /^(?:ayothaya|ayo_fild)/],
    ['umbala', 'Umbala Jungle', 'tropical', 134, /^(?:umbala|um_fild|yggdrasil01$)/],
    ['dewata', 'Dewata', 'tropical', 149, /^(?:dewata|dew_fild)/],
    ['brazilis', 'Brasilis', 'tropical', 166, /^(?:brazilis|brasilis|bra_fild)/],
    ['malangdo', 'Malangdo', 'coast', 177, /^(?:malangdo|mal_fild)/],
    ['moscovia', 'Moscovia', 'forest', 182, /^(?:moscovia|mosk_fild)/],
    ['lasagna', 'Lasagna', 'coast', 189, /^(?:lasagna|lasa_fild)/],
    ['malaya', 'Port Malaya', 'tropical', 196, /^(?:malaya|ma_fild)/],
    ['rockridge', 'Rockridge Badlands', 'arid', 152, /^(?:harboro|rockridge|rockrdg|dali02$)/],
    ['midgard_camp', 'Ash Vacuum', 'forest', 171, /^(?:mid_camp|man_fild|spl_fild|splendide|manuk|dic_fild|dicastes|ecl_fild|eclage|mora)/],
    ['illusion', 'Illusion Fields', 'haunted', 184, /^(?:x_prt$|x_lhz$|x_ra$|il_fild|que_san)/],
];

const regions = definitions.map(([id, label, climate, delay, matches], index) => ({
    id, label, climate, delay, matches, seed: 21713 * (index + 1),
}));
const midgard = { id: 'midgard', label: 'Midgard', climate: 'meadow', delay: 88, seed: 702465 };
const sheltered = /(?:@|(?:^|_)(?:in|inn|int|dun|dungeon|cave|prison|sewer|lab|temin|cas|guild|mine|hall|hotel|school)\d*(?:$|_)|^(?:gl_(?!fild)|gef_dun|moc_pryd|xmas_in|xmas_dun|ayo_dun|ama_dun|abbey\d|thor_v|rockmi|treasure|prt_sewb|prt_pri|iz_dun|lhz_dun|anthell|job_|quiz_|pvp_|guild_|br_|que_|tur_dun|ice_dun|lasa_sea|tha_t|jupe_core|ra_san|gefenia|verus0[12]))/;

export function mapId(name) {
    return String(name ?? '').trim().toLowerCase().replace(/\.(?:rsw|gat|gnd)$/, '');
}

export function regionFor(name) {
    const id = mapId(name);
    if (!id || (id !== 'tur_dun01' && sheltered.test(id))) return null;
    return regions.find(region => region.matches.test(id)) ?? midgard;
}

export const WEATHER = {
    clear:       { label: 'Clear skies',      cover: .02, rain: 0,   snow: 0,   mist: 0,   storm: 0, wind: .16, sun: 1 },
    fair:        { label: 'Sunny, a few clouds', cover: .25, rain: 0, snow: 0,   mist: .02, storm: 0, wind: .24, sun: .82 },
    partly:      { label: 'Partly cloudy',    cover: .48, rain: 0,   snow: 0,   mist: .04, storm: 0, wind: .35, sun: .66 },
    mostly:      { label: 'Mostly cloudy',    cover: .72, rain: 0,   snow: 0,   mist: .08, storm: 0, wind: .43, sun: .38 },
    overcast:    { label: 'Overcast',         cover: .90, rain: 0,   snow: 0,   mist: .12, storm: 0, wind: .50, sun: .12 },
    fog:         { label: 'Fog',              cover: .83, rain: 0,   snow: 0,   mist: .74, storm: 0, wind: .20, sun: .10 },
    drizzle:     { label: 'Drizzle',          cover: .83, rain: .23, snow: 0,   mist: .18, storm: 0, wind: .38, sun: .15 },
    rain:        { label: 'Rain',             cover: .91, rain: .57, snow: 0,   mist: .24, storm: 0, wind: .56, sun: .07 },
    heavy_rain:  { label: 'Heavy rain',       cover: .98, rain: .86, snow: 0,   mist: .35, storm: 0, wind: .73, sun: .02 },
    thunderstorm:{ label: 'Thunderstorm',    cover: 1,   rain: .95, snow: 0,   mist: .40, storm: 1, wind: .89, sun: 0 },
    flurries:    { label: 'Snow flurries',    cover: .68, rain: 0,   snow: .23, mist: .12, storm: 0, wind: .29, sun: .35 },
    snow:        { label: 'Snow',             cover: .87, rain: 0,   snow: .59, mist: .24, storm: 0, wind: .48, sun: .13 },
    duststorm:   { label: 'Dust storm',       cover: .33, rain: 0,   snow: 0,   mist: .12, storm: 0, wind: .96, sun: .44, dust: 1 },
    snowstorm:   { label: 'Snowstorm',        cover: .99, rain: 0,   snow: .97, mist: .54, storm: 0, wind: .94, sun: .02 },
};

function describe({ cover, rain, snow, mist, storm, dust }) {
    if (dust > .50) return 'duststorm';
    if (storm > .22 && rain > .60) return 'thunderstorm';
    if (snow > .69) return 'snowstorm';
    if (snow > .36) return 'snow';
    if (snow > .09) return 'flurries';
    if (rain > .70) return 'heavy_rain';
    if (rain > .34) return 'rain';
    if (rain > .08) return 'drizzle';
    if (mist > .53) return 'fog';
    if (cover > .84) return 'overcast';
    if (cover > .63) return 'mostly';
    if (cover > .40) return 'partly';
    return cover > .16 ? 'fair' : 'clear';
}

export function forecast(region, time) {
    const climate = climates[region.climate];
    const { delay, seed } = region;
    // The broad front reaches regions at different times. Smaller regional
    // systems vary smoothly and keep a front coherent for several maps.
    const front = wave(time - delay * minute, 126, 30681);
    const local = wave(time, 53, seed);
    const gust = wave(time, 18, seed + 7927);
    const moisture = clamp01(front * .64 + local * .36 + climate.wet);
    const precipitation = smooth(climate.rainLine - .06, climate.rainLine + .32, moisture);
    const daysFromWinter = (time - Date.UTC(2026, 0, 15)) / (1440 * minute);
    const winter = (Math.cos(daysFromWinter * Math.PI * 2 / 365.2425) + 1) / 2;
    const freeze = smooth(.56, .91, climate.chill + winter * .40 + (local - .5) * .28);
    const rain = precipitation * (1 - freeze);
    const snow = precipitation * freeze;
    const storm = smooth(.56, .96, rain) * smooth(.37, .68, gust);
    const mist = clamp01(climate.mist + moisture * .11 + precipitation * .28 +
        (1 - precipitation) * .35 * smooth(.71, .93, gust) * smooth(.34, .72, moisture));
    const cover = clamp01(.05 + moisture * 1.07 - climate.bright + precipitation * .25);
    const dust = region.climate === 'arid'
        ? smooth(.68, .93, gust) * (1 - smooth(.36, .55, moisture)) * smooth(.36, .70, front + local * .30)
        : 0;
    const wind = clamp01(.13 + gust * .30 + precipitation * .45 + storm * .15 + dust * .44);
    const sun = clamp01((1 - cover) * 1.13 + climate.bright);
    const result = { cover, rain, snow, mist, storm, wind, sun, dust };
    return { ...result, id: describe(result) };
}

export function strikeAt(region, time, state, previewSince) {
    if (state.storm <= .22 || state.rain < .60) return null;
    if (Number.isFinite(previewSince)) {
        const start = previewSince + 2800;
        if (time < start) return null;
        const index = Math.floor((time - start) / 10_000);
        const at = start + index * 10_000;
        if (time - at >= 4800) return null;
        const seed = Math.floor(previewSince / 1000) + region.seed + index;
        // Preview alternates near and distant strikes so both are observable.
        const distance = index % 2 ? .78 + random(seed) * .20 : .12 + random(seed) * .14;
        return { at, seed, distance, azimuth: random(seed + 671) * Math.PI * 2 };
    }
    const interval = 19_000;
    const slot = Math.floor(time / interval);
    for (let i = slot; i >= slot - 1; i--) {
        const seed = i + region.seed;
        const at = i * interval + Math.floor(700 + random(seed) * (interval - 1400));
        if (time >= at && time < at + 7000 && random(seed + 467) < .34 + state.storm * .6) {
            return { at, seed, distance: random(seed + 1773), azimuth: random(seed + 671) * Math.PI * 2 };
        }
    }
    return null;
}
