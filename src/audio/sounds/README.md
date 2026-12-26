# Sound recordings

Each file is mixed from one to five short source recordings. `layers.json` names the sources of every file, `credits.json` the author, page, commit and licence of every pack. `football` is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): the credits screen of the game names it, and that line must stay as long as `cheer-big-1.mp3` ships. The others need no credit.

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

- Shipped files: MP3, 56 to 112 kbit/s, 44.1 kHz, one channel. The source recordings are not in the repo.
- Make them again: put each pack at its commit into `<source folder>/<pack>`, each recording from Wikimedia Commons into `<source folder>/commons/<name>/orig.<ending>`, then run `python3 -I scripts/build-sounds.py <source folder> src/audio/sounds` (needs numpy and ffmpeg).
- Add a sound: add its files here as `<name>-<take>.mp3` and one entry to `RECORDINGS` in `src/audio/recordings.ts`.
- Pitch, bend and loudness of each sound are in `src/audio/ball-sounds.ts`, `match-sounds.ts`, `menu-sounds.ts` and `crowd.ts`. The maintainer approved the mix by ear (#2875).
