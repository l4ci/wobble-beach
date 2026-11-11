# Self-hosted fonts

Served from the app origin; no request goes to Google Fonts.

| Font | Files | Licence | Upstream |
| --- | --- | --- | --- |
| Luckiest Guy (400) | `luckiest-guy-latin*.woff2` | Apache 2.0, `LICENSE-LuckiestGuy-Apache-2.0.txt` | https://fonts.google.com/specimen/Luckiest+Guy (Astigmatic) |
| Fredoka (variable, wght 500 to 700) | `fredoka-latin*.woff2` | SIL OFL 1.1, `LICENSE-Fredoka-OFL-1.1.txt` | https://fonts.google.com/specimen/Fredoka (The Fredoka Project Authors) |

The woff2 files are the exact files fonts.gstatic.com served for the former stylesheet link (the pinned copies the visual tests already used), subsets `latin` and `latin-ext` only. Licence texts come from the `@fontsource/luckiest-guy` and `@fontsource-variable/fredoka` 5.3.0 npm packages.

`public/fonts/` holds copies of the two `latin` files for `public/404.html`, which is not processed by Vite and cannot name a hashed asset. A unit test keeps the copies identical.
