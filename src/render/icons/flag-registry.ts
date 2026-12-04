import { ICON_GROUPS } from '../../config/icon-groups';
import { defineRegistry, type FlagIcon } from './registry';
import DE from './flags/de.svg?url';
import AT from './flags/at.svg?url';
import CH from './flags/ch.svg?url';
import NL from './flags/nl.svg?url';
import BE from './flags/be.svg?url';
import FR from './flags/fr.svg?url';
import IT from './flags/it.svg?url';
import ES from './flags/es.svg?url';
import PT from './flags/pt.svg?url';
import GB from './flags/gb.svg?url';
import IE from './flags/ie.svg?url';
import DK from './flags/dk.svg?url';
import SE from './flags/se.svg?url';
import NO from './flags/no.svg?url';
import FI from './flags/fi.svg?url';
import PL from './flags/pl.svg?url';
import CZ from './flags/cz.svg?url';
import HU from './flags/hu.svg?url';
import GR from './flags/gr.svg?url';
import TR from './flags/tr.svg?url';
import UA from './flags/ua.svg?url';
import US from './flags/us.svg?url';
import CA from './flags/ca.svg?url';
import MX from './flags/mx.svg?url';
import BR from './flags/br.svg?url';
import AR from './flags/ar.svg?url';
import JP from './flags/jp.svg?url';
import KR from './flags/kr.svg?url';
import CN from './flags/cn.svg?url';
import IN from './flags/in.svg?url';
import AU from './flags/au.svg?url';
import NZ from './flags/nz.svg?url';
import ZA from './flags/za.svg?url';
import XX from './flags/xx.svg?url';
/*! @license
 * flag-icons SVG subset, commit ac7e0eb3259eb62aa6100c435607e2fe03896a97.
 * https://github.com/lipis/flag-icons · flags/4x3/{code}.svg
 * Original SVG bytes preserved as files in ./flags; no runtime package or remote requests.
 * Full upstream MIT notice (also in src/ui/components/FLAG-ICONS-LICENSE.txt):
 *
 * The MIT License (MIT)
 *
 * Copyright (c) 2013 Panayiotis Lipiridis
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
 * of the Software, and to permit persons to whom the Software is furnished to do
 * so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
export const FLAG_ICONS_LICENCE = "The MIT License (MIT)\n\nCopyright (c) 2013 Panayiotis Lipiridis\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of\nthis software and associated documentation files (the \"Software\"), to deal in\nthe Software without restriction, including without limitation the rights to\nuse, copy, modify, merge, publish, distribute, sublicense, and/or sell copies\nof the Software, and to permit persons to whom the Software is furnished to do\nso, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n";

// Each flag is its own file, fetched when a flag is shown (#1878): 34 inline SVG strings cost about 55 KB gzip
// on the first load. `vite.config.ts` keeps them out of the asset inliner.
export const drawings = { DE, AT, CH, NL, BE, FR, IT, ES, PT, GB, IE, DK, SE, NO, FI, PL, CZ, HU, GR, TR, UA, US, CA, MX, BR, AR, JP, KR, CN, IN, AU, NZ, ZA, XX } as const;

export const glyphs = ICON_GROUPS.flag.map(glyph => ({ ...glyph, url: drawings[glyph.id] }));

export const registry = defineRegistry<(typeof glyphs)[number]['iconId'], FlagIcon>(glyphs.map(glyph => [glyph.iconId, { url: glyph.url, paint: 'flag' }]));
