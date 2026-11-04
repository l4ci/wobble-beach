/** Bound the entire request, including body processing, even when work ignores abort.
 * Work may finish after rejection: keep state writes after this await, behind caller guards.
 */
export async function requestDeadline<T>(work: (signal: AbortSignal) => Promise<T>, timeoutMs: number, timeoutError: Error = new Error('timeout')): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(timeoutError); controller.abort(); }, timeoutMs);
  });
  // The async wrapper also turns a synchronous throw into a rejection. Promise.race
  // observes late rejections after a timeout, so they cannot become unhandled.
  const pending = (async () => work(controller.signal))();
  try { return await Promise.race([pending, deadline]); }
  finally { clearTimeout(timer); }
}
