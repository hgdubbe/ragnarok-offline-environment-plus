import { grassHook, GRASS_TEXTURES } from './grass.js';
export default function init(initial, api, style = 'auto') {
    let hook, remove;
    const updateDensity = value => {
        const density = value / 100;
        if (!density) {
            remove?.();
            remove = hook = null;
        } else if (hook) {
            hook.setDensity(density);
        } else {
            hook = grassHook({ density, style, positions: () => api.actors?.positions?.() ?? [], textures: GRASS_TEXTURES, wind: 0.3 });
            remove = api.graphics.hook(hook);
        }
    };
    const updateStyle = value => {
        style = value;
        hook?.setStyle(style);
    };
    updateDensity(initial);
    return { updateDensity, updateStyle };
}
