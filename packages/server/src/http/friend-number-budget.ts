import { clientKey } from '../client-ip';
import { AuthBudgets } from './auth-budgets';
import { COMMAND_BUDGET_BUCKETS } from './command-admission';

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
/** Searches with a player number (#3067) of one account, on top of the budget of every search. */
export const FRIEND_NUMBER_SEARCHES_PER_MINUTE = 10, FRIEND_NUMBER_SEARCHES_PER_HOUR = 40, FRIEND_NUMBER_SEARCHES_PER_DAY = 150;
/** The same searches of all accounts behind one address: room for 40 people who each look for five friends in the same minute, and for 300 in an hour. */
export const FRIEND_NUMBER_ADDRESS_PER_MINUTE = 200, FRIEND_NUMBER_ADDRESS_PER_HOUR = 1500;

/** Charges one search with a player number to the account and its address; false, with nothing charged, when either is at its limit. */
export function friendNumberBudget(hash: (value: string) => string, capacity = COMMAND_BUDGET_BUCKETS): (accountId: string, ip: string, now: number) => boolean {
  const budgets = new AuthBudgets(capacity);
  return (accountId, ip, now) => {
    const address = hash(clientKey(ip));
    return budgets.take([
      [`f:n:m:${accountId}`, FRIEND_NUMBER_SEARCHES_PER_MINUTE, MINUTE], [`f:n:h:${accountId}`, FRIEND_NUMBER_SEARCHES_PER_HOUR, HOUR], [`f:n:d:${accountId}`, FRIEND_NUMBER_SEARCHES_PER_DAY, DAY],
      [`f:n:ip:m:${address}`, FRIEND_NUMBER_ADDRESS_PER_MINUTE, MINUTE], [`f:n:ip:h:${address}`, FRIEND_NUMBER_ADDRESS_PER_HOUR, HOUR],
    ], now);
  };
}
