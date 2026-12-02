import type { AccountSaveCandidateSummary } from '../contracts/account';
import { parseDocKey } from '../../storage/doc-keys';
import { t } from '../../i18n';
import { CAREER_LENGTH } from '../../data/career';
import { clampCareerStep } from '../../profile/career';

/** Progress summary uses only collection data and never interpolates HTML. */
export function collectionSummary(candidate: AccountSaveCandidateSummary): string {
  const names: string[] = []; let games = 0, wins = 0, xp = 0, best = 0, career = 0;
  for (const doc of candidate.collection) {
    if (!doc.body || typeof doc.body !== 'object') continue;
    const body = doc.body as Record<string, unknown>;
    const key = parseDocKey(doc.key);
    if (key?.kind === 'profile' && typeof body.name === 'string') names.push(body.name);
    if (key?.kind === 'stats') {
      games += typeof body.games === 'number' ? body.games : 0;
      wins += typeof body.wins === 'number' ? body.wins : 0;
      xp += typeof body.xp === 'number' ? body.xp : 0;
      if (typeof body.careerStep === 'number' && Number.isFinite(body.careerStep)) career = Math.max(career, clampCareerStep(body.careerStep));
    }
    if (key?.kind === 'streak' && typeof body.best === 'number') best = Math.max(best, body.best);
  }
  return t('account.save.summary', { names: names.join(', ') || t('account.save.empty'), count: names.length, games, wins, xp, best, career, careerMax: CAREER_LENGTH });
}
