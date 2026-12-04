import legacyLauncher from './launcher-migration.js';
import inGameDefaults from './ingame-defaults.js';
import initRubble from './rubble.js';
import {selection} from './grass/archetypes.js';
import initGrass from './grass/index.js';
import initWater from './water/index.js';
import { addEffectsControls, readEffects } from './effects-controls.js';

export { scatter } from './rubble.js';

export default function init(settings, api) {
    settings = { ...inGameDefaults, ...legacyLauncher, ...settings };
    const panel = api.environmentTopics?.grass;
    const resetRubble = initRubble(settings, api, panel);
    const { base, values } = readEffects(settings, api.preferences?.get('effects', null));
    const style = selection(api.preferences?.get('grass_style', 'auto'));
    const { updateDensity, updateStyle } = initGrass(values.grass_density, api, style);
    const updateWater = initWater(values, api);
    if (panel) addEffectsControls(panel, api.environmentTopics.water, resetRubble, base, values, (key, value) => {
        if (key === 'grass_density') updateDensity(value);
        else updateWater(key, value);
    }, () => api.preferences?.set('effects', { base, values }), style, value => {
        updateStyle(value);
        api.preferences?.set('grass_style', value);
    });
}
