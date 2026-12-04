const grass = [['grass_density', 'Grass density', 50, 100]];
const water = [
    ['ripple', 'Ripple strength', 45, 100],
    ['refraction', 'Refraction strength', 100, 100],
    ['reflection', 'Water reflection strength', 80, 100],
    ['sun_gloss', 'Sun gloss', 100, 100],
    ['light_shafts', 'Underwater light shafts', 100, 100],
    ['texture_speed', 'Water texture animation speed', 100, 200],
    ['transparency', 'Water transparency', 0, 100],
    ['depth_falloff', 'Depth visibility falloff', 100, 200],
];

export function readEffects(parameters, saved) {
    const percent = (value, fallback, max) => Number.isFinite(value)
        ? Math.round(Math.min(max, Math.max(0, value))) : fallback;
    const base = { water_enabled: parameters?.water_enabled !== false };
    const values = { water_enabled: saved?.base?.water_enabled === base.water_enabled
        && typeof saved.values?.water_enabled === 'boolean' ? saved.values.water_enabled : base.water_enabled };
    for (const [key, , fallback, max] of [...grass, ...water]) {
        base[key] = percent(parameters?.[key], fallback, max);
        values[key] = saved?.base?.[key] === base[key]
            ? percent(saved.values?.[key], base[key], max) : base[key];
    }
    return { base, values };
}

import {styles} from './grass/archetypes.js';
export function addEffectsControls(panel, waterPanel, resetRubble, base, values, update, save, grassStyle, saveGrassStyle) {
    const rows = fields => fields.map(([key, label, , max]) => `
        <div class="effect-row">
            <label for="details-plus-${key}">${label}</label>
            <input id="details-plus-${key}" name="${key}" type="range" min="0" max="${max}" step="1">
            <output for="details-plus-${key}"></output>
        </div>`).join('');
    panel.insertAdjacentHTML('beforeend', `<style>
        .details-plus-effects { box-sizing: border-box; padding: 0 12px 12px; }
        .details-plus-effects h3 { margin: 4px 0; font-size: 13px; }
        .details-plus-effects .effect-row { display: grid; grid-template-columns: minmax(100px, 1fr) minmax(75px, 1fr) 40px; align-items: center; gap: 8px; }
        .details-plus-effects input[type=range] { width: 100%; height: 44px; margin: 0; accent-color: #534590; }
        .details-plus-effects select { min-width: 0; min-height: 44px; font: inherit; }
        .details-plus-effects output { text-align: right; font-variant-numeric: tabular-nums; }
        .details-plus-effects .water-toggle { display: flex; align-items: center; gap: 8px; min-height: 44px; }
        .details-plus-effects [role=status]:empty { display: none; }
    </style>
    <div class="details-plus-effects">
        <h3>Grass</h3>${rows(grass)}
        <div class="effect-row">
            <label for="details-plus-grass-style">Grass style</label>
            <select id="details-plus-grass-style">
                <option value="auto">Auto by map</option>
                                ${Object.entries(styles).map(([id,s])=>`<option value="${id}">${s.label}</option>`).join('')}
            </select>
        </div>
        <button type="button">Reset grass &amp; terrain</button><p role="status"></p>
    </div>`);
    waterPanel.innerHTML = `<div class="details-plus-effects">
        <label class="water-toggle"><input name="water_enabled" type="checkbox"> Enhanced water</label>
        ${rows(water)}
        <button type="button">Reset water</button>
        <p role="status"></p>
    </div>`;

    const select = panel.querySelector('select');
    for (const section of [panel, waterPanel]) {
        const root = section.querySelector('.details-plus-effects');
        const status = root.querySelector('[role=status]');
        const refresh = [];
        for (const input of root.querySelectorAll('input')) {
            const key = input.name;
            const output = input.nextElementSibling;
            const isToggle = input.type === 'checkbox';
            const show = () => {
                if (isToggle) input.checked = values[key];
                else {
                    input.value = values[key];
                    output.value = `${values[key]}%`;
                    input.setAttribute('aria-valuetext', output.value);
                }
            };
            show();
            refresh.push(show);
            input.addEventListener('input', () => {
                values[key] = isToggle ? input.checked : input.valueAsNumber;
                show();
                update(key, values[key]);
            });
            input.addEventListener('change', () => {
                try { save(); status.textContent = ''; }
                catch { status.textContent = 'Changes are active. The settings could not be saved.'; }
            });
        }
        root.querySelector('button').addEventListener('click', () => {
            for (const input of root.querySelectorAll('input')) {
                values[input.name] = base[input.name];
                update(input.name, values[input.name]);
            }
            refresh.forEach(show => show());
            try {
                if (section === panel) {
                    resetRubble();
                    select.value = 'auto';
                                        saveGrassStyle('auto');
                }
                save();
                status.textContent = '';
            } catch { status.textContent = 'Changes are active. The settings could not be saved.'; }
        });
    }
    const status = panel.querySelector('[role=status]');
    select.value = grassStyle;
    select.addEventListener('change', () => {
        try { saveGrassStyle(select.value); status.textContent = ''; }
        catch { status.textContent = 'The style is active. The setting could not be saved.'; }
    });
}
