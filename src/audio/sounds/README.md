# Ball and player recordings

Each file is mixed from two to four short source recordings. `layers.json` names the sources of every file, `credits.json` the author, page, commit and licence of every pack. All of them are [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), so no credit is required.

| Pack | Author | Title |
|---|---|---|
| `vcsl` | Versilian Studios LLC | [Versilian Community Sample Library](https://github.com/sgossner/VCSL) |
| `kimpact` | Kenney | [Impact Sounds](https://github.com/Boyquotes/kenney-impact-sounds-for-godot) |
| `krpg` | Kenney | [RPG Audio](https://github.com/Boyquotes/kenney-rpg-audio-for-godot) |

- Shipped files: MP3, 112 kbit/s, 44.1 kHz, one channel. The source recordings are not in the repo.
- Make them again: put each pack at its commit into `<source folder>/<pack>`, then run `python3 -I scripts/build-sounds.py <source folder> src/audio/sounds` (needs numpy and ffmpeg).
- Add a sound: add its files here as `<name>-<take>.mp3` and one entry to `RECORDINGS` in `src/audio/recordings.ts`.
- Pitch, bend and loudness of each sound are in `src/audio/ball-sounds.ts`. The maintainer approved the mix by ear (#2875).
