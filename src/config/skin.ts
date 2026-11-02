import type { SkinRef } from './types';

/** Einzige Quelle des Standard-Skins; frisches Objekt je Aufruf, damit niemand ein geteiltes mutiert. */
export const defaultSkinRef = (): SkinRef => ({ id: 'bumps', parts: [] });
