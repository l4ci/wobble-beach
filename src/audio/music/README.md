# Music

## `beach.mp3`

- Track: "Beach" by Marco Conti (velariomusic), Pixabay track id 587540.
- Source: <https://pixabay.com/users/velariomusic-54515099/>, downloaded as `velariomusic-beach-587540.mp3` (MP3, 256 kbit/s, 48 kHz stereo, 3:13, 6.2 MB).
- Licence: [Pixabay Content License](https://pixabay.com/service/license-summary/). The game may use the track as a game asset; the licence forbids offering it on a standalone basis.
- Shipped file: re-encoded with `ffmpeg -i velariomusic-beach-587540.mp3 -map_metadata -1 -vn -c:a libmp3lame -b:a 128k -ar 48000 -ac 2 beach.mp3` (MP3, 128 kbit/s CBR, 48 kHz stereo, 3,086,253 bytes).
- Credit: the Credits screen names the author and Pixabay (#2315).

Rules (maintainer decision on #2315, 2026-12-10): the repo holds only this re-encoded file, never the original download. No page, release or README offers the file as a download. The game fetches it after the menu is usable (`src/audio/music.ts`); it is not part of the first load.
