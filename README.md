# Environment+

## Overview

Environment+ combines Details+, Wildlife+, and Weather+ into one Ragnarok Offline client mod. It includes painted grass, ground rubble, enhanced water, ambient wildlife, and regional weather with accumulating puddles, rain splashes, snow, and thunder. Textures+ remains a separate, optional mod.

### What changes in game

- **Terrain and water:** wind moves painted grass and ferns on grassy tiles; clusters of rubble follow the terrain. Grass bows away from passing feet and springs back without blocking movement. Restore stock water independently of grass and rubble. Water controls include reflections, refraction and depth falloff.
- **Wildlife:** look for crabs on beaches, hares in snow, birds near trees and fish below the surface. Overall density and the current habitat slider work together. Fish need a continuous stretch of water for their route.
- **Weather:** outdoor towns and surrounding fields share an offline UTC forecast. Rain fills hollows and pools recede when it stops; sustained snowfall builds cover and leaves tracks. Desert regions can see dust and cold regions snow. Lightning and thunder are separated by a distance-dependent delay. Interiors keep their usual atmosphere.

### Showcase

![Ten grass styles in their habitats, with a close-up and caption for each](docs/images/grass-habitats.gif)

**Grass habitat tour:** ten in-game stills, five seconds each. Auto by map selects clipped city lawns, field meadows, jungle ferns and vines, woodland understory, coastal rushes, dry tussocks, frost sedge, or withered moor. Clean and Wild are classic manual overrides. For the city lawn shown here, visit `@warp payon 154 158`.

The following slideshows are from the three predecessor packages. Any pictured menus predate the Environment+ topic tabs.

![Painted grass, shoreline and woodland](docs/images/details-showcase.gif)
![Ambient animals near the player](docs/images/wildlife-showcase.gif)
![Outdoor weather conditions](docs/images/weather-showcase.gif)

## Requirements

Ragnarok Offline 1.8.5 or later, any era. Local-player grass contact works on 1.8.5. Contact with other players, monsters, NPCs and companions requires a client exposing [`api.actors.positions()`](https://github.com/Flux159/ragnarokoffline.app/pull/787). The mod detects the API automatically; no patched client is bundled.

## Install and update

Download the [Environment+ install ZIP](downloads/eG-Environment-plus-1.1.0.zip). Extract it into the mods directory opened by **Settings → Mods → Open mods folder**. On Windows the result should be `%APPDATA%/Ragnarok Offline/state/mods/eG-Environment-plus/mod.json`, beside `client/` and `data/`, not inside a second enclosing folder. Back up customized grass masks before replacing an older installation.

Exit the game. Back up or move `eG-Details-plus`, `eG-Wildlife-plus`, and `eG-Weather-plus` outside `state/mods` so their effects cannot run twice. Put the `eG-Environment-plus` folder in `state/mods`. Start the launcher and enable it under **Settings → Mods**, then apply. Keep the same game origin and browser profile if you want to migrate saved in-game settings. Environment+ imports legacy preferences the first time each setting is read; the old preferences are left intact for rollback. To roll back, remove Environment+ and restore and enable your previous packages.

## In-game controls

Open **Esc → Graphics Enhanced → Environment+** and choose a topic:

| Topic | What you can change |
| --- | --- |
| Rain & puddles | Preview weather, adjust rainfall, wet shine, puddles and splashes. Rain splash size goes up to 240%. |
| Sky & storms | Enable weather, choose its mode, adjust snow, dust, mist, clouds and lightning. Expand **Advanced cloud layers** for individual layers and their start distance. |
| Grass & terrain | Select **Auto by map** or any of the ten global overrides. Overrides persist across warps. Adjust grass and rubble density independently. |
| Water | Turn enhanced map water on or off and adjust its surface and underwater effects. |
| Wildlife | Set overall density and adjust individual habitats. |
| Sound | Adjust rain, wet footsteps and thunder independently, or test thunder. |

Use Left/Right on the topic tabs to switch, Home/End to jump to the first/last tab, and Tab to reach the settings. Environment+ remembers your topic. Each reset restores only that topic’s settings. The weather preview is temporary; it is not saved with your sliders.

## Troubleshooting

If effects appear twice, check that the standalone mods are disabled or removed. The reported horizontal bright lines and rain-like animation on dry water are still open Weather issues; this merge preserves the tested renderer without presenting those issues as fixed.

## Suite modules

[Graphics Enhanced suite directory](https://github.com/hgdubbe/ragnarok-offline-graphics-enhanced#readme). Textures+, Light+ and Picture Controls+ remain separate mods. None is required.

## Documentation

Runtime entry: [client/index.js](client/index.js). Topic controls: [client/environment-topics.js](client/environment-topics.js). Run `node --test --test-concurrency=1 tests/*.mjs tests/*.cjs` from the source root, with Chrome installed or `CHROME_BIN` set.

The grass and water renderers derive from Painted Grass and Enhanced Water; the Wild masks derive from Graphics Plus. The shared menu helper and Escape button art originate in Textures+. The wildlife RSW reader derives from the Ragnarok Offline map editor. See the [Details license](LICENSE-Details.txt) and [Wildlife license](LICENSE-Wildlife.txt) for those components.
