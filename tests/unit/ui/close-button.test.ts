import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closeButton } from '../../../src/ui/components/close-button';
import { screenMeta } from '../../../src/config/screens';

// #1112: the X at the panel corner is each card screen's own Back button, so every dismiss path (Escape, gamepad, X)
// still activates the one button the navigation layer knows. The template must keep that id.
const CARDS: Array<[file: string, screen: Parameters<typeof screenMeta>[0]]> = [
  ['stats', 'm-stats'], ['settings', 'm-settings'], ['shop', 'm-shop'], ['replays', 'm-replays'], ['credits', 'm-credits'],
  ['quests', 'm-quests-screen'], ['news', 'm-news'], ['profile', 'm-profile'], ['admin', 'm-admin'], ['not-found', 'm-notfound'],
];

describe('close X (#1112)', () => {
  it('renders the given id as a labelled button', () => {
    expect(closeButton('x-back', 'screens.common.close')).toBe('<button id="x-back" class="pclose" type="button" data-i18n="screens.common.close"></button>');
  });
  for (const [file, screen] of CARDS) {
    it(`${file} draws its registered back button as the X`, () => {
      const id = screenMeta(screen).backButton;
      expect(id, `${screen} registers a back button`).toBeTruthy();
      const source = readFileSync(`src/ui/screens/${file}.ts`, 'utf8');
      expect(source).toContain(`\${closeButton('${id}',`);
      expect(source, 'no second, footer copy of the button').not.toContain(`<button id="${id}"`);
    });
  }
});
