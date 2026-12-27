// Who may watch a custom match, in every language: added by the setting itself, which only `FRIENDS_CAN_WATCH` brings into the build.
import { deSpectators } from './de/spectators';
import { enSpectators } from './en/spectators';
import { esSpectators } from './es/spectators';
import { itSpectators } from './it/spectators';
import { plSpectators } from './pl/spectators';
import { frSpectators } from './fr/spectators';
import { trSpectators } from './tr/spectators';
import { daSpectators } from './da/spectators';
import type { Lang } from '../registry';
import type { Msg } from '../types';

export const SPECTATOR_TEXTS: Record<Lang, Record<string, Msg>> = { de: deSpectators, en: enSpectators, es: esSpectators, it: itSpectators, pl: plSpectators, fr: frSpectators, tr: trSpectators, da: daSpectators };
