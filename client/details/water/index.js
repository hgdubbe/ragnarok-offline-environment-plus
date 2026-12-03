import { createWater } from './water.js';

const uniforms = {
    ripple: 'ripple', refraction: 'refraction', reflection: 'reflection', sun_gloss: 'sunGloss',
    light_shafts: 'lightShafts', texture_speed: 'textureSpeed', transparency: 'transparency',
    depth_falloff: 'depthFalloff',
};

export default function init(values, api) {
    const settings = Object.fromEntries(Object.entries(uniforms).map(([key, name]) => [name, values[key] / 100]));
    const hook = createWater(settings);
    let enabled = false, remove, passRegistered = false;
    const update = (key, value) => {
        if (key !== 'water_enabled') {
            settings[uniforms[key]] = value / 100;
            return;
        }
        if (value === enabled) return;
        enabled = value;
        if (!enabled) {
            remove?.();
            remove = null;
            return;
        }
        // The API copies replacement stages when registering a hook. Unregister
        // it to give the stock water stage back when the player turns it off.
        remove = api.graphics.hook(hook);
        if (passRegistered) return;
        api.graphics.registerPass({
            name: 'Enhanced Water Scene',
            enabled: () => enabled && hook.hasWater(),
            fragment: 'void main() { fragColor = texture(uTexture, vUv); }',
        });
        passRegistered = true;
    };
    update('water_enabled', values.water_enabled);
    return update;
}
