import type { deSpectators } from '../lang/de/spectators';

export const ctxSpectators = {
  'online.spectators': 'Label of a setting for a custom online match: who may watch it live. Two buttons follow it. Keep under 16 characters.',
  'online.spectators.friends': 'Choice after "Spectators": the friends of the two players may watch. Keep under 14 characters.',
  'online.spectators.none': 'Choice after "Spectators": nobody may watch. Must agree with "Spectators". Keep under 10 characters.',
  'online.rule.spectators': 'Chip on the "Match found" screen that tells both players who may watch; {who} is one of the two choices. Keep the text around {who} under 16 characters.',
} as const satisfies Record<keyof typeof deSpectators, string>;
