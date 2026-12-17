import { describe, expect, it } from 'vitest';
import { KEYS } from '../../../src/storage/keys';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import { decodeStats } from '../../../src/storage/stats-codec';
import { PRESETS } from '../../visual/presets';
import { editProfiles, seedSave } from '../../visual/seed-save';

const profile = { id: 'p1', name: 'Anna', color: 'Blau', ball: 2, stats: { gold: 40, goldEarned: 40, xp: 10 }, skin: { id: 'bumps', parts: [] } };

describe('seedSave', () => {
  it('writes the current schema: identities without stats, one stats document per profile, the active id', () => {
    const save = seedSave({ profiles: [profile], activeId: 'p1', settings: '{}' });
    expect(Object.keys(save).sort()).toEqual([KEYS.activeProfile, KEYS.identities, KEYS.settings, KEYS.stats('p1')].sort());
    const { profiles, activeId } = decodeProfiles(save[KEYS.identities], save[KEYS.activeProfile], () => 'x');
    expect(profiles.map(p => p.name)).toEqual(['Anna']);
    expect(activeId).toBe('p1');
    expect(JSON.parse(save[KEYS.identities])[0]).not.toHaveProperty('stats');
    expect(decodeStats(save[KEYS.stats('p1')])).toMatchObject({ gold: 40, xp: 10 });
  });

  it('never writes the legacy migration sources', () => {
    for (const preset of Object.values(PRESETS)) {
      expect(preset).not.toHaveProperty(KEYS.nestedProfiles);
      expect(preset).not.toHaveProperty(KEYS.legacyProfile);
    }
  });

  it('editProfiles changes identity and stats through the codecs and keeps the other keys', () => {
    const edited = editProfiles(PRESETS.playerGold, p => ({ ...p, name: 'Ben', stats: { ...(p.stats as object), gold: 999, goldEarned: 999 } }));
    expect(JSON.parse(edited[KEYS.identities])[0].name).toBe('Ben');
    expect(decodeStats(edited[KEYS.stats('prof0001')]).gold).toBe(999);
    expect(edited[KEYS.settings]).toBe(PRESETS.playerGold[KEYS.settings]);
    expect(edited[KEYS.activeProfile]).toBe('prof0001');
  });
});
