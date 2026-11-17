import { describe, expect, it } from 'vitest';
import { STAT_GROUP_ICON, STAT_ICON, STAT_ICON_PATHS, STAT_IDS } from '../../../src/ui/components/stat-icons';
import { statGroupsHtml } from '../../../src/ui/components/stat-groups';
import { newProfileStats } from '../../../src/profile/model';

describe('stat icons', () => {
  it('gives every stat an icon with drawn paths', () => {
    for (const id of STAT_IDS) expect(STAT_ICON_PATHS[STAT_ICON[id]], id).toMatch(/<(path|circle|rect)/);
  });
  it('gives every group an icon with drawn paths', () => {
    for (const icon of Object.values(STAT_GROUP_ICON)) expect(STAT_ICON_PATHS[icon]).toMatch(/<(path|circle|rect)/);
  });
  it('uses no emoji and no fixed colours in the icon markup', () => {
    for (const markup of Object.values(STAT_ICON_PATHS)) {
      expect(markup).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(markup).not.toMatch(/fill=|stroke=/);
    }
  });
});

describe('statGroupsHtml', () => {
  const st = newProfileStats();
  const tilesIn = (html: string, group: string) => [...html.match(new RegExp(`data-g="${group}".*?</section>`, 's'))![0].matchAll(/data-stat="(\w+)"/g)].map(m => m[1]);
  it('lists the fourteen stats in four groups', () => {
    const html = statGroupsHtml(st, { gold: true });
    expect(tilesIn(html, 'match')).toEqual(['games', 'wins', 'losses', 'streak', 'winRate']);
    expect(tilesIn(html, 'play')).toEqual(['points', 'touches', 'smashes', 'faults', 'rally']);
    expect(tilesIn(html, 'foe')).toEqual(['botWins', 'tournaments']);
    expect(tilesIn(html, 'time')).toEqual(['time', 'gold']);
  });
  it('marks one headline per group and gives every tile an icon', () => {
    const html = statGroupsHtml(st, { gold: true });
    expect(html.match(/class="stat w hl"/g)).toHaveLength(4);
    expect(html.match(/class="si"><svg/g)).toHaveLength(14);
  });
  it('leaves gold out without progression', () => {
    expect(statGroupsHtml(st, { gold: false })).not.toContain('data-stat="gold"');
  });
});
