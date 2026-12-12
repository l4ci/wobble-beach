import { memoryWorld } from '../src/memory-world';
import { afterEach, expect, it, vi } from 'vitest';
import { memoryStore } from '../src/memory-store';
import { purgeOnStart, startReplayPurge } from '../src/replay-store';
import { accountHarness } from './account-saves-contract';
import { replayStoreContract } from './replay-store-contract';
replayStoreContract('memory',() => { const { store, auth } = memoryWorld(); return accountHarness(store, auth); });
afterEach(()=>vi.useRealTimers());
it('runs purge hourly, reports failures, and stops the timer on close',async()=>{
 vi.useFakeTimers();const store=memoryStore().replays;const purge=vi.spyOn(store,'purgeExpired').mockRejectedValueOnce(new Error('database offline')).mockResolvedValue();const failed=vi.fn();
 const stop=startReplayPurge(store,()=>123,failed);
 await vi.advanceTimersByTimeAsync(3599999);expect(purge).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);expect(purge).toHaveBeenCalledWith(123);expect(failed).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(3600000);expect(purge).toHaveBeenCalledTimes(2);
 stop();await vi.advanceTimersByTimeAsync(3600000);expect(purge).toHaveBeenCalledTimes(2);
});
it('858 a failed start-up purge is logged and does not reject, so the API still starts',async()=>{
 const store=memoryStore().replays;const purge=vi.spyOn(store,'purgeExpired').mockRejectedValue(Object.assign(new Error('lock not available'),{code:'55P03'}));
 const log=vi.spyOn(console,'error').mockImplementation(()=>undefined);
 try{
  await expect(purgeOnStart(store,()=>123)).resolves.toBeUndefined();
  expect(purge).toHaveBeenCalledWith(123);
  expect(log).toHaveBeenCalledWith('replay purge at start failed Error [55P03]: lock not available');
 }finally{log.mockRestore();}
});
it('858 a successful start-up purge reports nothing',async()=>{
 const store=memoryStore().replays;const failed=vi.fn();
 await purgeOnStart(store,()=>123,failed);expect(failed).not.toHaveBeenCalled();
});
