import { beforeAll } from 'vitest';
// Skin parts load on demand in the app (#2091). Unit tests draw and read parts synchronously, so load them all once up front.
import { loadAllSkinParts } from '../../src/render/skins/registry';
import { loadOldVisitors } from '../../src/render/old-visitors';

await loadAllSkinParts();
// The visitors of the old beach load after the menu (#3046); tests that paint it want them there. After the test file, so its mocks reach them.
beforeAll(loadOldVisitors);
