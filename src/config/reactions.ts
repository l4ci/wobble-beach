/** The six fixed reactions in radial slot order: slot 0 on top, then clockwise around a pointy-top hexagon. */
export const REACTIONS = [
  { id: 'thumbs', emoji: '👍' },
  { id: 'laugh', emoji: '😂' },
  { id: 'handshake', emoji: '🤝' },
  { id: 'sad', emoji: '😢' },
  { id: 'wave', emoji: '👋' },
  { id: 'target', emoji: '🎯' },
] as const;

export type ReactionId = (typeof REACTIONS)[number]['id'];
export const REACTION_IDS = REACTIONS.map(r => r.id) as readonly ReactionId[];
