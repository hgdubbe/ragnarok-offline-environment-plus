import { WEATHER } from './climate.js';

const PARTICLE_CONTROLS = [
    { key: 'rain_intensity', label: 'Rain intensity', max: 250, initial: 115 },
    { key: 'snow_intensity', label: 'Snow intensity', max: 250, initial: 130 },
    { key: 'dust_intensity', label: 'Dust intensity', max: 250, initial: 120 },
];
const WET_CONTROLS = [
    { key: 'rain_volume', label: 'Rain volume', max: 100, initial: 55 },
    { key: 'wet_step_volume', label: 'Wet footsteps volume', max: 100, initial: 50 },
    { key: 'surface_wetness', label: 'Wet surface shine', max: 100, initial: 90 },
    { key: 'rain_splash_size', label: 'Rain splash size', max: 240, initial: 100 },
];
const PUDDLE_CONTROLS = [
    { key: 'contact_ripples', label: 'Footstep splash strength', max: 100, initial: 75 },
    { key: 'puddle_opacity', label: 'Puddle visibility', max: 100, initial: 72 },
    { key: 'puddle_shimmer', label: 'Puddle shimmer', max: 100, initial: 30 },
];
const CONTROLS = [
    { key: 'effects', label: 'Weather intensity', max: 100, initial: 100 },
    { key: 'precipitation', label: 'Precipitation level', max: 100, initial: 85 },
    { key: 'thunder', label: 'Thunder volume', max: 100, initial: 58 },
    { key: 'ground_fog', label: 'Ground mist', max: 100, initial: 75 },
    { key: 'density', label: 'Cloud density', max: 100, initial: 65 },
    { key: 'speed', label: 'Wind speed', max: 200, initial: 100 },
    { key: 'zoom_start', label: 'Cloud start distance', max: 95, initial: 61, unit: '' },
    { key: 'low', label: 'Low layer opacity', max: 100, initial: 100 },
    { key: 'mid', label: 'Middle layer opacity', max: 100, initial: 100 },
    { key: 'high', label: 'High layer opacity', max: 100, initial: 100 },
];

function readSettings(parameters, saved) {
    const settings = {
        enabled: saved?.enabled !== false,
        lightning: saved?.lightning !== false,
        mode: saved?.mode === 'clouds' ? 'clouds' : 'regional',
        // A host can pin a starting preview; it is never persisted.
        preview: WEATHER[parameters?.preview] ? parameters.preview : '',
        previewSince: 0,
    };
    for (const { key, max, initial } of [...CONTROLS, ...PARTICLE_CONTROLS, ...PUDDLE_CONTROLS, ...WET_CONTROLS]) {
        const fallback = Number(parameters?.[key] ?? initial);
        const value = Number.isFinite(saved?.[key]) ? saved[key] : fallback;
        settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : initial;
    }
    return settings;
}

const STYLE = `
.weather { box-sizing: border-box; padding: 6px 12px 10px;
    color: #273256; font: 13px Tahoma, Arial, sans-serif; }
.weather-row { display: grid; grid-template-columns: minmax(90px, 1fr) minmax(44px, 1fr) 4em;
    gap: 6px; align-items: center; min-height: 44px; }
.weather-row input { width: 100%; height: 44px; margin: 0; }
.weather-row output { text-align: right; font-variant-numeric: tabular-nums; }
.weather-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; align-items: center; }
.weather-actions label { display: flex; align-items: center; gap: 7px; min-height: 44px; cursor: pointer; }
.weather-actions button { min-height: 44px; padding: 0 10px; font: inherit; }
.weather :focus-visible { outline: 2px solid #225ab0; outline-offset: 2px; }
.weather-status { margin: 3px 0; }
.weather-now { padding: 9px 0; margin: 0; border-bottom: 1px solid #b5c2d7; font-weight: 600; }
.weather-select { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 44px; }
.weather-select select { flex: 1 1 139px; min-width: 0; min-height: 44px; color: inherit; font: inherit; }
.weather details { border-top: 1px solid #b5c2d7; }
.weather summary { padding: 13px 0; min-height: 44px; box-sizing: border-box; cursor: pointer; }
`;

export function weatherOptions(parameters, api, testThunder) {
    const key = 'weather';
    const defaults = readSettings(parameters);
    const settings = readSettings(parameters, api.preferences.get(key, null));
    const topics = api.environmentTopics;
    if (!topics?.rain) return { settings, showConditions() {} };

    const row = ({ key, label, max }) => `
        <div class="weather-row">
            <label for="weather-${key}">${label}</label>
            <input id="weather-${key}" type="range" min="0" max="${max}" step="1">
            <output id="weather-${key}-value" for="weather-${key}" aria-live="off"></output>
        </div>`;
    const controls = [...CONTROLS, ...PARTICLE_CONTROLS, ...PUDDLE_CONTROLS, ...WET_CONTROLS];
    const groups = {
        rain: ['rain_intensity','surface_wetness','rain_splash_size','contact_ripples','puddle_opacity','puddle_shimmer'],
        sky: ['effects','precipitation','snow_intensity','dust_intensity','ground_fog','density','speed'],
        layers: ['zoom_start','low','mid','high'],
        sound: ['rain_volume','wet_step_volume','thunder'],
    };
    const rows = names => names.map(name => row(controls.find(c => c.key === name))).join('');
    const mount = (topic, body, label) => {
        topics[topic].innerHTML = `<div class="weather">${body}
            <div class="weather-actions"><button type="button" data-reset>Reset ${label}</button></div>
            <p class="weather-status" role="status" hidden></p></div>`;
    };
    mount('rain', `<style>${STYLE}</style><p class="weather-now"></p>
            <div class="weather-select"><label for="weather-preview">Preview weather</label>
                <select id="weather-preview"><option value="">Off</option>
                    ${Object.entries(WEATHER).map(([id, { label }]) => `<option value="${id}">${label}</option>`).join('')}
                </select>
            </div>
        ${rows(groups.rain)}`, 'rain &amp; puddles');
    mount('sky', `<div class="weather-actions"><label><input id="weather-enabled" type="checkbox"> Enable weather</label></div>
            <div class="weather-select"><label for="weather-mode">Mode</label>
                <select id="weather-mode"><option value="regional">Regional weather</option><option value="clouds">Zoom clouds only</option></select>
            </div>
        <div class="weather-actions"><label><input id="weather-lightning" type="checkbox"> Lightning flashes and bolts</label></div>
        ${rows(groups.sky)}
        <details><summary>Advanced cloud layers</summary>${rows(groups.layers)}</details>`, 'sky &amp; storms');
    mount('sound', `${rows(groups.sound)}
            <div class="weather-actions">
                <button id="weather-test-thunder" type="button">Test thunder</button>
                <span id="weather-audio-status" role="status"></span>
            </div>
        `, 'sound');
    const find = selector => topics.rain.querySelector(selector) || topics.sky.querySelector(selector) || topics.sound.querySelector(selector);
    const enabled = find('#weather-enabled');
    const conditions = find('.weather-now');
    const mode = find('#weather-mode');
    const preview = find('#weather-preview');
    const lightning = find('#weather-lightning');

    function showConditions(region, state) {
        const label = !settings.enabled || !settings.effects ? 'Weather is off' : !region ? 'Sheltered area' :
            settings.preview ? 'Preview · ' + WEATHER[settings.preview].label :
            settings.mode === 'clouds' ? region.label + ' · Zoom clouds only' :
            region.label + ' · ' + WEATHER[state.id].label;
        if (conditions.textContent !== label) conditions.textContent = label;
    }
    showConditions();

    function save(event) {
        const status = event.target.closest('.weather').querySelector('.weather-status');
        try {
            const { preview: _preview, previewSince: _previewSince, ...persistent } = settings;
            api.preferences.set(key, persistent);
            status.hidden = true;
        } catch {
            status.textContent = 'Changes apply now. This device could not save them.';
            status.hidden = false;
        }
    }

    const fields = controls.map(({ key, unit = '%' }) => {
        const input = find('#weather-' + key);
        const output = find('#weather-' + key + '-value');
        function refresh() {
            input.value = settings[key];
            output.value = settings[key] + unit;
            input.setAttribute('aria-valuetext', output.value);
        }
        input.addEventListener('input', () => {
            settings[key] = input.valueAsNumber;
            refresh();
        });
        input.addEventListener('change', save);
        return refresh;
    });

    function refresh() {
        enabled.checked = settings.enabled;
        lightning.checked = settings.lightning;
        mode.value = settings.mode;
        preview.value = settings.preview;
        fields.forEach(update => update());
    }

    enabled.addEventListener('change', event => {
        settings.enabled = enabled.checked;
        save(event);
    });
    lightning.addEventListener('change', event => { settings.lightning = lightning.checked; save(event); });
    mode.addEventListener('change', event => {
        settings.mode = mode.value;
        settings.preview = '';
        preview.value = '';
        save(event);
    });
    preview.addEventListener('change', () => {
        settings.preview = preview.value;
        settings.previewSince = Date.now();
    });
    const testButton = find('#weather-test-thunder');
    const audioStatus = find('#weather-audio-status');
    testButton.addEventListener('click', async () => {
        if (!settings.thunder) {
            audioStatus.textContent = 'Raise Thunder volume to test sound.';
            return;
        }
        testButton.disabled = true;
        try {
            const playing = await testThunder?.(settings.thunder / 100);
            audioStatus.textContent = playing ? 'Playing thunder sample.' : 'Audio output is unavailable.';
        } catch {
            audioStatus.textContent = 'Audio output is unavailable.';
        } finally {
            testButton.disabled = false;
        }
    });
    for (const [topic, names] of Object.entries({
        rain: [...groups.rain,'preview','previewSince'],
        sky: [...groups.sky,...groups.layers,'enabled','lightning','mode'],
        sound: groups.sound,
    })) {
        topics[topic].querySelector('[data-reset]').addEventListener('click', event => {
            for (const name of names) settings[name] = defaults[name];
            refresh();
            save(event);
        });
    }
    refresh();

    return { settings, showConditions };
}
