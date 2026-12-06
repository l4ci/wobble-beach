import type { SkinRef } from './types';

/** Single source of the default skin; a fresh object per call so no one mutates a shared one. */
export const defaultSkinRef = (): SkinRef => ({ id: 'bumps', parts: [] });
