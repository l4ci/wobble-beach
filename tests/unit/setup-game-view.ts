// The app installs the online match factories when the game-view chunk arrives (#2088), before any online start.
// Unit tests start online matches directly, so install them once up front, as the loaded app has them. Only these
// modules: importing the whole chunk entry here would load the HUD before a test file's `vi.mock` of its dependencies.
import { installOnlineKit } from '../../src/game/online-match';
import { createLockstep } from '../../src/net/lockstep';
import { createRunner } from '../../src/net/runner';
import { switchChannel } from '../../src/net/switch-channel';
import { createPauseControl } from '../../src/game/online-control';
import { installMatchLate } from '../../src/app/online/match-late';
import { createWatchBudget, createWatchStream } from '../../src/app/online/watch-stream';
import { sendHistory } from '../../src/game/online-history';

installOnlineKit({ createLockstep, createRunner, createPauseControl, switchChannel });
installMatchLate({ createWatchBudget, createWatchStream, sendHistory });
