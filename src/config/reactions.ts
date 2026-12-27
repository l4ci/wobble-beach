/**
 * The six fixed reactions in radial slot order: slot 0 on top, then clockwise around a pointy-top hexagon.
 * The IDs travel on the wire (`net/protocol` react message): never rename or reorder them. Names are the
 * `reaction.<id>` texts; `render/reaction-glyph` picks the emoji or the sign for the device.
 */
export const REACTION_IDS = ['thumbs', 'laugh', 'handshake', 'sad', 'wave', 'target'] as const;

export type ReactionId = (typeof REACTION_IDS)[number];

/** Shown in the device's own emoji font (#2940). The only emojis the game shows: `no-supplied-emoji.test.ts` allows this one line. */
export const REACTION_EMOJI: Readonly<Record<ReactionId, string>> = { thumbs: '👍', laugh: '😂', handshake: '🤝', sad: '😢', wave: '👋', target: '🎯' };

/** Stand-ins for a device that has no colour picture of an emoji: plain ASCII, so every font has them. */
export const REACTION_SIGNS: Readonly<Record<ReactionId, string>> = { thumbs: '+1', laugh: ':D', handshake: 'GG', sad: ':(', wave: 'Hi', target: '(o)' };
