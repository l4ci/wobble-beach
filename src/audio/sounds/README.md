# Sound recordings

Each file is mixed from one to five source recordings. `beds/bed-<arena>.mp3` is the background of one arena (#2880); most of `bed-moon` is made in code (`station()` in the script). `layers.json` names the sources of every file, `credits.json` the author, page, commit and licence of every pack. `football` is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): the credits screen of the game names it, and that line must stay as long as `cheer-big-1.mp3` or `beds/bed-stadium.mp3` ships. The others need no credit.

| Pack | Author | Title |
|---|---|---|
| `vcsl` | Versilian Studios LLC | [Versilian Community Sample Library](https://github.com/sgossner/VCSL) |
| `kimpact` | Kenney | [Impact Sounds](https://github.com/Boyquotes/kenney-impact-sounds-for-godot) |
| `krpg` | Kenney | [RPG Audio](https://github.com/Boyquotes/kenney-rpg-audio-for-godot) |
| `kcasino` | Kenney | [Casino Audio](https://github.com/zuujis-cc0/opengameart-kenney-sound-effect) |
| `kiface` | Kenney | [Interface Sounds](https://github.com/Calinou/kenney-interface-sounds) |
| `hurray` | starlite | [Clapping hurray](https://commons.wikimedia.org/wiki/File:Clapping_hurray.ogg), Public domain |
| `applause2` | Sandermotions | [applause-2](https://commons.wikimedia.org/wiki/File:277021_sandermotions_applause-2.wav), CC0 1.0 |
| `ooh` | starlite | [Ohhh Ahhh!](https://commons.wikimedia.org/wiki/File:Ohhh_ahhh.ogg), Public domain |
| `football` | Work With Sounds / Torsten Nilsson | [Football Austria vs. Sweden](https://commons.wikimedia.org/wiki/File:WWS_FootballAustriavs.Sweden.ogg), CC BY 4.0 |
| `waves` | Dsw4 | [Waves.ogg](https://commons.wikimedia.org/wiki/File:Waves.ogg), Public domain |
| `street` | sagetyrtle | [citystreet3](https://commons.wikimedia.org/wiki/File:Sagetyrtle_-_citystreet3_(cc0)_(freesound).mp3), CC0 1.0 |
| `rainwalk` | ezwa | [Walk in the rainforest](https://commons.wikimedia.org/wiki/File:Walk_in_the_rainforest.ogg), Public domain |
| `howling` | Tvabutzku1234 | [Howling wind](https://commons.wikimedia.org/wiki/File:Howling_wind.ogg), CC0 1.0 |
| `windchime` | stephan | [Windchime](https://commons.wikimedia.org/wiki/File:Windchime.ogg), Public domain |
| `npsrush` | National Park Service / J. Job | [Stream, Black Canyon Trail](https://www.nps.gov/romo/learn/photosmultimedia/sounds-ambient-soundscapes.htm), Public domain |
| `npswindtrees` | National Park Service / Peter Comley | [Lower Geyser Basin, strong wind in trees](https://www.nps.gov/yell/learn/photosmultimedia/sounds-soundscapes.htm), Public domain |
| `npscabinwind` | National Park Service and MSU Acoustic Atlas / Jennifer Jerrett | [Wind on Peale Island](https://www.nps.gov/yell/learn/photosmultimedia/sounds-soundscapes.htm), Public domain |
| `npscricket` | National Park Service | [Crickets, Mojave National Preserve](https://www.nps.gov/subjects/sound/sounds-crickets.htm), Public domain |
| `npsraven` | National Park Service | [Common raven, Grand Teton](https://www.nps.gov/subjects/sound/sounds-common-raven.htm), Public domain |
| `npsgull` | National Park Service | [Western gull, Golden Gate](https://www.nps.gov/subjects/sound/sounds-western-gull.htm), Public domain |
| `ychorusfrogs1` | National Park Service / Neal Herbert | [Boreal chorus frogs](https://www.nps.gov/yell/learn/photosmultimedia/sounds-chorusfrogs.htm), Public domain |
| `ysinginglake0` | National Park Service / Jennifer Jerrett | [Singing Lake (ice of Yellowstone Lake)](https://www.nps.gov/yell/learn/photosmultimedia/sounds-singinglake.htm), Public domain |

- Shipped files: MP3, 56 to 112 kbit/s, 44.1 kHz, one channel; the backgrounds 32 or 48 kbit/s and 24 or 44.1 kHz. The source recordings are not in the repo.
- Make them again: put each pack at its commit into `<source folder>/<pack>`, each recording from Wikimedia Commons into `<source folder>/commons/<name>/orig.<ending>`, each from the National Park Service into `<source folder>/nps/<name>/orig.mp3`, then run `python3 -I scripts/build-sounds.py <source folder> src/audio/sounds` (needs numpy and ffmpeg).
- Add a sound: add its files here as `<name>-<take>.mp3` and one entry to `RECORDINGS` in `src/audio/recordings.ts`.
- Pitch, bend and loudness of each sound are in `src/audio/ball-sounds.ts`, `match-sounds.ts`, `menu-sounds.ts`, `crowd.ts` and `ambience.ts`. The maintainer approved the mix by ear (#2875).
