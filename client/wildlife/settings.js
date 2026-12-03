import { graphicsTab } from './graphics-enhanced.js';

const preference = 'density';
const fields = {
    frequency: ['Overall', 50],
    woodland: ['Woodland and fields', 100],
    coast: ['Coast and beaches', 100],
    snow: ['Snow and ice', 100],
    desert: ['Desert and dry ruins', 100],
    town: ['Towns', 70],
    horror: ['Haunted maps', 100],
};

export function densityOptions(source, fallback) {
    return Object.fromEntries(Object.entries(fields).map(([key, [, initial]]) => {
        const raw = source?.[key];
        const value = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
        return [key, Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : (fallback?.[key] ?? initial)];
    }));
}

export function densityFor(settings, kind) {
    return settings.frequency * settings[kind] / 10000;
}

// Move only this mod's preferences from its former browser namespace.
export function renamedPreference(preferences, key, previousKey, read = key => globalThis.localStorage?.getItem(key)) {
    const current = preferences?.get(key, null);
    if (current != null) return current;

    let previous;
    try {
        previous = JSON.parse(read('ragnarok:plugin:ambient-critters:' + encodeURIComponent(previousKey)) ?? 'null');
    } catch {
        return null;
    }
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return null;
    try { preferences?.set(key, previous); } catch { /* use the imported value for this session */ }
    return previous;
}

export function densitySettings(api, params) {
    const base = densityOptions(params);
    const values = densityOptions(renamedPreference(api.preferences, preference, preference), base);
    const panel = api.environmentSection;
    if (!panel) return values;
    const rows = Object.entries(fields).map(([key, [label]]) => `
        <div class="row">
            <label for="critters-${key}">${label}</label>
            <input id="critters-${key}" name="${key}" type="range" min="0" max="100" step="any">
            <output for="critters-${key}"></output>
        </div>`).join('');
    panel.innerHTML = `
        <style>
            .wildlife-plus-settings{box-sizing:border-box;padding:8px 12px}
            .wildlife-plus-settings fieldset{min-width:0;border:1px solid #ccc5d4;border-radius:5px;margin:0 0 8px;padding:2px 7px}
            .wildlife-plus-settings legend{font-weight:bold;padding:0 4px}
            .wildlife-plus-settings .row{display:grid;grid-template-columns:minmax(70px,1fr) minmax(44px,1fr) 3.2rem;align-items:center;gap:6px;min-height:44px}
            .wildlife-plus-settings .row:first-child{border-bottom:1px solid #ddd6e3}
            .wildlife-plus-settings input{width:100%;height:44px;margin:0;accent-color:#58467d}
            .wildlife-plus-settings output{text-align:right;font-variant-numeric:tabular-nums}
            .wildlife-plus-settings button{min-height:44px;padding:0 10px;background:#fff;color:#292531;border:1px solid #8b809c;border-radius:5px;cursor:pointer}
            .wildlife-plus-settings button:hover{background:#eee8f5}
            .wildlife-plus-settings :focus-visible{outline:2px solid #58467d;outline-offset:2px}
            .wildlife-plus-settings p{margin:4px 0}
            .wildlife-plus-settings p:empty{display:none}
        </style>
        <section class="wildlife-plus-settings" aria-label="Wildlife+ settings">
            <fieldset><legend>Wildlife density</legend>${rows}</fieldset>
            <button type="button">Reset to mod settings</button>
            <p role="status"></p>
        </section>`;
    const inputs = [...panel.querySelectorAll('input')];
    const status = panel.querySelector('[role=status]');
    const showValue = input => {
        const label = Math.round(input.valueAsNumber) + '%';
        input.nextElementSibling.value = label;
        input.setAttribute('aria-valuetext', label);
    };
    const refresh = () => {
        for (const input of inputs) {
            input.value = values[input.name];
            showValue(input);
        }
    };
    const save = () => {
        try {
            api.preferences.set(preference, Object.fromEntries(Object.entries(values).filter(([key,value]) => value !== base[key])));
            status.textContent = '';
        } catch {
            status.textContent = 'Wildlife updated. Settings could not be saved.';
        }
    };
    for (const input of inputs) {
        input.addEventListener('input', () => showValue(input));
        input.addEventListener('change', () => {
            values[input.name] = Math.round(input.valueAsNumber);
            showValue(input);
            save();
        });
    }
    panel.querySelector('button').addEventListener('click', () => {
        Object.assign(values, base);
        refresh();
        save();
    });
    refresh();
    return values;
}
