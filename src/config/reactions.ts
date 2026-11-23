/**
 * The six fixed reactions in radial slot order: slot 0 on top, then clockwise around a pointy-top hexagon.
 * The IDs travel on the wire (`net/protocol` react message): never rename or reorder them. Drawings live in
 * `render/icons/reaction-registry`, names in the `reaction.<id>` texts.
 */
export const REACTION_IDS = ['thumbs', 'laugh', 'handshake', 'sad', 'wave', 'target'] as const;

export type ReactionId = (typeof REACTION_IDS)[number];
