import { afterEach, expect, it, vi } from 'vitest';
import { memoryStore } from '../src/memory-store';
import { memoryAuthStore } from '../src/auth-store';
import { startReplayPurge } from '../src/replay-store';
import { accountHarness } from './account-saves-contract';
import { replayStoreContract } from './replay-store-contract';
replayStoreContract('memory',()=>accountHarness(memoryStore(),memoryAuthStore()));
afterEach(()=>vi.useRealTimers());
it('runs purge hourly, reports failures, and stops the timer on close',async()=>{
 vi.useFakeTimers();const store=memoryStore().replays;const purge=vi.spyOn(store,'purgeExpired').mockRejectedValueOnce(new Error('database offline')).mockResolvedValue();const failed=vi.fn();
 const stop=startReplayPurge(store,()=>123,failed);
 await vi.advanceTimersByTimeAsync(3599999);expect(purge).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);expect(purge).toHaveBeenCalledWith(123);expect(failed).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(3600000);expect(purge).toHaveBeenCalledTimes(2);
 stop();await vi.advanceTimersByTimeAsync(3600000);expect(purge).toHaveBeenCalledTimes(2);
});
