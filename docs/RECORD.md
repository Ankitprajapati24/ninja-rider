# Ninja Rider: record of the work

What was built, how, and where it lives. Newest first. Decisions and rules are in [MEMORY.md](MEMORY.md).

## 28 December 2026, step 1b: a natural, endless world

Removed the festival road, shops, houses, people, neon signs, string lights and cart from step 1. They did not fit the game.

| Item | How it works here | File |
|---|---|---|
| Perlin noise | Layers of smooth noise give hills and mountains. The same seed always gives the same land. | `noise.js`, `land.js` |
| Spline road | Not built: the road was removed. | |
| Inverse kinematics | The horse tilts with the slope, and each leg bends so its hoof meets the ground under it. | `ik.js`, `horse.js`, `mount.js` |
| Splat mapping (घास, पत्थर, बर्फ़) | The ground shader blends grass, rock on steep slopes and shores, and snow on the heights. | `terrain.js` |
| Water shader (झील) | Crossing waves, rain rings and a mirror image of the world. Horses slow down and swim. | `water.js` |
| Poisson scatter (पेड़) | Trees are random but never closer than 6.5 m. Perlin noise leaves clearings. | `noise.js`, `terrain.js` |
| Wind shader (हवा में घास) | Gusts cross the grass and trees. Hooves part the grass. | `terrain.js` |
| Volumetric clouds (बादल) | Steps through a layer of 3D noise, shaded toward the sun. | `sky.js` |
| Atmospheric scattering (शाम का आसमान) | Sunlight is followed through the air, so the low sun turns the sky orange. A round starts at sunset and ends at night. | `sky.js` |
| Chunk streaming (दुनिया कभी ख़त्म ना हो) | 81 squares of 48 m around the rider. Squares left behind are reused ahead. | `terrain.js` |

Rivals, targets and orbs follow a rider who leaves the middle field.

Speed work: sky painted one strip per frame, lake mirror drawn every other frame before the main picture, simple light model for ground and trees, and a cap on the number of pixels drawn.

## 28 December 2026, step 1: fights, characters, controls, night look

| Item | How it works here | File |
|---|---|---|
| Rival riders | Up to 3 chase the player. A red "!" warns 0.5 s before a strike. Jump to dodge, or hit first to break the attack. | `rivals.js` |
| Four fighters | Kaito, Ren, Rani Veera, Balu Pehelwan: own look, speed, power, health and rage move. | `fighters.js`, `ninja.js`, `portraits.js` |
| Rage moves | Hits, dodges and orbs fill the bar. Press E or Rage. | `main.js` |
| Restart | ⟳ button and T key. A restarted round keeps its server id, so it does not use up the start limit. | `ui.js` |
| Phone controls | Stick under the left thumb, round buttons under the right. | `main.js`, `index.html` |
| Night look | Night sky photo for light, glow, lantern beams, rain, motion blur behind the horses. | `main.js`, `post.js`, `weather.js` |
| Slow devices | Under 45 fps for 2 s, one thing switches off: reflections, blur, beams, half the grass, resolution, glow. | `quality.js` |

## Not checked yet

- A real phone.
- Saving scores online: the local game has no database.

## How to run it

- Game only: `live-server public --port=8123`, then open http://localhost:8123
- Tests: `npm test`. Server types: `npm run typecheck`
