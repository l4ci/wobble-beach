import { ROUTES, type Req } from '@wobble/shared/protocol';

interface CommandContext { requestId: string; quoteVersion: number }
type Route = { method: string; path: string; req(value: unknown): boolean; res(value: unknown): boolean };
type RequestOf<R> = R extends { req(value: unknown): value is infer T } ? T : never;
type ReplyOf<R> = R extends { res(value: unknown): value is infer T } ? T : never;

function descriptor<R extends Route, C extends { profileId: string }>(
  route: R, target: (cmd: C) => string, body: (cmd: C, context: CommandContext) => RequestOf<R>,
) { return { route, target, body }; }

/** Each kind's target, request body and reply guard live together; the public command union follows this table. */
const descriptors = {
  shop: descriptor(ROUTES.shopPurchase,
    (cmd: Pick<Req<'shopPurchase'>, 'profileId' | 'itemId'>) => cmd.itemId,
    (cmd, { requestId, quoteVersion }) => ({ profileId: cmd.profileId, itemId: cmd.itemId, quoteVersion, requestId })),
  set: descriptor(ROUTES.shopSetPurchase,
    (cmd: Pick<Req<'shopSetPurchase'>, 'profileId' | 'setId'>) => cmd.setId,
    (cmd, { requestId, quoteVersion }) => ({ profileId: cmd.profileId, setId: cmd.setId, quoteVersion, requestId })),
  achievement: descriptor(ROUTES.achievementClaim,
    (cmd: Pick<Req<'achievementClaim'>, 'profileId' | 'id' | 'tier'>) => `${cmd.id}:${cmd.tier}`,
    (cmd, { requestId }) => ({ profileId: cmd.profileId, id: cmd.id, tier: cmd.tier, requestId })),
  quest: descriptor(ROUTES.questClaim,
    (cmd: Pick<Req<'questClaim'>, 'profileId' | 'questId'>) => cmd.questId,
    (cmd, { requestId }) => ({ profileId: cmd.profileId, questId: cmd.questId, requestId })),
};

type Descriptors = typeof descriptors;
export type EconomyCommand = { [K in keyof Descriptors]: { kind: K } & Parameters<Descriptors[K]['target']>[0] }[keyof Descriptors];
export type CommandReply = ReplyOf<Descriptors[keyof Descriptors]['route']>;

/** Bind the discriminant once, before the outbox looks up or allocates the request id. */
export function economyCommand(cmd: EconomyCommand) {
  // The kind selects exactly its own payload type; TypeScript loses that correlation on an indexed union of functions.
  const spec = descriptors[cmd.kind] as {
    route: Omit<Route, 'res'> & { res(value: unknown): value is CommandReply };
    target(cmd: EconomyCommand): string;
    body(cmd: EconomyCommand, context: CommandContext): unknown;
  };
  return { route: spec.route, target: spec.target(cmd), body: (context: CommandContext) => spec.body(cmd, context) };
}
