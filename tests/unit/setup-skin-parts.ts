// Skin parts load on demand in the app (#2091). Unit tests draw and read parts synchronously, so load them all once up front.
import { loadAllSkinParts } from '../../src/render/skins/registry';

await loadAllSkinParts();
