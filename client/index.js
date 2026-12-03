import details from './details/index.js';
import wildlife from './wildlife/index.js';
import weather from './weather/index.js';
import { graphicsTab } from './graphics-enhanced.js';
import { componentPreferences } from './preferences.js';

import { environmentTopics } from './environment-topics.js';

export default function init(settings, api) {
    const panel = graphicsTab(api, 'environment-plus', 'Environment+');
    const topics = environmentTopics(panel, api.preferences);
    for (const [component, start] of Object.entries({details, weather, wildlife})) {
        start(settings?.[component] ?? {}, {
            ...api, environmentTopics: topics, environmentSection: topics[component],
            preferences: componentPreferences(api.preferences, component),
        });
    }
}
