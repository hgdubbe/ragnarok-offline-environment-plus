const legacy = {
    details: ['eG-Details-plus', 'details-plus'],
    wildlife: ['eG-Wildlife-plus', 'wildlife-plus', 'ambient-critters'],
    weather: ['eG-Weather-plus', 'weather-plus'],
};

export function componentPreferences(preferences, component, read = key => globalThis.localStorage?.getItem(key)) {
    return {
        get(key, fallback) {
            const missing = 'environment-plus:missing';
            const target = `${component}:${key}`;
            const value = preferences.get(target, missing);
            if (value !== missing) return value;
            for (const id of legacy[component]) {
                let prior;
                try { prior = JSON.parse(read(`ragnarok:plugin:${encodeURIComponent(id)}:${encodeURIComponent(key)}`) ?? 'null'); }
                catch { continue; }
                if (prior === null) continue;
                try { this.set(key, prior); } catch { /* use the legacy value for this session */ }
                return prior;
            }
            return fallback;
        },
        set(key, value) {
            preferences.set(`${component}:${key}`, value);
        },
    };
}
