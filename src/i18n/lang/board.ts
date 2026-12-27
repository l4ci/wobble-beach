// The leaderboard's own texts, in every language. The screen adds them when it loads, so the first load of the menu does not carry them.
import { deBoard } from './de/board';
import { enBoard } from './en/board';
import { esBoard } from './es/board';
import { itBoard } from './it/board';
import { plBoard } from './pl/board';
import { frBoard } from './fr/board';
import { trBoard } from './tr/board';
import { daBoard } from './da/board';
import type { Lang } from '../registry';
import type { Msg } from '../types';

export const BOARD_TEXTS: Record<Lang, Record<string, Msg>> = { de: deBoard, en: enBoard, es: esBoard, it: itBoard, pl: plBoard, fr: frBoard, tr: trBoard, da: daBoard };
